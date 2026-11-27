import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpochService } from '../common/epoch.service';
import { AuthUser } from '../common/roles.decorator';
import { dataClient } from '../common/supabase';
import { CreditService, OrderStatus } from '../credit/credit.service';
import { Client, OrderInput, Product, validateOrder, validateShape } from './order-validation';

const MAX_NUMBER_ATTEMPTS = 3;

// Fila de la base (snake_case) -> modelo de dominio.
function toClient(row: any): Client {
  return {
    id: row.id,
    cnpj: row.cnpj,
    stateRegistration: row.state_registration,
    region: row.region,
    isCapital: row.is_capital,
    cnpjAgeYears: Number(row.cnpj_age_years),
  };
}

function toProduct(row: any): Product {
  return { id: row.id, unitPrice: Number(row.unit_price) };
}

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly epoch: EpochService,
    private readonly audit: AuditService,
    private readonly credit: CreditService,
  ) {}

  async clients() {
    const epoch = await this.epoch.current();
    return check(
      await dataClient().from('clients').select('*').eq('epoch', epoch).order('name'),
    );
  }

  async products() {
    const epoch = await this.epoch.current();
    return check(
      await dataClient().from('products').select('*').eq('epoch', epoch).order('code'),
    );
  }

  async submit(
    input: OrderInput,
    seller: AuthUser,
  ): Promise<{ id: string; status: OrderStatus }> {
    // Forma del cuerpo primero: un body malformado nunca llega a la base.
    const shapeErrors = validateShape(input);
    if (shapeErrors.length) {
      throw new BadRequestException({ message: 'Pedido inválido', errors: shapeErrors });
    }

    const db = dataClient();
    const epoch = await this.epoch.current();

    const clientRow = check(
      await db.from('clients').select('*').eq('id', input.clientId).eq('epoch', epoch).maybeSingle(),
    );
    if (!clientRow) {
      throw new BadRequestException({
        message: 'Pedido inválido',
        errors: [{ field: 'clientId', message: 'El cliente no existe' }],
      });
    }
    const productIds = input.items.map((i) => i.productId);
    const productRows = check(
      await db.from('products').select('*').in('id', productIds).eq('epoch', epoch),
    );

    const result = validateOrder(
      input,
      (productRows as any[]).map(toProduct),
      toClient(clientRow),
    );
    if (!result.ok) {
      throw new BadRequestException({ message: 'Pedido inválido', errors: result.errors });
    }

    const hasOffTable = result.offTableItems.length > 0;
    const initialStatus: OrderStatus = hasOffTable ? 'pending_price_approval' : 'analyst_review';

    // Número correlativo PED-00001 (como el seed): máximo numérico + 1. `number` es UNIQUE,
    // así que ante una carrera (23505) se reintenta con el siguiente, hasta 3 veces.
    // El máximo lo resuelve la base (los números van con ceros a la izquierda, así que el orden de
    // texto es el numérico): leer la tabla entera trae como mucho 1.000 filas y chocaba con números usados.
    const numbers = check(
      await db
        .from('orders')
        .select('number')
        .eq('epoch', epoch)
        .order('number', { ascending: false })
        .limit(1),
    ) as { number: string }[];
    const maxNumber = (numbers ?? []).reduce(
      (m, r) => Math.max(m, parseInt(r.number.replace(/\D/g, ''), 10) || 0),
      0,
    );

    let order: { id: string } | null = null;
    let number = '';
    for (let attempt = 1; attempt <= MAX_NUMBER_ATTEMPTS && !order; attempt++) {
      number = `PED-${String(maxNumber + attempt).padStart(5, '0')}`;
      const res: any = await db
        .from('orders')
        .insert({
          number,
          client_id: input.clientId,
          seller_id: seller.id,
          status: initialStatus,
          source: input.source,
          payment_terms: input.paymentTerms,
          freight_mode: result.freight,
          total: result.total,
          simulated: false,
          epoch,
        })
        .select('id')
        .single();
      if (!res.error) order = res.data;
      else if (res.error.code !== '23505') throw new Error(res.error.message);
    }
    if (!order) {
      throw new ConflictException({
        message: 'No se pudo asignar un número de pedido, intentá de nuevo',
      });
    }
    const orderId = order.id;

    // Sin transacción: si falla un insert posterior se compensa borrando la orden
    // (items y etapas caen por ON DELETE CASCADE).
    try {
      check(
        await db.from('order_items').insert(
          input.items.map((i) => ({
            order_id: orderId,
            product_id: i.productId,
            qty: i.qty,
            unit_price: i.unitPrice,
            off_table: result.offTableItems.includes(i.productId),
            epoch,
          })),
        ),
      );
      // La captura es el momento del alta: entra y sale en el mismo instante.
      const now = new Date().toISOString();
      check(
        await db
          .from('stage_events')
          .insert({ order_id: orderId, stage: 'capture', entered_at: now, left_at: now, epoch }),
      );
    } catch (e) {
      this.logger.error(`Falló el alta del pedido ${number}: ${(e as Error).message}`);
      await db.from('orders').delete().eq('id', orderId);
      throw new InternalServerErrorException('No se pudo registrar el pedido');
    }

    await this.audit.record(seller.name, 'order_submitted', 'order', orderId, {
      number,
      total: result.total,
      freight: result.freight,
      offTableItems: result.offTableItems,
    });

    // Pedido desde PDF: queda registrado qué campos marcados confirmó la persona.
    if (input.source === 'pdf' && Array.isArray(input.confirmedFields) && input.confirmedFields.length) {
      await this.audit.record(seller.name, 'fields_confirmed', 'order', orderId, {
        confirmed: input.confirmedFields.filter((f) => typeof f === 'string').slice(0, 50),
      });
    }

    // Precio fuera de tabla: espera aprobación de precio; si no, pasa a crédito.
    if (hasOffTable) return { id: orderId, status: 'pending_price_approval' };
    // Si la evaluación falla, evaluateOrEscalate deja el pedido en manager_review.
    const evaluated = await this.credit.evaluateOrEscalate(orderId);
    return { id: orderId, status: evaluated.status };
  }

  // Vendedor: solo los suyos. Excluye la historia simulada (alimenta solo el tablero).
  async list(user: AuthUser) {
    const epoch = await this.epoch.current();
    let q: any = dataClient()
      .from('orders')
      .select('*, client:clients(name, cnpj)')
      .eq('epoch', epoch)
      .eq('simulated', false)
      .order('created_at', { ascending: false });
    if (user.role === 'seller') q = q.eq('seller_id', user.id);
    return check(await q);
  }

  async detail(id: string, user: AuthUser) {
    const epoch = await this.epoch.current();
    const db = dataClient();
    const order: any = check(
      await db
        .from('orders')
        .select('*, client:clients(*), items:order_items(*, product:products(code, name))')
        .eq('id', id)
        .eq('epoch', epoch)
        .maybeSingle(),
    );
    if (!order || (user.role === 'seller' && order.seller_id !== user.id)) {
      throw new NotFoundException('Pedido no encontrado');
    }
    const timeline = check(
      await db.from('stage_events').select('*').eq('order_id', id).order('entered_at'),
    );
    const audit = await this.audit.list(id);
    // Factura simulada y sus boletos (si el pedido ya fue facturado).
    const invoice = check(
      await db
        .from('invoices')
        .select('number, amount, boletos(number, due_date, amount, status)')
        .eq('order_id', id)
        .maybeSingle(),
    );
    return { order, timeline, audit, invoice };
  }
}

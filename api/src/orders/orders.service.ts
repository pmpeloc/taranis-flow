import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpochService } from '../common/epoch.service';
import { AuthUser } from '../common/roles.decorator';
import { dataClient } from '../common/supabase';
import { CreditService, OrderStatus } from '../credit/credit.service';
import { Client, OrderInput, Product, validateOrder } from './order-validation';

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
    const productIds = (input.items ?? []).map((i) => i.productId);
    const productRows = productIds.length
      ? check(await db.from('products').select('*').in('id', productIds).eq('epoch', epoch))
      : [];

    const result = validateOrder(
      input,
      (productRows as any[]).map(toProduct),
      toClient(clientRow),
    );
    if (!result.ok) {
      throw new BadRequestException({ message: 'Pedido inválido', errors: result.errors });
    }

    // Número correlativo: sigue el formato PED-00001 del seed.
    const last = check(
      await db.from('orders').select('number').eq('epoch', epoch).order('number', { ascending: false }).limit(1),
    ) as { number: string }[];
    const next = (last?.[0] ? parseInt(last[0].number.replace(/\D/g, ''), 10) : 0) + 1;
    const number = `PED-${String(next).padStart(5, '0')}`;

    const hasOffTable = result.offTableItems.length > 0;
    const initialStatus: OrderStatus = hasOffTable ? 'pending_price_approval' : 'analyst_review';

    const order = check(
      await db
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
        .single(),
    ) as { id: string };

    check(
      await db.from('order_items').insert(
        input.items.map((i) => ({
          order_id: order.id,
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
        .insert({ order_id: order.id, stage: 'capture', entered_at: now, left_at: now, epoch }),
    );

    await this.audit.record(seller.name, 'order_submitted', 'order', order.id, {
      number,
      total: result.total,
      freight: result.freight,
      offTableItems: result.offTableItems,
    });

    // Precio fuera de tabla: espera aprobación de precio; si no, pasa a crédito.
    if (hasOffTable) return { id: order.id, status: 'pending_price_approval' };
    const evaluated = await this.credit.evaluate(order.id);
    return { id: order.id, status: evaluated.status };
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
    return { order, timeline, audit };
  }
}

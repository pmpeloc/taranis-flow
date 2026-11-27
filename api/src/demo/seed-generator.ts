import { evaluateCredit } from '../credit/credit-engine';
import { buildCnpj } from '../orders/cnpj';
import {
  DEFAULT_THRESHOLDS,
  SEED_CLIENTS,
  SEED_FLAG_MODULES,
  SEED_PRODUCTS,
} from './seed-data';

// Generador puro del seed de demo: con el mismo `now` y el mismo `rng` produce
// exactamente los mismos datos. Las filas usan las columnas reales de la base (snake_case).

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const STAGES = [
  'capture',
  'credit',
  'human_approval',
  'billing',
  'dispatch',
] as const;
type StageName = (typeof STAGES)[number];
export type Outcome = 'auto_approved' | 'analyst' | 'manager';
type LiveStatus = 'analyst_review' | 'manager_review' | 'approved' | 'invoiced';

export interface SeedContext {
  sellerId: string | null;
  epoch: number;
}

interface ClientRow {
  id: string;
  name: string;
  cnpj: string;
  state_registration: string;
  region: string;
  city: string;
  is_capital: boolean;
  cnpj_age_years: number;
  score: number;
  open_debt: number;
  epoch: number;
}

interface ProductRow {
  id: string;
  code: string;
  name: string;
  line: string;
  variant: string | null;
  unit_price: number;
  epoch: number;
}

interface OrderRow {
  id: string;
  number: string;
  client_id: string;
  seller_id: string | null;
  status: string;
  source: 'form' | 'pdf';
  payment_terms: string;
  freight_mode: 'CIF' | 'FOB' | 'shared';
  total: number;
  simulated: boolean;
  pilot: boolean;
  created_at: string;
  epoch: number;
}

interface BoletoRow {
  id: string;
  invoice_id: string;
  number: string;
  due_date: string;
  amount: number;
  status: 'open' | 'paid' | 'partial';
  epoch: number;
}

export interface SeedData {
  clients: ClientRow[];
  products: ProductRow[];
  rule_versions: {
    id: string;
    version: number;
    status: string;
    thresholds: object;
    published_by: null;
    published_at: string;
    revert_at: null;
    is_default: boolean;
    epoch: number;
  }[];
  flags: {
    module: string;
    enabled: boolean;
    changed_by: null;
    revert_at: null;
    epoch: number;
  }[];
  orders: OrderRow[];
  order_items: {
    order_id: string;
    product_id: string;
    qty: number;
    unit_price: number;
    off_table: boolean;
    epoch: number;
  }[];
  stage_events: {
    order_id: string;
    stage: StageName;
    entered_at: string;
    left_at: string | null;
    epoch: number;
  }[];
  credit_decisions: {
    order_id: string;
    rule_version: number;
    inputs: object;
    outcome: Outcome;
    explanation: string;
    epoch: number;
  }[];
  approvals: {
    order_id: string;
    role: 'analyst' | 'manager';
    decided_by: null;
    decision: 'approved';
    justification: string;
    decided_at: string;
    epoch: number;
  }[];
  invoices: {
    id: string;
    order_id: string;
    number: string;
    amount: number;
    epoch: number;
  }[];
  boletos: BoletoRow[];
  dispatch_orders: {
    order_id: string;
    freight_mode: string;
    released_at: string | null;
    dispatched_at: string | null;
    epoch: number;
  }[];
  bank_transactions: {
    id: string;
    date: string;
    amount: number;
    reference: string;
    payer_cnpj: string;
    epoch: number;
  }[];
  matches: {
    transaction_id: string;
    boleto_id: string;
    kind: 'exact' | 'manual';
    epoch: number;
  }[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const iso = (ms: number) => new Date(ms).toISOString();
const day = (ms: number) => iso(ms).slice(0, 10);

// Resultado de la matriz por defecto para un cliente y un monto: delega en el motor de crédito (fuente única).
export function defaultOutcome(
  client: { score: number; cnpj_age_years: number; open_debt: number },
  amount: number,
): Outcome {
  return evaluateCredit(
    {
      amount,
      score: client.score,
      cnpjAgeYears: client.cnpj_age_years,
      openDebt: client.open_debt,
    },
    DEFAULT_THRESHOLDS,
    1,
  ).outcome;
}

export function generateSeed(
  now: Date,
  rng: () => number,
  ctx: SeedContext = { sellerId: null, epoch: 1 },
): SeedData {
  const { sellerId, epoch } = ctx;
  const nowMs = now.getTime();

  const between = (a: number, b: number) => a + rng() * (b - a);
  const int = (a: number, b: number) => a + Math.floor(rng() * (b - a + 1));
  const pick = <T>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
  const uuid = () => {
    const h = Array.from({ length: 32 }, () =>
      Math.floor(rng() * 16).toString(16),
    ).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
  };

  const seed: SeedData = {
    clients: [],
    products: [],
    rule_versions: [],
    flags: [],
    orders: [],
    order_items: [],
    stage_events: [],
    credit_decisions: [],
    approvals: [],
    invoices: [],
    boletos: [],
    dispatch_orders: [],
    bank_transactions: [],
    matches: [],
  };

  // --- Catálogo base: clientes, productos, reglas y flags ---------------------------------
  seed.clients = SEED_CLIENTS.map((c, i) => ({
    id: uuid(),
    name: c.name,
    // Raíz sintética distinta por cliente + sucursal 0001; dígitos verificadores calculados.
    cnpj: buildCnpj(`${String(12345000 + i * 137)}0001`),
    state_registration: String(100000000 + i * 7919).padStart(9, '0'),
    region: c.region,
    city: c.city,
    is_capital: c.is_capital,
    cnpj_age_years: c.cnpj_age_years,
    score: c.score,
    open_debt: c.open_debt,
    epoch,
  }));
  seed.products = SEED_PRODUCTS.map((p) => ({ id: uuid(), ...p, epoch }));
  seed.rule_versions.push({
    id: uuid(),
    version: 1,
    status: 'published',
    thresholds: { ...DEFAULT_THRESHOLDS },
    published_by: null,
    published_at: iso(nowMs),
    revert_at: null,
    is_default: true,
    epoch,
  });
  seed.flags = SEED_FLAG_MODULES.map((module) => ({
    module,
    enabled: true,
    changed_by: null,
    revert_at: null,
    epoch,
  }));

  // --- Construcción de un pedido con su traza ---------------------------------------------
  type Durations = Partial<Record<StageName, number>>; // horas por etapa
  const invoiceable: { order: OrderRow; invoiceAt: number }[] = [];

  // Elige 1-3 productos distintos con cantidades chicas.
  const pickItems = () => {
    const n = int(1, 3);
    const chosen = new Set<ProductRow>();
    while (chosen.size < n) chosen.add(pick(seed.products));
    return [...chosen].map((p) => ({
      product: p,
      qty: p.unit_price >= 14000 ? int(1, 3) : int(1, 8),
    }));
  };

  // Elige cliente + ítems; con `want` reintenta hasta que la matriz dé ese resultado.
  const pickClientAndItems = (want?: Outcome) => {
    for (let attempt = 0; attempt < 500; attempt++) {
      const client = pick(seed.clients);
      const items = pickItems();
      const total = items.reduce(
        (acc, i) => acc + i.qty * i.product.unit_price,
        0,
      );
      if (!want || defaultOutcome(client, total) === want)
        return { client, items, total };
    }
    throw new Error(`No se pudo generar un pedido con resultado ${want}`);
  };

  // Etapas en orden desde `start`; la etapa `openStage` (si hay) queda abierta y corta la traza.
  const addTimeline = (
    orderId: string,
    start: number,
    d: Durations,
    openStage?: StageName,
  ) => {
    let t = start;
    for (const stage of STAGES) {
      if (stage === openStage) {
        seed.stage_events.push({
          order_id: orderId,
          stage,
          entered_at: iso(t),
          left_at: null,
          epoch,
        });
        return;
      }
      const h = d[stage];
      if (h === undefined) return;
      seed.stage_events.push({
        order_id: orderId,
        stage,
        entered_at: iso(t),
        left_at: iso(t + h * HOUR),
        epoch,
      });
      t += h * HOUR;
    }
  };

  const addOrder = (o: {
    createdAt: number;
    status: string;
    simulated: boolean;
    pilot: boolean;
    want?: Outcome;
  }) => {
    const { client, items, total } = pickClientAndItems(o.want);
    const outcome = defaultOutcome(client, total);
    // CIF garantizado > USD 35.000 en capitales del Sur/Sudeste; resto compartido o FOB.
    const freight: OrderRow['freight_mode'] =
      total > 35000 &&
      client.is_capital &&
      ['Sur', 'Sudeste'].includes(client.region)
        ? 'CIF'
        : pick<'shared' | 'FOB'>(['shared', 'FOB']);
    const order: OrderRow = {
      id: uuid(),
      number: '', // se asigna al final, por orden cronológico
      client_id: client.id,
      seller_id: sellerId,
      status: o.status,
      source: rng() < 0.3 ? 'pdf' : 'form',
      payment_terms: pick(['30', '30/60', '30/60/90']),
      freight_mode: freight,
      total,
      simulated: o.simulated,
      pilot: o.pilot,
      created_at: iso(o.createdAt),
      epoch,
    };
    seed.orders.push(order);
    for (const i of items) {
      seed.order_items.push({
        order_id: order.id,
        product_id: i.product.id,
        qty: i.qty,
        unit_price: i.product.unit_price,
        off_table: false,
        epoch,
      });
    }
    seed.credit_decisions.push({
      order_id: order.id,
      rule_version: 1,
      inputs: {
        amount: total,
        score: client.score,
        cnpj_age_years: client.cnpj_age_years,
        open_debt: client.open_debt,
      },
      outcome,
      // La misma explicación que daría el motor real con la matriz por defecto.
      explanation: evaluateCredit(
        {
          amount: total,
          score: client.score,
          cnpjAgeYears: client.cnpj_age_years,
          openDebt: client.open_debt,
        },
        DEFAULT_THRESHOLDS,
        1,
      ).explanation,
      epoch,
    });
    return { order, outcome };
  };

  const addApproval = (orderId: string, outcome: Outcome, at: number) => {
    seed.approvals.push({
      order_id: orderId,
      role: outcome === 'manager' ? 'manager' : 'analyst',
      decided_by: null,
      decision: 'approved',
      justification: 'Aprobado tras revisar el historial del cliente.',
      decided_at: iso(at),
      epoch,
    });
  };

  // Factura + boletos (30/60/90 según la condición) de un pedido facturado.
  const addInvoice = (
    order: OrderRow,
    invoiceAt: number,
    seq: number,
  ): BoletoRow[] => {
    const invoice = {
      id: uuid(),
      order_id: order.id,
      number: `FAT-${String(seq).padStart(5, '0')}`,
      amount: order.total,
      epoch,
    };
    seed.invoices.push(invoice);
    const days = order.payment_terms.split('/').map(Number);
    const each = r2(order.total / days.length);
    return days.map((d, i) => {
      const amount =
        i === days.length - 1
          ? r2(order.total - each * (days.length - 1))
          : each;
      const boleto: BoletoRow = {
        id: uuid(),
        invoice_id: invoice.id,
        number: `BOL-${String(seq).padStart(5, '0')}-${i + 1}`,
        due_date: day(invoiceAt + d * DAY),
        amount,
        status: 'open',
        epoch,
      };
      seed.boletos.push(boleto);
      return boleto;
    });
  };

  const clientOf = (order: OrderRow) =>
    seed.clients.find((c) => c.id === order.client_id)!;
  const addPayment = (
    boleto: BoletoRow,
    order: OrderRow,
    amount: number,
    atMs: number,
  ) => {
    const tx = {
      id: uuid(),
      date: day(atMs),
      amount,
      reference: boleto.number,
      payer_cnpj: clientOf(order).cnpj,
      epoch,
    };
    seed.bank_transactions.push(tx);
    return tx;
  };

  // --- Historial "antes": 6 meses (bloques de 30 días) terminando donde empieza el piloto ---
  const pilotStart = nowMs - 28 * DAY;
  for (let block = 0; block < 6; block++) {
    const blockEnd = pilotStart - block * 30 * DAY;
    const count = int(180, 220);
    for (let i = 0; i < count; i++) {
      const createdAt = blockEnd - rng() * 30 * DAY;
      const { order, outcome } = addOrder({
        createdAt,
        status: 'dispatched',
        simulated: true,
        pilot: false,
      });
      const d: Durations = {
        capture: between(2, 6),
        credit: between(3, 6),
        human_approval: between(36, 56),
        billing: between(24, 48),
        dispatch: between(96, 144),
      };
      addTimeline(order.id, createdAt, d);
      addApproval(
        order.id,
        outcome,
        createdAt + (d.capture! + d.credit! + d.human_approval!) * HOUR,
      );
    }
  }

  // --- Piloto simulado: 4 semanas con mejora parcial (escenario esperado, no las metas) ----
  for (let week = 0; week < 4; week++) {
    const count = int(40, 60);
    for (let i = 0; i < count; i++) {
      // La última semana se acorta a 2 días para que el ciclo completo ya haya cerrado hoy.
      const span = week === 3 ? 2 * DAY : 7 * DAY;
      const createdAt = pilotStart + week * 7 * DAY + rng() * span;
      const { order, outcome } = addOrder({
        createdAt,
        status: 'dispatched',
        simulated: true,
        pilot: true,
      });
      const d: Durations = {
        capture: between(1, 3),
        credit: between(1, 4),
        human_approval: between(10, 30),
        billing: between(4, 12),
        dispatch: between(24, 48),
      };
      addTimeline(order.id, createdAt, d);
      const approvedAt =
        createdAt + (d.capture! + d.credit! + d.human_approval!) * HOUR;
      addApproval(order.id, outcome, approvedAt);
      invoiceable.push({ order, invoiceAt: approvedAt + d.billing! * HOUR });
      seed.dispatch_orders.push({
        order_id: order.id,
        freight_mode: order.freight_mode,
        released_at: iso(approvedAt + d.billing! * HOUR),
        dispatched_at: iso(approvedAt + (d.billing! + d.dispatch!) * HOUR),
        epoch,
      });
    }
  }

  // --- Pedidos vivos (flujo nuevo, creados en vivo, no simulados) --------------------------
  const live: { status: LiveStatus; want: Outcome; count: number }[] = [
    { status: 'analyst_review', want: 'analyst', count: 5 },
    { status: 'manager_review', want: 'manager', count: 4 },
    { status: 'approved', want: 'auto_approved', count: 3 },
    { status: 'invoiced', want: 'auto_approved', count: 4 },
  ];
  const liveInvoiced: { order: OrderRow; invoiceAt: number }[] = [];
  for (const { status, want, count } of live) {
    for (let i = 0; i < count; i++) {
      // Espera en la etapa abierta: algunas ya pasaron el SLA para mostrar la alerta.
      const wait =
        (status === 'manager_review' ? between(10, 60) : between(1, 30)) * HOUR;
      const { order } = addOrder({
        createdAt: 0,
        status,
        simulated: false,
        pilot: false,
        want,
      });
      const d: Durations = {
        capture: between(1, 3),
        credit: between(1, 3),
        human_approval: between(2, 8),
        billing: between(2, 6),
      };
      const approvedOffset =
        (d.capture! + d.credit! + d.human_approval!) * HOUR;
      let start: number;
      if (status === 'analyst_review' || status === 'manager_review') {
        start = nowMs - wait - (d.capture! + d.credit!) * HOUR;
        addTimeline(order.id, start, d, 'human_approval');
      } else if (status === 'approved') {
        start = nowMs - wait - approvedOffset;
        addTimeline(order.id, start, d, 'billing');
      } else {
        start = nowMs - wait - approvedOffset - d.billing! * HOUR;
        addTimeline(order.id, start, d, 'dispatch');
      }
      order.created_at = iso(start);
      if (status === 'approved' || status === 'invoiced') {
        addApproval(order.id, 'analyst', start + approvedOffset);
      }
      if (status === 'invoiced') {
        const invoiceAt = start + approvedOffset + d.billing! * HOUR;
        liveInvoiced.push({ order, invoiceAt });
        seed.dispatch_orders.push({
          order_id: order.id,
          freight_mode: order.freight_mode,
          released_at: iso(invoiceAt),
          dispatched_at: null,
          epoch,
        });
      }
    }
  }

  // --- Facturas y boletos: piloto (con pagos históricos) y vivos (con el extracto de demo) ---
  let seq = 1;
  for (const { order, invoiceAt } of invoiceable) {
    for (const boleto of addInvoice(order, invoiceAt, seq++)) {
      // Boletos vencidos: ~70 % pagados y conciliados; el resto queda vencido sin pago.
      if (Date.parse(boleto.due_date) < nowMs && rng() < 0.7) {
        boleto.status = 'paid';
        const tx = addPayment(
          boleto,
          order,
          boleto.amount,
          Date.parse(boleto.due_date),
        );
        seed.matches.push({
          transaction_id: tx.id,
          boleto_id: boleto.id,
          kind: 'exact',
          epoch,
        });
      }
    }
  }
  // Extracto sin conciliar sobre boletos vivos: exacta, parcial, diferencia de monto y duplicado.
  liveInvoiced.forEach(({ order, invoiceAt }, i) => {
    const first = addInvoice(order, invoiceAt, seq++)[0];
    const at = nowMs - DAY;
    if (i === 0) addPayment(first, order, first.amount, at);
    if (i === 1) addPayment(first, order, r2(first.amount * 0.5), at);
    if (i === 2) addPayment(first, order, r2(first.amount - 125), at);
    if (i === 3) {
      addPayment(first, order, first.amount, at);
      addPayment(first, order, first.amount, at + HOUR);
    }
  });

  // --- Numeración cronológica de pedidos ---------------------------------------------------
  seed.orders.sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
  );
  seed.orders.forEach(
    (o, i) => (o.number = `PED-${String(i + 1).padStart(5, '0')}`),
  );

  return seed;
}

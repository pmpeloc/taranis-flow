import { generateSeed, SeedData } from './seed-generator';
import { isValidCnpj } from '../orders/cnpj';
import { SEED_CLIENTS } from './seed-data';

// RNG determinista (mulberry32) para que los tests no dependan del azar.
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const NOW = new Date('2026-11-10T12:00:00.000Z');
const PILOT_START = NOW.getTime() - 28 * DAY;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Horas que una pedido pasó en credit + human_approval.
function creditPlusApprovalHours(seed: SeedData, orderId: string): number {
  return seed.stage_events
    .filter(
      (e) =>
        e.order_id === orderId &&
        (e.stage === 'credit' || e.stage === 'human_approval') &&
        e.left_at,
    )
    .reduce(
      (acc, e) =>
        acc + (Date.parse(e.left_at!) - Date.parse(e.entered_at)) / HOUR,
      0,
    );
}

describe('generateSeed', () => {
  const seed = generateSeed(NOW, mulberry32(42), {
    sellerId: 'seller-1',
    epoch: 7,
  });

  it('(a) historial "antes": 6 meses con 180-220 pedidos/mes y línea base del kit', () => {
    const before = seed.orders.filter((o) => o.simulated && !o.pilot);
    expect(before.every((o) => Date.parse(o.created_at) < PILOT_START)).toBe(
      true,
    );
    const perMonth = new Array(6).fill(0);
    for (const o of before) {
      const block = Math.floor(
        (PILOT_START - Date.parse(o.created_at)) / (30 * DAY),
      );
      perMonth[block]++;
    }
    for (const n of perMonth) {
      expect(n).toBeGreaterThanOrEqual(180);
      expect(n).toBeLessThanOrEqual(220);
    }
    const med = median(before.map((o) => creditPlusApprovalHours(seed, o.id)));
    expect(med).toBeGreaterThanOrEqual(40);
    expect(med).toBeLessThanOrEqual(56);

    // Ciclo mediano > 5 días hábiles (aproximado como días corridos * 5/7).
    const cycles = before.map((o) => {
      const ev = seed.stage_events.filter((e) => e.order_id === o.id);
      const start = Math.min(...ev.map((e) => Date.parse(e.entered_at)));
      const end = Math.max(...ev.map((e) => Date.parse(e.left_at!)));
      return ((end - start) / DAY) * (5 / 7);
    });
    expect(median(cycles)).toBeGreaterThan(5);
  });

  it('(b) 4 semanas de piloto simulado con mejora parcial (crédito 18-30 h)', () => {
    const pilot = seed.orders.filter((o) => o.pilot);
    expect(pilot.length).toBeGreaterThan(0);
    expect(pilot.every((o) => o.simulated)).toBe(true);
    expect(
      pilot.every((o) => {
        const t = Date.parse(o.created_at);
        return t >= PILOT_START && t < NOW.getTime();
      }),
    ).toBe(true);
    const med = median(pilot.map((o) => creditPlusApprovalHours(seed, o.id)));
    expect(med).toBeGreaterThanOrEqual(18);
    expect(med).toBeLessThanOrEqual(30);
  });

  it('(c) al menos 3 pedidos vivos en cada estado, no simulados', () => {
    for (const status of [
      'analyst_review',
      'manager_review',
      'approved',
      'invoiced',
    ]) {
      const live = seed.orders.filter(
        (o) => o.status === status && !o.simulated,
      );
      expect(live.length).toBeGreaterThanOrEqual(3);
      expect(live.every((o) => !o.pilot)).toBe(true);
    }
  });

  it('(d) extracto con exacta, parcial, diferencia de monto y pago duplicado', () => {
    const boletoByNumber = new Map(seed.boletos.map((b) => [b.number, b]));
    const byRef = new Map<string, typeof seed.bank_transactions>();
    for (const t of seed.bank_transactions) {
      byRef.set(t.reference, [...(byRef.get(t.reference) ?? []), t]);
    }
    let exact = 0,
      partial = 0,
      diff = 0,
      dup = 0;
    for (const [ref, txs] of byRef) {
      const b = boletoByNumber.get(ref)!;
      expect(b).toBeDefined();
      if (txs.length > 1) dup++;
      const ratio = txs[0].amount / b.amount;
      if (ratio === 1) exact++;
      else if (ratio <= 0.6) partial++;
      else diff++;
    }
    expect(exact).toBeGreaterThanOrEqual(1);
    expect(partial).toBeGreaterThanOrEqual(1);
    expect(diff).toBeGreaterThanOrEqual(1);
    expect(dup).toBeGreaterThanOrEqual(1);
  });

  it('(e) mismo rng, mismo resultado', () => {
    const again = generateSeed(NOW, mulberry32(42), {
      sellerId: 'seller-1',
      epoch: 7,
    });
    expect(again).toEqual(seed);
  });

  it('los 20 clientes tienen CNPJ válidos y únicos, y todas las regiones', () => {
    expect(seed.clients).toHaveLength(20);
    expect(seed.clients.every((c) => isValidCnpj(c.cnpj))).toBe(true);
    expect(new Set(seed.clients.map((c) => c.cnpj)).size).toBe(20);
    expect(new Set(seed.clients.map((c) => c.region))).toEqual(
      new Set(['Sur', 'Sudeste', 'Centro-Oeste', 'Nordeste', 'Norte']),
    );
    expect(seed.clients.map((c) => c.name)).toEqual(
      SEED_CLIENTS.map((c) => c.name),
    );
  });

  it('productos con los precios exactos del catálogo', () => {
    const price = (name: string) =>
      seed.products.find((p) => p.name === name)?.unit_price;
    expect(price('ErgoPro Executive negro')).toBe(3490);
    expect(price('ErgoPro Executive gris')).toBe(3490);
    expect(price('ErgoPro Specialist negro')).toBe(2490);
    expect(price('ErgoPro Core gris')).toBe(1890);
    expect(price('SmartDesk Pro Dual 160')).toBe(4800);
    expect(price('SmartDesk Pro Studio 140')).toBe(3600);
    expect(price('SmartDesk Pro Compact 120')).toBe(2700);
    expect(price('Silence Quad')).toBe(28000);
    expect(price('Silence Duo')).toBe(21000);
    expect(price('Silence Solo')).toBe(14500);
  });

  it('las decisiones de crédito cubren los tres resultados de la matriz por defecto', () => {
    expect(new Set(seed.credit_decisions.map((d) => d.outcome))).toEqual(
      new Set(['auto_approved', 'analyst', 'manager']),
    );
  });

  it('versión de reglas por defecto, flags encendidos y toda fila con la época dada', () => {
    expect(seed.rule_versions).toHaveLength(1);
    expect(seed.rule_versions[0]).toMatchObject({
      version: 1,
      status: 'published',
      is_default: true,
    });
    expect(seed.rule_versions[0].thresholds).toEqual({
      autoMaxAmount: 50000,
      autoMinScore: 700,
      autoMinCnpjAgeYears: 2,
      autoMaxOpenDebt: 0,
      analystMaxAmount: 150000,
      analystMinScore: 600,
    });
    expect(seed.flags.map((f) => f.module).sort()).toEqual([
      'credit_engine',
      'pdf_extraction',
    ]);
    expect(seed.flags.every((f) => f.enabled && f.revert_at === null)).toBe(
      true,
    );
    for (const rows of Object.values(seed)) {
      expect((rows as { epoch: number }[]).every((r) => r.epoch === 7)).toBe(
        true,
      );
    }
    expect(seed.orders.every((o) => o.seller_id === 'seller-1')).toBe(true);
  });
});

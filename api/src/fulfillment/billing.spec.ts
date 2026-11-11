import { buildBoletos } from './billing';

const issued = new Date('2026-03-10T12:00:00Z');
const cents = (n: number) => Math.round(n * 100);

describe('buildBoletos', () => {
  it('30 días: un boleto por el total, a 30 días', () => {
    const b = buildBoletos(1000.5, '30', issued);
    expect(b).toHaveLength(1);
    expect(b[0].amount).toBe(1000.5);
    expect(b[0].dueDate.getTime()).toBe(issued.getTime() + 30 * 86400e3);
  });

  it('30/60/90: tres boletos a 30, 60 y 90 días que suman exacto con total no divisible por 3', () => {
    const total = 1000.01;
    const b = buildBoletos(total, '30/60/90', issued);
    expect(b.map((x) => (x.dueDate.getTime() - issued.getTime()) / 86400e3)).toEqual([30, 60, 90]);
    expect(b.reduce((s, x) => s + cents(x.amount), 0)).toBe(cents(total));
    // el último absorbe el redondeo
    expect(b[0].amount).toBe(333.33);
    expect(b[1].amount).toBe(333.33);
    expect(b[2].amount).toBe(333.35);
  });

  it('tarjeta: sin boletos', () => {
    expect(buildBoletos(500, 'card', issued)).toEqual([]);
  });

  it('numera los boletos con el prefijo dado', () => {
    const b = buildBoletos(300, '30/60/90', issued, 'BOL-00042');
    expect(b.map((x) => x.number)).toEqual(['BOL-00042-1', 'BOL-00042-2', 'BOL-00042-3']);
  });
});

describe('buildBoletos: totales de borde', () => {
  const sum = (b: { amount: number }[]) => b.reduce((s, x) => s + Math.round(x.amount * 100), 0);

  it('100.00 -> 33.33, 33.33, 33.34', () => {
    const b = buildBoletos(100, '30/60/90', issued);
    expect(b.map((x) => x.amount)).toEqual([33.33, 33.33, 33.34]);
    expect(sum(b)).toBe(10000);
  });

  it('99.99 -> 33.33 x3', () => {
    const b = buildBoletos(99.99, '30/60/90', issued);
    expect(b.map((x) => x.amount)).toEqual([33.33, 33.33, 33.33]);
    expect(sum(b)).toBe(9999);
  });
});

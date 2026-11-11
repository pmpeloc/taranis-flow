import { DEFAULT_THRESHOLDS } from '../governance/rules';
import { CreditOutcome, evaluateCredit } from './credit-engine';

const T = DEFAULT_THRESHOLDS;
const base = { amount: 12000, score: 720, cnpjAgeYears: 6, openDebt: 0 };
const run = (o: Partial<typeof base>) => evaluateCredit({ ...base, ...o }, T, 3);

describe('evaluateCredit', () => {
  const cases: [string, Partial<typeof base>, CreditOutcome][] = [
    ['todo justo en el borde automático', { amount: 50000, score: 700, cnpjAgeYears: 2, openDebt: 0 }, 'auto_approved'],
    ['monto 50.001 -> analista', { amount: 50001 }, 'analyst'],
    ['score 699 -> analista', { score: 699 }, 'analyst'],
    ['CNPJ 1,9 años -> analista', { cnpjAgeYears: 1.9 }, 'analyst'],
    ['deuda > 0 -> no automático', { openDebt: 1 }, 'analyst'],
    ['score 650 y 100.000 -> analista', { score: 650, amount: 100000 }, 'analyst'],
    ['borde del analista: 150.000 y 600', { amount: 150000, score: 600 }, 'analyst'],
    ['monto 150.001 -> gerente', { amount: 150001, score: 800 }, 'manager'],
    ['score 599 -> gerente', { amount: 10000, score: 599 }, 'manager'],
    ['200.000 -> gerente', { amount: 200000 }, 'manager'],
  ];
  it.each(cases)('%s', (_n, over, expected) => {
    expect(run(over).outcome).toBe(expected);
  });

  it('explicación determinista del tramo automático', () => {
    expect(run({}).explanation).toBe(
      'Versión 3 — tramo automático: monto 12.000 ≤ 50.000, score 720 ≥ 700, CNPJ 6 años ≥ 2, deuda 0 ≤ 0',
    );
    expect(run({})).toEqual(run({}));
  });

  it('el resultado nunca puede ser rejected (tipo)', () => {
    // @ts-expect-error la máquina no rechaza: 'rejected' no es un CreditOutcome
    const bad: CreditOutcome = 'rejected';
    expect(['auto_approved', 'analyst', 'manager']).not.toContain(bad);
  });
});

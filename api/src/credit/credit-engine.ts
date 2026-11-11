import { Thresholds } from '../governance/rules';

// La máquina nunca rechaza: solo decide quién aprueba. `rejected` solo lo registra una persona.
export type CreditOutcome = 'auto_approved' | 'analyst' | 'manager';

export interface CreditInput {
  amount: number;
  score: number;
  cnpjAgeYears: number;
  openDebt: number;
}

export interface CreditResult {
  outcome: CreditOutcome;
  rule: string;
  explanation: string;
}

// Formato es-AR sin depender de ICU: 12000 -> "12.000".
const n = (v: number) =>
  String(Math.round(v * 100) / 100).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// Función pura y determinista: mismo input, mismas reglas -> misma decisión y misma explicación.
export function evaluateCredit(
  input: CreditInput,
  t: Thresholds,
  version: number,
): CreditResult {
  const { amount, score, cnpjAgeYears, openDebt } = input;
  const okAmount = amount <= t.autoMaxAmount;
  const okScore = score >= t.autoMinScore;
  const okAge = cnpjAgeYears >= t.autoMinCnpjAgeYears;
  const okDebt = openDebt <= t.autoMaxOpenDebt;

  if (okAmount && okScore && okAge && okDebt) {
    return {
      outcome: 'auto_approved',
      rule: 'auto',
      explanation:
        `Versión ${version} — tramo automático: monto ${n(amount)} ≤ ${n(t.autoMaxAmount)}, ` +
        `score ${n(score)} ≥ ${n(t.autoMinScore)}, CNPJ ${n(cnpjAgeYears)} años ≥ ${n(t.autoMinCnpjAgeYears)}, ` +
        `deuda ${n(openDebt)} ≤ ${n(t.autoMaxOpenDebt)}`,
    };
  }

  // Qué umbral automático no se cumplió (para que la bandeja explique por qué hay una persona).
  const fails: string[] = [];
  if (!okAmount) fails.push(`monto ${n(amount)} > ${n(t.autoMaxAmount)}`);
  if (!okScore) fails.push(`score ${n(score)} < ${n(t.autoMinScore)}`);
  if (!okAge) fails.push(`CNPJ ${n(cnpjAgeYears)} años < ${n(t.autoMinCnpjAgeYears)}`);
  if (!okDebt) fails.push(`deuda ${n(openDebt)} > ${n(t.autoMaxOpenDebt)}`);

  if (amount <= t.analystMaxAmount && score >= t.analystMinScore) {
    return {
      outcome: 'analyst',
      rule: 'analyst',
      explanation:
        `Versión ${version} — tramo del analista: fuera del automático (${fails.join(', ')}); ` +
        `monto ${n(amount)} ≤ ${n(t.analystMaxAmount)}, score ${n(score)} ≥ ${n(t.analystMinScore)}`,
    };
  }

  const analystFails: string[] = [];
  if (amount > t.analystMaxAmount) analystFails.push(`monto ${n(amount)} > ${n(t.analystMaxAmount)}`);
  if (score < t.analystMinScore) analystFails.push(`score ${n(score)} < ${n(t.analystMinScore)}`);
  return {
    outcome: 'manager',
    rule: 'manager',
    explanation: `Versión ${version} — tramo del gerente: fuera del tramo del analista (${analystFails.join(', ')})`,
  };
}

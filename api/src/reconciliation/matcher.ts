// Cruce determinista de extracto bancario contra boletos. Función pura: no toca la base.

export interface BankTx {
  id: string;
  amount: number;
  reference: string | null;
  payerCnpj: string | null;
}

export interface Boleto {
  id: string;
  number: string;
  amount: number;
  status: 'open' | 'paid' | 'partial';
  payerCnpj: string | null;
}

export type ReviewReason = 'partial' | 'amount_diff' | 'duplicate' | 'no_reference';

export interface MatchResult {
  exact: { txId: string; boletoId: string }[];
  review: { txId: string; candidateBoletoId: string | null; reason: ReviewReason }[];
}

// Un pago menor al boleto es parcial; si la diferencia es chica (<= 5 %) se trata como diferencia
// de monto (descuento, comisión bancaria) y no como pago parcial.
export const PARTIAL_TOLERANCE = 0.05;

const cents = (n: number) => Math.round(n * 100);
const digits = (s: string | null) => (s ?? '').replace(/\D/g, '');

// Los montos se comparan en centavos y los CNPJ por dígitos. Las transacciones se procesan en el
// orden recibido: la primera que calza gana el boleto y las siguientes van a revisión como duplicado.
export function match(transactions: BankTx[], boletos: Boleto[]): MatchResult {
  const byNumber = new Map(boletos.map((b) => [b.number, b]));
  const used = new Set<string>();
  const result: MatchResult = { exact: [], review: [] };

  for (const tx of transactions) {
    const boleto = tx.reference ? byNumber.get(tx.reference) : undefined;

    if (!boleto) {
      // Sin boleto referenciado: mejor candidato por CNPJ + monto entre los boletos abiertos libres.
      const candidate = boletos.find(
        (b) =>
          b.status === 'open' &&
          !used.has(b.id) &&
          digits(b.payerCnpj) !== '' &&
          digits(b.payerCnpj) === digits(tx.payerCnpj) &&
          cents(b.amount) === cents(tx.amount),
      );
      result.review.push({ txId: tx.id, candidateBoletoId: candidate?.id ?? null, reason: 'no_reference' });
      continue;
    }

    // Boleto ya pagado, o ya usado por un pago exacto de esta corrida: segundo pago.
    if (used.has(boleto.id) || boleto.status === 'paid') {
      result.review.push({ txId: tx.id, candidateBoletoId: boleto.id, reason: 'duplicate' });
      continue;
    }

    const sameCnpj = digits(boleto.payerCnpj) === digits(tx.payerCnpj);
    const paid = cents(tx.amount);
    const due = cents(boleto.amount);

    if (boleto.status === 'open' && sameCnpj && paid === due) {
      used.add(boleto.id);
      result.exact.push({ txId: tx.id, boletoId: boleto.id });
    } else if (boleto.status === 'open' && sameCnpj && paid < due && paid < due * (1 - PARTIAL_TOLERANCE)) {
      result.review.push({ txId: tx.id, candidateBoletoId: boleto.id, reason: 'partial' });
    } else {
      // Monto distinto, CNPJ distinto o boleto ya parcial: lo resuelve una persona.
      result.review.push({ txId: tx.id, candidateBoletoId: boleto.id, reason: 'amount_diff' });
    }
  }
  return result;
}

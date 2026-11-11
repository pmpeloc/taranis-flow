export type PaymentTerms = '30' | '30/60/90' | 'card';

export interface BoletoPlan {
  number: string;
  dueDate: Date;
  amount: number;
}

const DAY = 86400e3;

// Cuotas de la factura simulada. Trabaja en centavos enteros: las cuotas iguales se redondean
// hacia abajo y la última absorbe la diferencia, así la suma da exacto el total.
export function buildBoletos(
  total: number,
  terms: PaymentTerms,
  issuedAt: Date,
  numberPrefix = 'BOL-00000',
): BoletoPlan[] {
  if (terms === 'card') return [];
  const days = terms.split('/').map(Number);
  const totalCents = Math.round(total * 100);
  const eachCents = Math.floor(totalCents / days.length);
  return days.map((d, i) => {
    const cents = i === days.length - 1 ? totalCents - eachCents * (days.length - 1) : eachCents;
    return {
      number: `${numberPrefix}-${i + 1}`,
      dueDate: new Date(issuedAt.getTime() + d * DAY),
      amount: cents / 100,
    };
  });
}

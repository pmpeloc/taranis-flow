// Utilidades de CNPJ: validación con dígitos verificadores y armado de CNPJ válidos.
// Las usan el seed de demo y la validación del formulario de pedidos.

const WEIGHTS_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const WEIGHTS_2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

function checkDigit(digits: number[], weights: number[]): number {
  const sum = digits.reduce((acc, d, i) => acc + d * weights[i], 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

// Aplica la máscara 00.000.000/0000-00 a 14 dígitos.
export function formatCnpj(digits14: string): string {
  return digits14.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    '$1.$2.$3/$4-$5',
  );
}

// Arma un CNPJ válido (con máscara) a partir de 12 dígitos base.
export function buildCnpj(base12: string): string {
  if (!/^\d{12}$/.test(base12)) {
    throw new Error('La base del CNPJ debe tener exactamente 12 dígitos');
  }
  const base = base12.split('').map(Number);
  const d1 = checkDigit(base, WEIGHTS_1);
  const d2 = checkDigit([...base, d1], WEIGHTS_2);
  return formatCnpj(`${base12}${d1}${d2}`);
}

// Valida un CNPJ, con o sin máscara.
export function isValidCnpj(cnpj: string): boolean {
  const digits = cnpj.replace(/\D/g, '');
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;
  return buildCnpj(digits.slice(0, 12)).replace(/\D/g, '') === digits;
}

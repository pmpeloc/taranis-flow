// Parser del extracto bancario de demo. Columnas fijas: fecha,monto,referencia,cnpj_pagador.

export const CSV_HEADER = 'fecha,monto,referencia,cnpj_pagador';

export interface CsvRow {
  date: string;
  amount: number;
  reference: string;
  payerCnpj: string;
}

export interface CsvResult {
  rows: CsvRow[];
  errors: string[];
}

const isRealDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

// Devuelve las filas válidas y los errores con su número de línea (1 = encabezado).
export function parseStatementCsv(csv: string): CsvResult {
  const lines = csv.replace(/^﻿/, '').split(/\r?\n/);
  const errors: string[] = [];
  const rows: CsvRow[] = [];
  if ((lines[0] ?? '').trim() !== CSV_HEADER) {
    return { rows, errors: [`Línea 1: el encabezado debe ser "${CSV_HEADER}"`] };
  }
  lines.forEach((raw, i) => {
    if (i === 0 || raw.trim() === '') return;
    const line = i + 1;
    const cols = raw.split(',').map((c) => c.trim());
    if (cols.length !== 4) {
      errors.push(`Línea ${line}: se esperaban 4 columnas y hay ${cols.length}${cols.length > 4 ? ' (¿el monto usa coma decimal? usá punto)' : ''}`);
      return;
    }
    const [date, amountText, reference, payerCnpj] = cols;
    const amount = Number(amountText);
    if (!isRealDate(date)) {
      errors.push(`Línea ${line}: fecha inválida "${date}" (formato AAAA-MM-DD)`);
    } else if (!amountText || !/^\d+(\.\d{1,2})?$/.test(amountText) || !Number.isFinite(amount) || amount <= 0) {
      errors.push(`Línea ${line}: monto inválido "${amountText}"`);
    } else if (!reference) {
      errors.push(`Línea ${line}: falta la referencia`);
    } else if (!/^\d{14}$|^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(payerCnpj)) {
      errors.push(`Línea ${line}: CNPJ inválido "${payerCnpj}"`);
    } else {
      rows.push({ date, amount, reference, payerCnpj });
    }
  });
  if (rows.length === 0 && errors.length === 0) errors.push('El extracto no tiene filas');
  return { rows, errors };
}

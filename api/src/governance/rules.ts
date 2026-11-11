// Umbrales de la matriz de alzada de crédito.
export type Thresholds = {
  autoMaxAmount: number;
  autoMinScore: number;
  autoMinCnpjAgeYears: number;
  autoMaxOpenDebt: number;
  analystMaxAmount: number;
  analystMinScore: number;
};

// Versión por defecto (coherente con el catálogo: 30/60/90 exige CNPJ > 2 años).
export const DEFAULT_THRESHOLDS: Thresholds = {
  autoMaxAmount: 50000,
  autoMinScore: 700,
  autoMinCnpjAgeYears: 2,
  autoMaxOpenDebt: 0,
  analystMaxAmount: 150000,
  analystMinScore: 600,
};

// Una versión o flag publicado desde la interfaz vuelve solo a la de por defecto a los 30 minutos.
export const REVERT_AFTER_MS = 30 * 60 * 1000;

const MAX_AMOUNT = 1_000_000;

// Devuelve un mapa de errores por campo, o null si los umbrales son válidos.
export function validateThresholds(
  t: Thresholds,
): Record<keyof Thresholds, string> | null {
  const errors: Partial<Record<keyof Thresholds, string>> = {};
  const inRange = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

  const amounts: (keyof Thresholds)[] = [
    'autoMaxAmount',
    'autoMaxOpenDebt',
    'analystMaxAmount',
  ];
  for (const k of amounts) {
    if (!inRange(t[k], 0, MAX_AMOUNT))
      errors[k] = 'Debe ser un monto entre 0 y 1.000.000 USD.';
  }
  for (const k of ['autoMinScore', 'analystMinScore'] as const) {
    if (!inRange(t[k], 300, 1000)) errors[k] = 'Debe ser un score entre 300 y 1000.';
  }
  if (!inRange(t.autoMinCnpjAgeYears, 0, 50))
    errors.autoMinCnpjAgeYears = 'Debe ser una antigüedad entre 0 y 50 años.';

  if (!errors.autoMaxAmount && !errors.analystMaxAmount && t.autoMaxAmount > t.analystMaxAmount)
    errors.autoMaxAmount = 'El tope automático no puede superar el tope del analista.';
  if (!errors.autoMinScore && !errors.analystMinScore && t.autoMinScore < t.analystMinScore)
    errors.autoMinScore =
      'El score mínimo automático no puede ser menor que el del analista.';

  return Object.keys(errors).length > 0
    ? (errors as Record<keyof Thresholds, string>)
    : null;
}

// Si la versión vigente no es la de por defecto y ya venció, aplica la de respaldo.
export function resolveActive<
  T extends { revertAt: Date | null; isDefault: boolean },
>(current: T, fallback: T, now: Date): T {
  if (!current.isDefault && current.revertAt && now >= current.revertAt)
    return fallback;
  return current;
}

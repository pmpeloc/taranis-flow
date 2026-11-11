import {
  DEFAULT_THRESHOLDS,
  REVERT_AFTER_MS,
  resolveActive,
  validateThresholds,
} from './rules';

describe('validateThresholds', () => {
  it('los umbrales por defecto son válidos', () => {
    expect(validateThresholds(DEFAULT_THRESHOLDS)).toBeNull();
  });

  it('rechaza un monto negativo con error por campo', () => {
    const errors = validateThresholds({ ...DEFAULT_THRESHOLDS, autoMaxAmount: -1 });
    expect(errors?.autoMaxAmount).toBeDefined();
  });

  it('rechaza un score de 5000', () => {
    const errors = validateThresholds({ ...DEFAULT_THRESHOLDS, autoMinScore: 5000 });
    expect(errors?.autoMinScore).toBeDefined();
  });

  it('rechaza auto mayor que analista', () => {
    const errors = validateThresholds({
      ...DEFAULT_THRESHOLDS,
      autoMaxAmount: 200000,
      analystMaxAmount: 150000,
    });
    expect(errors?.autoMaxAmount).toBeDefined();
  });

  it('rechaza score automático menor que el del analista', () => {
    const errors = validateThresholds({
      ...DEFAULT_THRESHOLDS,
      autoMinScore: 500,
      analystMinScore: 600,
    });
    expect(errors?.autoMinScore).toBeDefined();
  });

  it('rechaza antigüedad fuera de 0-50 y valores no numéricos', () => {
    const errors = validateThresholds({
      ...DEFAULT_THRESHOLDS,
      autoMinCnpjAgeYears: 51,
      autoMaxOpenDebt: Number.NaN,
    });
    expect(errors?.autoMinCnpjAgeYears).toBeDefined();
    expect(errors?.autoMaxOpenDebt).toBeDefined();
  });
});

describe('resolveActive', () => {
  const now = new Date('2026-01-01T12:00:00Z');
  const fallback = { id: 'default', revertAt: null, isDefault: true };
  const published = (revertAt: Date) => ({ id: 'v2', revertAt, isDefault: false });

  it('antes de 30 minutos devuelve la versión actual', () => {
    const current = published(new Date(now.getTime() + 1000));
    expect(resolveActive(current, fallback, now)).toBe(current);
  });

  it('a los 30 minutos exactos devuelve la de por defecto', () => {
    const publishedAt = new Date(now.getTime() - REVERT_AFTER_MS);
    const current = published(new Date(publishedAt.getTime() + REVERT_AFTER_MS));
    expect(resolveActive(current, fallback, now)).toBe(fallback);
  });

  it('la versión por defecto nunca revierte', () => {
    const current = { id: 'd', revertAt: new Date(0), isDefault: true };
    expect(resolveActive(current, fallback, now)).toBe(current);
  });

  it('sin revertAt no revierte', () => {
    const current = { id: 'x', revertAt: null, isDefault: false };
    expect(resolveActive(current, fallback, now)).toBe(current);
  });
});

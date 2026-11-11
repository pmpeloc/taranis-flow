import { freightMode } from './freight';

describe('freightMode', () => {
  it('36.000 en capital de Sudeste es CIF', () => {
    expect(freightMode(36000, { region: 'Sudeste', isCapital: true })).toBe('CIF');
  });
  it('36.000 en Nordeste es compartido', () => {
    expect(freightMode(36000, { region: 'Nordeste', isCapital: true })).toBe('shared');
  });
  it('35.000 exacto es compartido', () => {
    expect(freightMode(35000, { region: 'Sur', isCapital: true })).toBe('shared');
  });
  it('fuera de capital es compartido', () => {
    expect(freightMode(40000, { region: 'Sur', isCapital: false })).toBe('shared');
  });
});

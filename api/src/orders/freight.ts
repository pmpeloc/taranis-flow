export type Region = 'Sur' | 'Sudeste' | 'Centro-Oeste' | 'Nordeste' | 'Norte';
export type FreightMode = 'CIF' | 'shared';

// Umbral de flete CIF (USD): se necesita un total estrictamente mayor.
export const CIF_MIN_TOTAL = 35000;

// CIF solo si el total supera el umbral y el cliente está en capital de Sur o Sudeste.
export function freightMode(
  total: number,
  client: { region: Region; isCapital: boolean },
): FreightMode {
  return total > CIF_MIN_TOTAL &&
    client.isCapital &&
    (client.region === 'Sur' || client.region === 'Sudeste')
    ? 'CIF'
    : 'shared';
}

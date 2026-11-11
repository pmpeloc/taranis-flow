import { buildCnpj } from './cnpj';
import { Client, OrderInput, Product, validateOrder } from './order-validation';

const catalog: Product[] = [
  { id: 'p1', unitPrice: 1000 },
  { id: 'p2', unitPrice: 500 },
];
const client: Client = {
  id: 'c1',
  cnpj: buildCnpj('112223330001'),
  stateRegistration: '123456789',
  region: 'Sudeste',
  isCapital: true,
  cnpjAgeYears: 5,
};
const base: OrderInput = {
  clientId: 'c1',
  items: [{ productId: 'p1', qty: 2, unitPrice: 1000 }],
  paymentTerms: '30',
  source: 'form',
};
const fields = (r: ReturnType<typeof validateOrder>) => r.errors.map((e) => e.field);

describe('validateOrder', () => {
  it('pedido válido: ok, total y flete', () => {
    const r = validateOrder(base, catalog, client);
    expect(r).toMatchObject({ ok: true, total: 2000, freight: 'shared', offTableItems: [] });
  });
  it('flete CIF cuando supera 35.000 en capital del Sudeste', () => {
    const r = validateOrder(
      { ...base, items: [{ productId: 'p1', qty: 36, unitPrice: 1000 }] },
      catalog,
      client,
    );
    expect(r.freight).toBe('CIF');
  });
  it('CNPJ inválido', () => {
    const r = validateOrder(base, catalog, { ...client, cnpj: '11.222.333/0001-82' });
    expect(r.ok).toBe(false);
    expect(fields(r)).toContain('clientId');
  });
  it('IE vacía', () => {
    const r = validateOrder(base, catalog, { ...client, stateRegistration: ' ' });
    expect(r.ok).toBe(false);
  });
  it('producto inexistente', () => {
    const r = validateOrder(
      { ...base, items: [{ productId: 'nope', qty: 1, unitPrice: 1 }] },
      catalog,
      client,
    );
    expect(fields(r)).toContain('items.0.productId');
  });
  it('cantidad menor a 1', () => {
    const r = validateOrder(
      { ...base, items: [{ productId: 'p1', qty: 0, unitPrice: 1000 }] },
      catalog,
      client,
    );
    expect(fields(r)).toContain('items.0.qty');
  });
  it('30/60/90 con CNPJ de menos de 2 años', () => {
    const r = validateOrder({ ...base, paymentTerms: '30/60/90' }, catalog, {
      ...client,
      cnpjAgeYears: 1.5,
    });
    expect(fields(r)).toContain('paymentTerms');
  });
  it('30/60/90 con 2 años exactos es válido', () => {
    const r = validateOrder({ ...base, paymentTerms: '30/60/90' }, catalog, {
      ...client,
      cnpjAgeYears: 2,
    });
    expect(r.ok).toBe(true);
  });
  it('precio fuera de tabla: ok pero marcado', () => {
    const r = validateOrder(
      { ...base, items: [{ productId: 'p1', qty: 1, unitPrice: 900 }] },
      catalog,
      client,
    );
    expect(r.ok).toBe(true);
    expect(r.offTableItems).toEqual(['p1']);
    expect(r.total).toBe(900);
  });
});

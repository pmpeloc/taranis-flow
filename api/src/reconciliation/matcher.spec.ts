import { Boleto, BankTx, match } from './matcher';

const boleto = (over: Partial<Boleto> = {}): Boleto => ({
  id: 'b1',
  number: 'BOL-00001-1',
  amount: 1000,
  status: 'open',
  payerCnpj: '12.345.000/0001-02',
  ...over,
});
const tx = (over: Partial<BankTx> = {}): BankTx => ({
  id: 't1',
  amount: 1000,
  reference: 'BOL-00001-1',
  payerCnpj: '12.345.000/0001-02',
  ...over,
});

describe('match', () => {
  it('exacto: misma referencia, CNPJ y monto con boleto open', () => {
    expect(match([tx()], [boleto()])).toEqual({ exact: [{ txId: 't1', boletoId: 'b1' }], review: [] });
  });

  it('compara montos en centavos (sin error de punto flotante)', () => {
    const r = match([tx({ amount: 0.1 + 0.2 })], [boleto({ amount: 0.3 })]);
    expect(r.exact).toHaveLength(1);
  });

  it('segundo pago del mismo boleto va a revisión como duplicate', () => {
    const r = match([tx({ id: 't1' }), tx({ id: 't2' })], [boleto()]);
    expect(r.exact).toEqual([{ txId: 't1', boletoId: 'b1' }]);
    expect(r.review).toEqual([{ txId: 't2', candidateBoletoId: 'b1', reason: 'duplicate' }]);
  });

  it('pago sobre un boleto ya paid es duplicate y nunca exacto', () => {
    const r = match([tx()], [boleto({ status: 'paid' })]);
    expect(r.exact).toEqual([]);
    expect(r.review[0].reason).toBe('duplicate');
  });

  it('monto menor al boleto es partial', () => {
    const r = match([tx({ amount: 500 })], [boleto()]);
    expect(r.review).toEqual([{ txId: 't1', candidateBoletoId: 'b1', reason: 'partial' }]);
  });

  it('monto mayor, o apenas menor, es amount_diff', () => {
    expect(match([tx({ amount: 1200 })], [boleto()]).review[0].reason).toBe('amount_diff');
    expect(match([tx({ amount: 990 })], [boleto()]).review[0].reason).toBe('amount_diff');
  });

  it('CNPJ distinto con la referencia correcta va a revisión, no a exacto', () => {
    const r = match([tx({ payerCnpj: '99.999.999/0001-99' })], [boleto()]);
    expect(r.exact).toEqual([]);
    expect(r.review[0].reason).toBe('amount_diff');
  });

  it('boleto en estado partial nunca queda exacto', () => {
    const r = match([tx()], [boleto({ status: 'partial' })]);
    expect(r.exact).toEqual([]);
    expect(r.review[0].reason).toBe('amount_diff');
  });

  it('sin referencia conocida: no_reference con el candidato por CNPJ + monto', () => {
    const r = match([tx({ reference: 'XXX' })], [boleto()]);
    expect(r.review).toEqual([{ txId: 't1', candidateBoletoId: 'b1', reason: 'no_reference' }]);
  });

  it('sin referencia ni candidato: candidateBoletoId null', () => {
    const r = match([tx({ reference: null, amount: 7 })], [boleto()]);
    expect(r.review).toEqual([{ txId: 't1', candidateBoletoId: null, reason: 'no_reference' }]);
  });
});

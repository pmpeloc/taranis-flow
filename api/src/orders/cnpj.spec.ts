import { buildCnpj, isValidCnpj } from './cnpj';

describe('cnpj', () => {
  it('acepta un CNPJ válido con máscara y solo dígitos', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11222333000181')).toBe(true);
  });

  it('rechaza dígitos verificadores incorrectos, largo erróneo y repetidos', () => {
    expect(isValidCnpj('11.222.333/0001-82')).toBe(false);
    expect(isValidCnpj('1122233300018')).toBe(false);
    expect(isValidCnpj('00000000000000')).toBe(false);
  });

  it('buildCnpj arma un CNPJ válido desde 12 dígitos', () => {
    expect(buildCnpj('112223330001')).toBe('11.222.333/0001-81');
    expect(isValidCnpj(buildCnpj('123456780001'))).toBe(true);
  });

  it('buildCnpj rechaza una base que no tiene 12 dígitos', () => {
    expect(() => buildCnpj('123')).toThrow();
  });
});

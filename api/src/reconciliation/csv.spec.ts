import { parseStatementCsv } from './csv';

const H = 'fecha,monto,referencia,cnpj_pagador';

describe('parseStatementCsv', () => {
  it('lee filas válidas', () => {
    const r = parseStatementCsv(`${H}\n2026-11-09,1500.50,BOL-00001-1,12.345.000/0001-02\n`);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([{ date: '2026-11-09', amount: 1500.5, reference: 'BOL-00001-1', payerCnpj: '12.345.000/0001-02' }]);
  });

  it('informa cada fila mala con su número de línea', () => {
    const r = parseStatementCsv(
      `${H}\n2026-11-09,10,A,12.345.000/0001-02\n2026-13-40,10,A,12.345.000/0001-02\n2026-11-09,abc,A,12.345.000/0001-02\n2026-11-09,10,,12.345.000/0001-02\n2026-11-09,10,A,123\n2026-11-09,10`,
    );
    expect(r.rows).toHaveLength(1);
    expect(r.errors.map((e) => e.slice(0, 8))).toEqual(['Línea 3:', 'Línea 4:', 'Línea 5:', 'Línea 6:', 'Línea 7:']);
  });

  it('rechaza montos con coma o más de 2 decimales y sugiere el punto', () => {
    const r = parseStatementCsv(`${H}
2026-11-09,1500,50,A,12.345.000/0001-02
2026-11-09,1.234,A,12.345.000/0001-02`);
    expect(r.errors[0]).toContain('punto');
    expect(r.errors[1]).toMatch(/monto inválido/);
  });

  it('rechaza un encabezado incorrecto', () => {
    expect(parseStatementCsv('a,b\n1,2').errors[0]).toMatch(/^Línea 1/);
  });

  it('rechaza un extracto vacío', () => {
    expect(parseStatementCsv(`${H}\n`).errors).toEqual(['El extracto no tiene filas']);
  });
});

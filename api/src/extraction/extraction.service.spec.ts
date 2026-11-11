import { BadRequestException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import { dataClient } from '../common/supabase';
import { ExtractionService } from './extraction.service';
import { markMismatches } from './mismatch';
import { SAMPLE_RESULTS } from './sample-results';

jest.mock('../common/supabase');

const CATALOG = [
  { code: 'ERGO-COR-NEG', name: 'ErgoPro Core negro', variant: 'negro', unit_price: 1890 },
  { code: 'ERGO-COR-GRI', name: 'ErgoPro Core gris', variant: 'gris', unit_price: 1890 },
  { code: 'SIL-SOLO', name: 'Silence Solo', variant: null, unit_price: 14500 },
];
const CLIENTS = [{ name: 'LogiMax Transportes', cnpj: '12345137000167' }];

const GOOD_JSON = JSON.stringify({
  looksLikeProposal: true,
  client: { value: 'LogiMax Transportes', confidence: 'high' },
  cnpj: { value: '12.345.137/0001-67', confidence: 'high' },
  items: [
    {
      code: { value: 'SIL-SOLO', confidence: 'high' },
      qty: { value: 2, confidence: 'high' },
      unitPrice: { value: 14500, confidence: 'high' },
    },
  ],
  paymentTerms: { value: '30', confidence: 'high' },
});

async function pdf(pages = 1): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return Buffer.from(await doc.save());
}

function setup(
  opts: { cached?: any; used?: number; globalUsed?: number; enabled?: boolean; available?: boolean; output?: string } = {},
) {
  const upserts: Record<string, any[]> = {};
  const from = jest.fn().mockImplementation((table: string) => {
    let key = '';
    const chain: any = {
      select: () => chain,
      eq: (col: string, v: unknown) => {
        if (col === 'ip') key = String(v);
        return chain;
      },
      maybeSingle: () => {
        const n = key === 'global' ? opts.globalUsed : opts.used;
        return Promise.resolve({
          data:
            table === 'extraction_cache'
              ? (opts.cached ?? null)
              : table === 'usage'
                ? n === undefined
                  ? null
                  : { count: n }
                : null,
          error: null,
        });
      },
      upsert: (row: any) => {
        (upserts[table] ??= []).push(row);
        return Promise.resolve({ error: null });
      },
      then: (res: any) =>
        res({ data: table === 'products' ? CATALOG : table === 'clients' ? CLIENTS : [], error: null }),
    };
    return chain;
  });
  (dataClient as jest.Mock).mockReturnValue({ from });
  const reader = {
    isAvailable: jest.fn().mockReturnValue(opts.available ?? true),
    read: jest.fn().mockResolvedValue(opts.output ?? GOOD_JSON),
  };
  const governance = { isEnabled: jest.fn().mockResolvedValue(opts.enabled ?? true) };
  const service = new ExtractionService({ current: async () => 1 } as any, governance as any, reader);
  return { service, reader, upserts };
}

describe('ExtractionService.extract', () => {
  it('rechaza lo que no es PDF sin llamar a la API', async () => {
    const { service, reader } = setup();
    await expect(service.extract(Buffer.from('hola'), '1.1.1.1')).rejects.toThrow(/PDF/);
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('rechaza 15 MB sin llamar a la API', async () => {
    const { service, reader } = setup();
    const big = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(15 * 1024 * 1024)]);
    await expect(service.extract(big, 'ip')).rejects.toThrow(/2 MB/);
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('rechaza 10 páginas sin llamar a la API', async () => {
    const { service, reader } = setup();
    await expect(service.extract(await pdf(10), 'ip')).rejects.toThrow(/3 páginas/);
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('rechaza un PDF dañado con 400', async () => {
    const { service, reader } = setup();
    await expect(service.extract(Buffer.from('%PDF-1.4 roto'), 'ip')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('caché hit: no llama a la API ni descuenta cupo', async () => {
    const { service, reader, upserts } = setup({ cached: { result: SAMPLE_RESULTS[0].result } });
    const out = await service.extract(await pdf(), 'ip');
    expect(out.looksLikeProposal).toBe(true);
    expect(reader.read).not.toHaveBeenCalled();
    expect(upserts.usage).toBeUndefined();
  });

  it('llamada real: lee, descuenta cupo y cachea', async () => {
    const { service, reader, upserts } = setup({ used: 3 });
    const out = await service.extract(await pdf(), 'ip');
    expect(reader.read).toHaveBeenCalledTimes(1);
    expect(upserts.usage[0]).toMatchObject({ ip: 'ip', count: 4 });
    expect(upserts.extraction_cache).toHaveLength(1);
    expect(out.items[0].unitPrice.mismatch).toBeUndefined();
  });

  it('el pedido 11 del día da 429', async () => {
    const { service, reader } = setup({ used: 10 });
    const err = await service.extract(await pdf(), 'ip').catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(429);
    expect(err.message).toBe('Llegaste al límite diario de lecturas de PDF de la demo');
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('tope global diario: 429 sin llamar a la API', async () => {
    const { service, reader } = setup({ used: 0, globalUsed: 200 });
    const err = await service.extract(await pdf(), 'ip').catch((e) => e);
    expect(err.getStatus()).toBe(429);
    expect(err.message).toBe('La lectura de PDF de la demo alcanzó su límite diario');
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('sin clave de la API: 503 y sin gastar cupo', async () => {
    const { service, upserts } = setup({ available: false });
    const err = await service.extract(await pdf(), 'ip').catch((e) => e);
    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect(err.message).toBe('La lectura de PDF no está disponible');
    expect(upserts.usage).toBeUndefined();
  });

  it('módulo apagado por gobernanza: 503', async () => {
    const { service, reader } = setup({ enabled: false });
    await expect(service.extract(await pdf(), 'ip')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('looksLikeProposal=false se devuelve tal cual, sin marcas', async () => {
    const { service } = setup({ output: '{"looksLikeProposal": false}' });
    const out = await service.extract(await pdf(), 'ip');
    expect(out.looksLikeProposal).toBe(false);
    expect(out.items).toEqual([]);
  });

  it('JSON inválido del modelo: ruta segura, sin 500 ni caché', async () => {
    const { service, upserts } = setup({ output: 'No pude leerlo' });
    const out = await service.extract(await pdf(), 'ip');
    expect(out.looksLikeProposal).toBe(false);
    expect(upserts.extraction_cache).toBeUndefined();
  });

  it('acepta JSON envuelto en un bloque de código', async () => {
    const { service } = setup({ output: '```json\n' + GOOD_JSON + '\n```' });
    expect((await service.extract(await pdf(), 'ip')).looksLikeProposal).toBe(true);
  });
});

describe('markMismatches', () => {
  const hi = <T>(value: T) => ({ value, confidence: 'high' as const });
  const order = (code: string, price: number, description?: string) => ({
    looksLikeProposal: true,
    client: hi('LogiMax Transportes'),
    cnpj: hi('12.345.137/0001-67'),
    items: [{ code: hi(code), qty: hi(1), unitPrice: hi(price), description }],
    paymentTerms: hi('30'),
  });

  it('código inexistente', () => {
    const r = markMismatches(order('XXX-1', 100), CATALOG, CLIENTS);
    expect(r.items[0].code.mismatch).toMatch(/no existe/);
  });

  it('variante gris con el código de la negra', () => {
    const r = markMismatches(order('ERGO-COR-NEG', 1890, 'ErgoPro Core gris'), CATALOG, CLIENTS);
    expect(r.items[0].code.mismatch).toMatch(/ERGO-COR-GRI/);
  });

  it('precio fuera de tabla', () => {
    const r = markMismatches(order('SIL-SOLO', 13500), CATALOG, CLIENTS);
    expect(r.items[0].unitPrice.mismatch).toMatch(/fuera de tabla/);
  });

  it('un pedido limpio no trae marcas', () => {
    const r = markMismatches(order('SIL-SOLO', 14500, 'Silence Solo'), CATALOG, CLIENTS);
    expect(JSON.stringify(r)).not.toContain('mismatch');
  });

  it('la muestra 2 queda marcada por la variante cruzada', () => {
    const r = markMismatches(SAMPLE_RESULTS[1].result, CATALOG, CLIENTS);
    expect(r.items[0].code.mismatch).toBeDefined();
  });
});

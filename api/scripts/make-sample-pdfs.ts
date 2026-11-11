// Genera las 3 propuestas de muestra (sintéticas, con clientes y productos del seed) en
// app/public/demo/. Es determinista: mismas entradas, mismos bytes. Imprime el sha256 de cada una
// para copiarlo a src/extraction/sample-results.ts (un test verifica que no se desfase).
// Uso: npx ts-node scripts/make-sample-pdfs.ts
import { createHash } from 'crypto';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { buildCnpj } from '../src/orders/cnpj';

// Mismos CNPJ que genera el seed (cliente i -> raíz 12345000 + i * 137).
const cnpj = (i: number) => {
  const d = buildCnpj(`${String(12345000 + i * 137)}0001`);
  return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
};

export interface SampleSpec {
  file: string;
  title: string;
  client: string;
  cnpj: string;
  lines: { code: string; description: string; qty: number; unitPrice: number }[];
  terms: string;
}

export const SAMPLES: SampleSpec[] = [
  {
    file: 'propuesta-1.pdf',
    title: 'Propuesta comercial 2026-0101',
    client: 'FinCloud Soluções',
    cnpj: cnpj(0),
    lines: [
      { code: 'ERGO-EXE-NEG', description: 'ErgoPro Executive negro', qty: 10, unitPrice: 3490 },
      { code: 'DESK-D160', description: 'SmartDesk Pro Dual 160', qty: 2, unitPrice: 4800 },
    ],
    terms: '30/60/90 días',
  },
  {
    file: 'propuesta-2.pdf',
    title: 'Propuesta comercial 2026-0102',
    client: 'LogiMax Transportes',
    cnpj: cnpj(1),
    // La trampa: dice «gris» pero trae el código de la variante negra.
    lines: [{ code: 'ERGO-COR-NEG', description: 'ErgoPro Core gris', qty: 20, unitPrice: 1890 }],
    terms: '30 días',
  },
  {
    file: 'propuesta-3.pdf',
    title: 'Propuesta comercial 2026-0103',
    client: 'Studio Alfa Arquitetura',
    cnpj: cnpj(2),
    lines: [
      { code: 'SIL-SOLO', description: 'Silence Solo', qty: 1, unitPrice: 13500 },
      { code: 'ERGO-SPE-GRI', description: 'ErgoPro Specialist gris', qty: 4, unitPrice: 2490 },
    ],
    terms: '30 días',
  },
];

async function build(s: SampleSpec): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  // Fechas y metadatos fijos para que los bytes no cambien entre corridas.
  const fixed = new Date('2026-01-15T12:00:00Z');
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  doc.setProducer('Taranis Flow demo');
  doc.setCreator('Taranis Flow demo');
  doc.setTitle(s.title);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595, 842]);
  const text = (t: string, x: number, y: number, size = 11, b = false) =>
    page.drawText(t, { x, y, size, font: b ? bold : font, color: rgb(0.1, 0.1, 0.15) });

  text('Taranis Mobiliário Corporativo', 50, 790, 16, true);
  text(s.title, 50, 765, 12);
  text(`Cliente: ${s.client}`, 50, 725);
  text(`CNPJ: ${s.cnpj}`, 50, 708);
  text('Código', 50, 665, 10, true);
  text('Descripción', 150, 665, 10, true);
  text('Cant.', 360, 665, 10, true);
  text('Precio unit. (USD)', 420, 665, 10, true);
  s.lines.forEach((l, i) => {
    const y = 645 - i * 20;
    text(l.code, 50, y, 10);
    text(l.description, 150, y, 10);
    text(String(l.qty), 360, y, 10);
    text(l.unitPrice.toFixed(2), 420, y, 10);
  });
  text(`Condición de pago: ${s.terms}`, 50, 560);
  text('Documento sintético de demostración. No es una oferta real.', 50, 80, 8);
  return doc.save({ useObjectStreams: false });
}

async function main() {
  const dir = join(__dirname, '..', '..', 'app', 'public', 'demo');
  mkdirSync(dir, { recursive: true });
  for (const s of SAMPLES) {
    const bytes = await build(s);
    writeFileSync(join(dir, s.file), bytes);
    console.log(s.file, createHash('sha256').update(bytes).digest('hex'), s.client, s.cnpj);
  }
}

if (require.main === module) void main();

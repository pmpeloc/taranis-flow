import { ExtractedOrder, Field } from './extraction.types';

// Resultados esperados (crudos, sin marcas de catálogo) de las 3 propuestas de muestra de
// app/public/demo/. El seed los precarga en extraction_cache para que la demo no gaste cupo ni
// dependa de la API. Los sha256 los imprime scripts/make-sample-pdfs.ts; un test verifica que
// coincidan con los PDF commiteados.
const hi = <T>(value: T): Field<T> => ({ value, confidence: 'high' });

export interface SampleResult {
  file: string;
  sha256: string;
  result: ExtractedOrder;
}

export const SAMPLE_RESULTS: SampleResult[] = [
  {
    file: 'propuesta-1.pdf',
    sha256: 'e1a0f286cbe2d23922b589cfecd070b2862dbde6564bdeace5f617f7bbb109fc',
    result: {
      looksLikeProposal: true,
      client: hi('FinCloud Soluções'),
      cnpj: hi('12.345.000/0001-02'),
      items: [
        { code: hi('ERGO-EXE-NEG'), qty: hi(10), unitPrice: hi(3490), description: 'ErgoPro Executive negro' },
        { code: hi('DESK-D160'), qty: hi(2), unitPrice: hi(4800), description: 'SmartDesk Pro Dual 160' },
      ],
      paymentTerms: hi('30/60/90'),
    },
  },
  {
    file: 'propuesta-2.pdf',
    sha256: 'b203bdcfd6a5158f235454ffd9da40b24d39c8e0f349bb2125e82b8b1ee5780e',
    result: {
      looksLikeProposal: true,
      client: hi('LogiMax Transportes'),
      cnpj: hi('12.345.137/0001-67'),
      // La trampa: descripción «gris» con el código de la variante negra.
      items: [{ code: hi('ERGO-COR-NEG'), qty: hi(20), unitPrice: hi(1890), description: 'ErgoPro Core gris' }],
      paymentTerms: hi('30'),
    },
  },
  {
    file: 'propuesta-3.pdf',
    sha256: '1e47fda27a1c4cb086a8f8df7479b9d38fd781af5f1831b39000d387dfd726a6',
    result: {
      looksLikeProposal: true,
      client: hi('Studio Alfa Arquitetura'),
      cnpj: hi('12.345.274/0001-00'),
      items: [
        { code: hi('SIL-SOLO'), qty: hi(1), unitPrice: hi(13500), description: 'Silence Solo' },
        { code: hi('ERGO-SPE-GRI'), qty: hi(4), unitPrice: hi(2490), description: 'ErgoPro Specialist gris' },
      ],
      paymentTerms: { value: '30', confidence: 'low' },
    },
  },
];

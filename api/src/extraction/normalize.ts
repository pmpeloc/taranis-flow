import { ExtractedItem, ExtractedOrder, Field } from './extraction.types';

export const EMPTY_RESULT: ExtractedOrder = {
  looksLikeProposal: false,
  client: { value: null, confidence: 'low' },
  cnpj: { value: null, confidence: 'low' },
  items: [],
  paymentTerms: { value: null, confidence: 'low' },
};

function field<T>(raw: unknown, kind: 'string' | 'number'): Field<T> {
  const r = (raw ?? {}) as Record<string, unknown>;
  let value: unknown = r.value ?? null;
  if (kind === 'number' && typeof value === 'string' && value.trim() !== '') value = Number(value);
  const valid = typeof value === kind && !(kind === 'number' && !Number.isFinite(value as number));
  return {
    value: valid ? (value as T) : null,
    // Lo que el modelo no marca como seguro, o no se pudo leer, queda en «low».
    confidence: valid && r.confidence === 'high' ? 'high' : 'low',
  };
}

// Interpreta el texto devuelto por el modelo. Devuelve null si no es un JSON con la forma esperada.
export function parseModelOutput(text: string): ExtractedOrder | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || typeof raw.looksLikeProposal !== 'boolean') return null;
  if (!raw.looksLikeProposal) return { ...EMPTY_RESULT };
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = rawItems.map((it): ExtractedItem => {
    const i = (it ?? {}) as Record<string, unknown>;
    return {
      code: field<string>(i.code, 'string'),
      qty: field<number>(i.qty, 'number'),
      unitPrice: field<number>(i.unitPrice, 'number'),
      description: typeof i.description === 'string' ? i.description : null,
    };
  });
  return {
    looksLikeProposal: true,
    client: field<string>(raw.client, 'string'),
    cnpj: field<string>(raw.cnpj, 'string'),
    items,
    paymentTerms: field<string>(raw.paymentTerms, 'string'),
  };
}

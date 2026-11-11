export interface Field<T> {
  value: T | null;
  confidence: 'high' | 'low';
  // Motivo por el que el valor contradice el catálogo (lo marca el servidor, no el modelo).
  mismatch?: string;
}

export interface ExtractedItem {
  code: Field<string>;
  qty: Field<number>;
  unitPrice: Field<number>;
  // Texto libre de la línea (p. ej. «ErgoPro Core gris»): permite detectar variantes cruzadas.
  description?: string | null;
}

export interface ExtractedOrder {
  looksLikeProposal: boolean;
  client: Field<string>;
  cnpj: Field<string>;
  items: ExtractedItem[];
  paymentTerms: Field<string>;
}

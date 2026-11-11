import { isValidCnpj } from './cnpj';
import { FreightMode, freightMode, Region } from './freight';

export type PaymentTerms = '30' | '30/60/90' | 'card';

export interface OrderInput {
  clientId: string;
  items: { productId: string; qty: number; unitPrice: number }[];
  paymentTerms: PaymentTerms;
  source: 'form' | 'pdf';
  // Campos marcados que el vendedor confirmó a mano (solo pedidos desde PDF).
  confirmedFields?: string[];
}

export interface Product {
  id: string;
  unitPrice: number;
}

export interface Client {
  id: string;
  cnpj: string;
  stateRegistration: string | null;
  region: Region;
  isCapital: boolean;
  cnpjAgeYears: number;
}

export interface ValidationResult {
  ok: boolean;
  errors: { field: string; message: string }[];
  offTableItems: string[];
  total: number;
  freight: FreightMode;
}

// Valida un pedido contra el catálogo y el cliente. No decide crédito: solo forma y reglas duras.
export function validateOrder(
  input: OrderInput,
  catalog: Product[],
  client: Client,
): ValidationResult {
  const errors: { field: string; message: string }[] = [];
  const offTableItems: string[] = [];
  let total = 0;

  if (!isValidCnpj(client.cnpj)) {
    errors.push({ field: 'clientId', message: 'El CNPJ del cliente no es válido' });
  }
  if (!client.stateRegistration?.trim()) {
    errors.push({ field: 'clientId', message: 'El cliente no tiene inscripción estatal (IE)' });
  }
  if (input.paymentTerms === '30/60/90' && client.cnpjAgeYears < 2) {
    errors.push({
      field: 'paymentTerms',
      message: 'La condición 30/60/90 requiere un CNPJ con al menos 2 años de antigüedad',
    });
  }
  if (input.items.length === 0) {
    errors.push({ field: 'items', message: 'El pedido necesita al menos un producto' });
  }

  input.items.forEach((item, i) => {
    const product = catalog.find((p) => p.id === item.productId);
    if (!product) {
      errors.push({ field: `items.${i}.productId`, message: 'El producto no existe en el catálogo' });
      return;
    }
    if (!Number.isInteger(item.qty) || item.qty < 1) {
      errors.push({ field: `items.${i}.qty`, message: 'La cantidad debe ser al menos 1' });
    }
    if (!(item.unitPrice > 0)) {
      errors.push({ field: `items.${i}.unitPrice`, message: 'El precio debe ser mayor a 0' });
    }
    if (item.unitPrice !== product.unitPrice) offTableItems.push(item.productId);
    total += Math.max(item.qty, 0) * item.unitPrice;
  });

  return {
    ok: errors.length === 0,
    errors,
    offTableItems,
    total,
    freight: freightMode(total, client),
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Valida la forma del cuerpo (tipos y formato) antes de tocar la base. Acepta cualquier cosa.
export function validateShape(input: unknown): { field: string; message: string }[] {
  const errors: { field: string; message: string }[] = [];
  const body = (input ?? {}) as Record<string, unknown>;
  if (typeof body.clientId !== 'string' || !UUID_RE.test(body.clientId)) {
    errors.push({ field: 'clientId', message: 'El cliente es obligatorio y debe ser un identificador válido' });
  }
  if (!['30', '30/60/90', 'card'].includes(body.paymentTerms as string)) {
    errors.push({ field: 'paymentTerms', message: 'La condición de pago no es válida' });
  }
  if (body.source !== undefined && body.source !== 'form' && body.source !== 'pdf') {
    errors.push({ field: 'source', message: 'El origen del pedido no es válido' });
  }
  if (!Array.isArray(body.items) || body.items.length === 0) {
    errors.push({ field: 'items', message: 'El pedido necesita al menos un producto' });
    return errors;
  }
  body.items.forEach((raw, i) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    if (typeof item.productId !== 'string' || !UUID_RE.test(item.productId)) {
      errors.push({ field: `items.${i}.productId`, message: 'El producto no es válido' });
    }
    if (typeof item.qty !== 'number' || !Number.isInteger(item.qty) || item.qty < 1) {
      errors.push({ field: `items.${i}.qty`, message: 'La cantidad debe ser un entero de al menos 1' });
    }
    if (typeof item.unitPrice !== 'number' || !Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      errors.push({ field: `items.${i}.unitPrice`, message: 'El precio debe ser un número válido' });
    }
  });
  return errors;
}

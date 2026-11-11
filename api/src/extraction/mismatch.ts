import { ExtractedItem, ExtractedOrder, Field } from './extraction.types';

export interface CatalogRow {
  code: string;
  name: string;
  variant: string | null;
  unit_price: number;
}
export interface ClientRow {
  name: string;
  cnpj: string;
}

const COLORS = ['negro', 'gris'];
const norm = (s: string) => s.trim().toLowerCase();
const digits = (s: string) => s.replace(/\D/g, '');

function withMismatch<T>(f: Field<T>, reason: string): Field<T> {
  return f.mismatch ? f : { ...f, mismatch: reason };
}

// Compara lo extraído contra el catálogo y los clientes. Solo agrega `mismatch`; no cambia valores:
// la IA extrae y una persona confirma.
export function markMismatches(
  extracted: ExtractedOrder,
  catalog: CatalogRow[],
  clients: ClientRow[],
): ExtractedOrder {
  const byCode = new Map(catalog.map((p) => [p.code.toUpperCase(), p]));

  let client = extracted.client;
  let cnpj = extracted.cnpj;
  const cnpjDigits = cnpj.value ? digits(cnpj.value) : '';
  const known =
    clients.find((c) => cnpjDigits && digits(c.cnpj) === cnpjDigits) ??
    clients.find((c) => client.value && norm(c.name) === norm(client.value as string));
  if (!known) {
    cnpj = withMismatch(cnpj, 'No hay un cliente con ese CNPJ en el padrón');
    client = withMismatch(client, 'No hay un cliente con ese nombre en el padrón');
  } else if (cnpjDigits && client.value && norm(known.name) !== norm(client.value)) {
    client = withMismatch(client, `El CNPJ corresponde a ${known.name}, no a ${client.value}`);
  }

  const items = extracted.items.map((it): ExtractedItem => {
    let { code, qty, unitPrice } = it;
    const product = code.value ? byCode.get(code.value.toUpperCase()) : undefined;
    if (!code.value) {
      code = withMismatch(code, 'No se pudo leer el código');
    } else if (!product) {
      code = withMismatch(code, `El código ${code.value} no existe en el catálogo`);
    } else {
      const desc = it.description ? norm(it.description) : '';
      const other = desc
        ? catalog.find((p) => norm(p.name) === desc && p.code !== product.code)
        : undefined;
      if (other) {
        code = withMismatch(
          code,
          `La descripción «${it.description}» corresponde al código ${other.code}, no a ${product.code}`,
        );
      } else {
        const said = COLORS.find((c) => desc.split(/\s+/).includes(c));
        if (said && product.variant && norm(product.variant) !== said) {
          code = withMismatch(
            code,
            `El código ${product.code} es la variante ${product.variant}, pero la descripción dice ${said}`,
          );
        }
      }
    }
    if (qty.value === null || !Number.isInteger(qty.value) || qty.value < 1) {
      qty = withMismatch(qty, 'La cantidad no es un entero de al menos 1');
    }
    if (unitPrice.value === null || !(unitPrice.value > 0)) {
      unitPrice = withMismatch(unitPrice, 'No se pudo leer el precio');
    } else if (product && unitPrice.value !== Number(product.unit_price)) {
      unitPrice = withMismatch(
        unitPrice,
        `Precio fuera de tabla (tabla: USD ${Number(product.unit_price)})`,
      );
    }
    return { ...it, code, qty, unitPrice };
  });

  let paymentTerms = extracted.paymentTerms;
  if (!paymentTerms.value || !['30', '30/60/90', 'card'].includes(paymentTerms.value)) {
    paymentTerms = withMismatch(paymentTerms, 'La condición de pago no es 30, 30/60/90 ni tarjeta');
  }

  return { ...extracted, client, cnpj, items, paymentTerms };
}

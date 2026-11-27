// Utilidades compartidas de las pantallas de pedidos.

export const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const STATUS_LABEL: Record<string, string> = {
  pending_price_approval: "Precio por aprobar",
  analyst_review: "En revisión del analista",
  manager_review: "En revisión del gerente",
  approved: "Aprobado",
  rejected: "Rechazado",
  invoiced: "Facturado",
  dispatched: "Despachado",
};

export const STAGE_LABEL: Record<string, string> = {
  capture: "Captura",
  credit: "Crédito",
  human_approval: "Aprobación humana",
  billing: "Facturación",
  dispatch: "Despacho",
};

export const FREIGHT_LABEL: Record<string, string> = {
  CIF: "CIF (flete a cargo de Taranis)",
  shared: "Compartido",
  FOB: "FOB",
};

export type CatalogClient = {
  id: string;
  name: string;
  cnpj: string;
  region: string;
  city: string;
  is_capital: boolean;
};

export type CatalogProduct = { id: string; code: string; name: string; unit_price: number };

export function formatDateTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("es-AR") : "—";
}

// Tono de la píldora de estado: verde lo cerrado bien, rojo lo rechazado, ámbar lo que espera a una persona.
export const STATUS_TONE: Record<string, "positive" | "negative" | "warning" | "accent" | "neutral"> = {
  pending_price_approval: "warning",
  analyst_review: "warning",
  manager_review: "warning",
  approved: "accent",
  rejected: "negative",
  invoiced: "accent",
  dispatched: "positive",
};

// Fecha corta para tablas (27/11 14:05).
export function formatShort(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })} ${d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}`;
}

// Acciones de la auditoría en palabras (el código queda visible debajo).
export const AUDIT_ACTION_LABEL: Record<string, string> = {
  demo_reset: "Demo restablecida",
  order_submitted: "Pedido cargado",
  fields_confirmed: "Datos del PDF confirmados por una persona",
  credit_decided: "Crédito evaluado por el motor",
  price_approved: "Precio fuera de tabla aprobado",
  approval_decided: "Decisión humana sobre el pedido",
  invoice_created: "Factura y boletos emitidos",
  dispatched: "Pedido despachado",
  reconciled: "Pago conciliado",
  rules_published: "Matriz de crédito publicada",
  flag_changed: "Módulo encendido o apagado",
  flag_reverted: "Módulo vuelto a su estado por defecto",
  reminder: "Recordatorio de cobro enviado",
};

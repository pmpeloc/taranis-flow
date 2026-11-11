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

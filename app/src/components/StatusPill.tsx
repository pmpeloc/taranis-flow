import { STATUS_LABEL, STATUS_TONE } from "@/lib/orders";

// Estado del pedido como píldora con el tono que corresponde.
export function StatusPill({ status }: { status: string }) {
  const tone = STATUS_TONE[status] ?? "neutral";
  const cls = tone === "neutral" ? "pill" : `pill pill-${tone}`;
  return <span className={cls}>{STATUS_LABEL[status] ?? status}</span>;
}

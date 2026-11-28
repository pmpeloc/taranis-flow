"use client";

import { useEffect, useState } from "react";
import { CIRCUIT, CircuitStrip, Stage } from "@/components/CircuitStrip";
import { Shell } from "@/components/Shell";
import { StatusPill } from "@/components/StatusPill";
import { apiFetch } from "@/lib/api";
import { AUDIT_ACTION_LABEL, FREIGHT_LABEL, STAGE_LABEL, formatDateTime, formatShort, usd } from "@/lib/orders";

type Detail = {
  order: {
    number: string;
    status: string;
    total: number;
    freight_mode: string;
    payment_terms: string | null;
    client: { name: string; cnpj: string; region: string; city: string };
    items: { qty: number; unit_price: number; off_table: boolean; product: { code: string; name: string } }[];
  };
  timeline: { stage: string; entered_at: string; left_at: string | null }[];
  audit: { id: number; at: string; actor: string | null; action: string }[];
  invoice: {
    number: string;
    amount: number;
    boletos: { number: string; due_date: string; amount: number; status: string }[];
  } | null;
};

const BOLETO_STATUS: Record<string, { label: string; cls: string }> = {
  open: { label: "Abierto", cls: "pill" },
  partial: { label: "Pago parcial", cls: "pill pill-warning" },
  paid: { label: "Pagado", cls: "pill pill-positive" },
};

// Etapa del circuito en la que está el pedido: la que sigue abierta en la línea de tiempo
// o, si no hay ninguna abierta, la que corresponde a su estado.
function currentStage(d: Detail): Stage | undefined {
  const open = d.timeline.find((t) => !t.left_at)?.stage;
  if (open && CIRCUIT.some((c) => c.stage === open)) return open as Stage;
  const byStatus: Record<string, Stage> = {
    pending_price_approval: "human_approval",
    analyst_review: "human_approval",
    manager_review: "human_approval",
    approved: "billing",
    invoiced: "dispatch",
    dispatched: "collection",
  };
  return byStatus[d.order.status] ?? (d.timeline.at(-1)?.stage as Stage | undefined);
}

// Duración legible entre dos fechas (minutos, horas o días).
function duration(from: string, to: string): string {
  const ms = Math.max(0, new Date(to).getTime() - new Date(from).getTime());
  const h = ms / 3600000;
  if (h < 1) return `${Math.max(1, Math.round(ms / 60000))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} días`;
}

export function OrderDetail({ id }: { id: string }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    apiFetch<Detail>(`/orders/${id}`).then(setD).catch(() => setError(true));
  }, [id]);

  const stage = d ? currentStage(d) : undefined;

  const order = CIRCUIT.map((c) => c.stage as string);
  // En el orden del circuito: captura y crédito arrancan casi en el mismo instante y la base puede invertirlas.
  const timeline = d
    ? [...d.timeline].sort(
        (a, b) => order.indexOf(a.stage) - order.indexOf(b.stage) || a.entered_at.localeCompare(b.entered_at),
      )
    : [];

  return (
    <Shell title={d ? `Pedido ${d.order.number}` : "Pedido"}>
      {error && <p className="note note-error">No se encontró el pedido.</p>}
      {d && (
        <div className="space-y-6">
          {/* Cabecera: cliente, estado y total. */}
          <section className="panel" aria-label="Resumen del pedido">
            <div className="grid gap-5 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status={d.order.status} />
                  <span className="font-mono text-sm text-muted">{d.order.number}</span>
                </div>
                <p className="mt-2 break-words text-lg font-semibold">{d.order.client.name}</p>
                <p className="mt-0.5 text-sm text-muted">
                  CNPJ <span className="font-mono">{d.order.client.cnpj}</span> · {d.order.client.city},{" "}
                  {d.order.client.region}
                </p>
                <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
                  <div>
                    <dt className="text-muted">Pago</dt>
                    <dd className="font-medium">{d.order.payment_terms ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Flete</dt>
                    <dd className="font-medium">{FREIGHT_LABEL[d.order.freight_mode] ?? d.order.freight_mode}</dd>
                  </div>
                </dl>
              </div>
              <div className="sm:text-right">
                <p className="text-sm text-muted">Total</p>
                <p className="num text-2xl font-semibold sm:text-3xl">{usd.format(Number(d.order.total))}</p>
              </div>
            </div>
          </section>

          {/* Dónde está el pedido dentro del circuito. */}
          <CircuitStrip current={stage} />

          <section className="panel" aria-labelledby="items-title">
            <div className="panel-head">
              <h2 id="items-title" className="panel-title">
                Productos
              </h2>
              <span className="num text-sm text-muted">
                {d.order.items.length} {d.order.items.length === 1 ? "línea" : "líneas"}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table min-w-[560px]">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th className="num">Cantidad</th>
                    <th className="num">Precio unitario</th>
                    <th className="num">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {d.order.items.map((it, i) => (
                    <tr key={i}>
                      <td>
                        <span className="mr-2 font-mono text-sm text-muted">{it.product.code}</span>
                        {it.product.name}
                        {it.off_table && <span className="pill pill-warning ml-2">Fuera de tabla</span>}
                      </td>
                      <td className="num">{it.qty}</td>
                      <td className="num">{usd.format(Number(it.unit_price))}</td>
                      <td className="num font-medium">{usd.format(it.qty * Number(it.unit_price))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3} className="num border-t border-line font-medium">
                      Total
                    </td>
                    <td className="num border-t border-line font-semibold">{usd.format(Number(d.order.total))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>


          <div className={`grid gap-6 lg:items-start ${d.invoice ? "lg:grid-cols-2" : ""}`}>
            <section className="panel" aria-labelledby="timeline-title">
              <div className="panel-head">
                <h2 id="timeline-title" className="panel-title">
                  Línea de tiempo
                </h2>
              </div>
              <ol className="px-5 pb-5">
                {timeline.map((t, i) => {
                  const active = !t.left_at;
                  return (
                    <li key={i} className="flex gap-3 pb-4 last:pb-0">
                      {/* Punto y trazo que unen las etapas. */}
                      <span aria-hidden className="flex flex-col items-center pt-1.5">
                        <span className={`h-2.5 w-2.5 rounded-full ${active ? "bg-accent" : "bg-ink"}`} />
                        {i < timeline.length - 1 && <span className="mt-1 w-px flex-1 bg-line" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <p className="font-medium">{STAGE_LABEL[t.stage] ?? t.stage}</p>
                          <p className={`num text-sm ${active ? "font-medium text-accent" : "text-muted"}`}>
                            {t.left_at ? duration(t.entered_at, t.left_at) : "en curso"}
                          </p>
                        </div>
                        <p className="num text-sm text-muted">
                          {formatDateTime(t.entered_at)}
                          {t.left_at && ` → ${formatDateTime(t.left_at)}`}
                        </p>
                      </div>
                    </li>
                  );
                })}
                {d.timeline.length === 0 && <li className="text-sm text-muted">Sin etapas registradas.</li>}
              </ol>
            </section>

            {d.invoice && (
              <section className="panel" aria-labelledby="invoice-title">
                <div className="panel-head">
                  <h2 id="invoice-title" className="panel-title">
                    Factura simulada
                  </h2>
                  <p className="text-sm">
                    <span className="font-mono">{d.invoice.number}</span>
                    <span className="num ml-3 font-semibold">{usd.format(Number(d.invoice.amount))}</span>
                  </p>
                </div>
                {d.invoice.boletos?.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="data-table min-w-[440px]">
                      <thead>
                        <tr>
                          <th>Boleto</th>
                          <th>Vence</th>
                          <th>Estado</th>
                          <th className="num">Monto</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...d.invoice.boletos]
                          .sort((a, b) => a.number.localeCompare(b.number))
                          .map((b) => {
                            const st = BOLETO_STATUS[b.status] ?? { label: b.status, cls: "pill" };
                            return (
                              <tr key={b.number}>
                                <td className="font-mono text-sm">{b.number}</td>
                                <td className="num">{b.due_date}</td>
                                <td>
                                  <span className={st.cls}>{st.label}</span>
                                </td>
                                <td className="num font-medium">{usd.format(Number(b.amount))}</td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mx-5 mb-5 rounded-lg bg-raised px-4 py-6 text-center text-sm text-muted">Sin boletos.</p>
                )}
              </section>
            )}
          </div>

          <section className="panel" aria-labelledby="audit-title">
            <div className="panel-head">
              <h2 id="audit-title" className="panel-title">
                Auditoría
              </h2>
              <span className="num text-sm text-muted">
                {d.audit.length} {d.audit.length === 1 ? "evento" : "eventos"}
              </span>
            </div>
            {d.audit.length === 0 ? (
              <p className="mx-5 mb-5 rounded-lg bg-raised px-4 py-6 text-center text-sm text-muted">Sin eventos.</p>
            ) : (
              <ul className="divide-y divide-rule border-t border-line">
                {d.audit.map((a) => (
                  <li
                    key={a.id}
                    className="grid gap-x-6 gap-y-0.5 px-5 py-3 text-sm sm:grid-cols-[120px_minmax(0,1fr)_minmax(0,1.2fr)]"
                  >
                    <span className="num text-muted">{formatShort(a.at)}</span>
                    <span className="break-words">{a.actor ?? "sistema"}</span>
                    <span>{AUDIT_ACTION_LABEL[a.action] ?? a.action}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Shell>
  );
}

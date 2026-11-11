"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { apiFetch } from "@/lib/api";
import { FREIGHT_LABEL, STAGE_LABEL, STATUS_LABEL, formatDateTime, usd } from "@/lib/orders";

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

export function OrderDetail({ id }: { id: string }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    apiFetch<Detail>(`/orders/${id}`).then(setD).catch(() => setError(true));
  }, [id]);

  return (
    <Shell title={d ? `Pedido ${d.order.number}` : "Pedido"}>
      {error && <p className="text-red-700">No se encontró el pedido.</p>}
      {d && (
        <div className="space-y-6">
          <section className="rounded border border-slate-200 bg-white p-4">
            <p className="font-medium">{d.order.client.name}</p>
            <p className="text-sm text-slate-600">
              CNPJ {d.order.client.cnpj} · {d.order.client.city}, {d.order.client.region}
            </p>
            <p className="mt-2 text-sm">
              Estado: <strong>{STATUS_LABEL[d.order.status] ?? d.order.status}</strong> · Pago:{" "}
              {d.order.payment_terms} · Flete: {FREIGHT_LABEL[d.order.freight_mode] ?? d.order.freight_mode}
            </p>
          </section>

          <section>
            <h2 className="mb-2 font-semibold">Productos</h2>
            <ul className="space-y-1">
              {d.order.items.map((it, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2 rounded bg-white p-2 text-sm">
                  <span>
                    {it.qty} × {it.product.name}
                    {it.off_table && <span className="ml-2 text-amber-700">(fuera de tabla)</span>}
                  </span>
                  <span className="tabular-nums">{usd.format(it.qty * Number(it.unit_price))}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-right font-semibold tabular-nums">Total {usd.format(Number(d.order.total))}</p>
          </section>

          {d.invoice && (
            <section>
              <h2 className="mb-2 font-semibold">Factura simulada</h2>
              <p className="text-sm">
                {d.invoice.number} · <span className="tabular-nums">{usd.format(Number(d.invoice.amount))}</span>
              </p>
              {d.invoice.boletos?.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {[...d.invoice.boletos]
                    .sort((a, b) => a.number.localeCompare(b.number))
                    .map((b) => (
                      <li key={b.number} className="flex flex-wrap justify-between gap-2 rounded bg-white p-2 text-sm">
                        <span>
                          {b.number} · vence {b.due_date}
                        </span>
                        <span className="tabular-nums">{usd.format(Number(b.amount))}</span>
                      </li>
                    ))}
                </ul>
              )}
            </section>
          )}

          <section>
            <h2 className="mb-2 font-semibold">Línea de tiempo</h2>
            <ol className="space-y-1 border-l-2 border-[#1e3a5f] pl-4">
              {d.timeline.map((t, i) => (
                <li key={i} className="text-sm">
                  <strong>{STAGE_LABEL[t.stage] ?? t.stage}</strong>
                  <span className="block text-slate-600">
                    {formatDateTime(t.entered_at)}
                    {t.left_at ? ` → ${formatDateTime(t.left_at)}` : " (en curso)"}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section>
            <h2 className="mb-2 font-semibold">Auditoría</h2>
            <ul className="space-y-1 text-sm">
              {d.audit.map((a) => (
                <li key={a.id} className="rounded bg-white p-2">
                  {formatDateTime(a.at)} · {a.actor ?? "sistema"} · {a.action}
                </li>
              ))}
              {d.audit.length === 0 && <li className="text-slate-500">Sin eventos.</li>}
            </ul>
          </section>
        </div>
      )}
    </Shell>
  );
}

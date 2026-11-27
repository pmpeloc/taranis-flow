"use client";

import { useCallback, useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { ApiError, apiFetch } from "@/lib/api";
import { usd } from "@/lib/orders";

type Candidate = { id: string; number: string; amount: number; status: string; clientName: string };
type ReviewItem = {
  txId: string;
  date: string;
  amount: number;
  reference: string;
  reason: "partial" | "amount_diff" | "duplicate" | "no_reference";
  candidate: Candidate | null;
};
type Matched = { kind: string; date: string; amount: number; boletoNumber: string; boletoStatus: string };
type OutboxItem = { id: string; kind: string; to: string; body: string; createdAt: string };
type Data = { matchedCount: number; matched: Matched[]; review: ReviewItem[]; outbox: OutboxItem[] };
type Me = { role: string };

const REASON_LABEL: Record<ReviewItem["reason"], string> = {
  partial: "Pago parcial",
  amount_diff: "Diferencia de monto",
  duplicate: "Pago duplicado",
  no_reference: "Sin referencia de boleto",
};

const CSV_FORMAT = "fecha,monto,referencia,cnpj_pagador";

// Mensaje legible a partir del error de la API (lista de errores del CSV o `message`).
function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const b = e.body as { message?: string | string[]; errors?: string[] } | null;
    if (b?.errors?.length) return b.errors.join(" ");
    if (b?.message) return Array.isArray(b.message) ? b.message.join(" ") : b.message;
    return `Error ${e.status}`;
  }
  return "No se pudo completar la acción.";
}

function ReviewRow({ item, canAct, onDone }: { item: ReviewItem; canAct: boolean; onDone: (notice?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function resolve() {
    if (busy || !item.candidate) return;
    setBusy(true);
    setError("");
    try {
      await apiFetch(`/reconciliation/${item.txId}/resolve`, {
        method: "POST",
        body: JSON.stringify({ boletoId: item.candidate.id }),
      });
      onDone();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
      // 409: ya estaba conciliada o el boleto cambió; se recarga y se avisa arriba.
      if (e instanceof ApiError && e.status === 409) onDone(`${item.reference}: ${errorText(e)}`);
    }
  }

  return (
    <>
      <tr className={error ? "[&>td]:border-b-0" : ""}>
        <td className="num whitespace-nowrap text-muted">{item.date}</td>
        <td className="font-mono text-sm">{item.reference || <span className="font-sans text-muted">(sin referencia)</span>}</td>
        <td className="num font-medium">{usd.format(item.amount)}</td>
        <td>
          <span className={`pill ${item.reason === "no_reference" ? "pill-negative" : "pill-warning"}`}>
            {REASON_LABEL[item.reason]}
          </span>
        </td>
        <td className="min-w-[220px]">
          {item.candidate ? (
            <>
              <span className="font-mono text-sm font-medium">{item.candidate.number}</span>
              <span className="num ml-2">{usd.format(item.candidate.amount)}</span>
              <span className="block text-sm text-muted">
                {item.candidate.clientName}
                {item.candidate.status !== "open" && ` (${item.candidate.status === "paid" ? "ya pagado" : "ya con pago parcial"})`}
              </span>
            </>
          ) : (
            <span className="text-sm text-muted">Sin candidato: lo resuelve una persona fuera de esta pantalla.</span>
          )}
        </td>
        {canAct && (
          <td className="text-right">
            <button
              type="button"
              onClick={resolve}
              disabled={busy || !item.candidate || item.candidate.status !== "open"}
              className="btn btn-secondary"
            >
              {busy ? "Resolviendo…" : "Resolver"}
            </button>
          </td>
        )}
      </tr>
      {error && (
        <tr>
          <td colSpan={canAct ? 6 : 5} className="pt-0">
            <p role="alert" className="note note-error">
              {error}
            </p>
          </td>
        </tr>
      )}
    </>
  );
}

export default function ConciliacionPage() {
  const [data, setData] = useState<Data | null>(null);
  const [role, setRole] = useState("");
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<"" | "import" | "reminders">("");

  const load = useCallback(() => {
    apiFetch<Data>("/reconciliation")
      .then((r) => {
        setData(r);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);

  useEffect(() => {
    load();
    apiFetch<Me>("/me")
      .then((m) => setRole(m.role))
      .catch(() => undefined);
  }, [load]);

  const canAct = role === "analyst";

  async function importDemo() {
    if (busy) return;
    setBusy("import");
    setNotice("");
    try {
      const csv = await (await fetch("/demo/extracto-demo.csv")).text();
      const r = await apiFetch<{ imported: number; skipped: number; exact: number; review: number }>("/reconciliation/import", {
        method: "POST",
        body: JSON.stringify({ csv }),
      });
      setNotice(`Extracto procesado: ${r.imported} movimientos nuevos, ${r.skipped} ya existían, ${r.exact} conciliados, ${r.review} en revisión.`);
      load();
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBusy("");
    }
  }

  async function sendReminders() {
    if (busy) return;
    setBusy("reminders");
    setNotice("");
    try {
      const r = await apiFetch<{ created: number; remaining: number }>("/reconciliation/reminders", { method: "POST" });
      setNotice(`Se generaron ${r.created} recordatorios simulados; quedan ${r.remaining}.`);
      load();
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBusy("");
    }
  }


  // Resumen de la cola: cuántos se cruzaron solos, cuántos son pagos parciales y cuántos no se pueden identificar.
  const partial = data?.review.filter((r) => r.reason === "partial").length ?? 0;
  const unidentified = data?.review.filter((r) => r.reason === "no_reference").length ?? 0;
  const otherDiff = (data?.review.length ?? 0) - partial - unidentified;
  const summary = [
    { label: "Conciliados", value: data?.matchedCount ?? 0, tone: "text-positive" },
    { label: "Pagos parciales", value: partial, tone: "text-warning" },
    { label: "Sin identificar", value: unidentified, tone: "text-negative" },
    { label: "Otras diferencias", value: otherDiff, tone: "text-warning" },
  ];

  return (
    <Shell
      title="Conciliación"
      subtitle="Cruza el extracto bancario con los boletos por referencia, CNPJ y monto. Lo que no coincide queda en revisión para una persona."
      stage="collection"
      actions={
        canAct && (
          <>
            <button type="button" onClick={sendReminders} disabled={busy !== ""} className="btn btn-secondary">
              {busy === "reminders" ? "Enviando…" : "Enviar recordatorios"}
            </button>
            <button type="button" onClick={importDemo} disabled={busy !== ""} className="btn btn-primary">
              {busy === "import" ? "Importando…" : "Importar extracto de demo"}
            </button>
          </>
        )
      }
    >
      {notice && (
        <p role="status" className="note mb-6 break-words">
          {notice}
        </p>
      )}
      {error && <p className="note note-error mb-6">No se pudo cargar la conciliación.</p>}
      {data && (
        <div className="space-y-6">
          {/* Tarjetas de conteo. */}
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {summary.map((c) => (
              <li key={c.label} className="rounded-lg bg-raised px-4 py-3">
                <p className="text-sm text-muted">{c.label}</p>
                <p className={`num text-2xl font-semibold ${c.value === 0 ? "text-muted" : c.tone}`}>{c.value}</p>
              </li>
            ))}
          </ul>

          <section className="panel" aria-labelledby="review-title">
            <div className="panel-head">
              <h2 id="review-title" className="panel-title">
                Cola de revisión ({data.review.length})
              </h2>
              {!canAct && <span className="text-sm text-muted">La resuelve el analista</span>}
            </div>
            {data.review.length === 0 ? (
              <p className="mx-5 mb-5 rounded-lg bg-raised px-4 py-6 text-center text-sm text-muted">
                No hay movimientos por revisar.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table min-w-[760px]">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Referencia</th>
                      <th className="num">Monto</th>
                      <th>Estado</th>
                      <th>Boleto candidato</th>
                      {canAct && <th className="text-right">Acción</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {data.review.map((it) => (
                      <ReviewRow
                        key={it.txId}
                        item={it}
                        canAct={canAct}
                        onDone={(msg) => {
                          setNotice(msg ?? "");
                          load();
                        }}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
            <section className="panel" aria-labelledby="matched-title">
              <div className="panel-head">
                <h2 id="matched-title" className="panel-title">
                  Conciliados ({data.matchedCount})
                </h2>
                {data.matchedCount > data.matched.length && (
                  <span className="text-sm text-muted">Se muestran los {data.matched.length} más recientes.</span>
                )}
              </div>
              {data.matched.length === 0 ? (
                <p className="mx-5 mb-5 rounded-lg bg-raised px-4 py-6 text-center text-sm text-muted">
                  Todavía no hay pagos conciliados.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="data-table min-w-[420px]">
                    <thead>
                      <tr>
                        <th>Boleto</th>
                        <th>Fecha</th>
                        <th>Forma</th>
                        <th className="num">Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.matched.map((m, i) => (
                        <tr key={i}>
                          <td className="font-mono text-sm">{m.boletoNumber}</td>
                          <td className="num whitespace-nowrap text-muted">{m.date}</td>
                          <td>
                            <span className={`pill ${m.kind === "exact" ? "pill-positive" : "pill-accent"}`}>
                              {m.kind === "exact" ? "automático" : "manual"}
                            </span>
                          </td>
                          <td className="num font-medium">{usd.format(m.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="panel" aria-labelledby="outbox-title">
              <div className="panel-head">
                <h2 id="outbox-title" className="panel-title">
                  Bandeja de salida (simulada)
                </h2>
              </div>
              <p className="px-5 pb-3 text-sm text-muted">Nada se envía de verdad: son los mensajes que saldrían.</p>
              {data.outbox.length === 0 ? (
                <p className="mx-5 mb-5 rounded-lg bg-raised px-4 py-6 text-center text-sm text-muted">
                  La bandeja está vacía.
                </p>
              ) : (
                <ul className="divide-y divide-rule border-t border-line">
                  {data.outbox.map((o) => (
                    <li key={o.id} className="break-words px-5 py-3 text-sm">
                      <p className="font-medium">{o.to}</p>
                      <p className="mt-0.5 text-muted">{o.body}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Formato del extracto, para quien quiera armar el suyo. */}
      <section className="mt-6 rounded-lg bg-raised px-5 py-4 text-sm text-muted" aria-label="Formato del extracto">
        <p>
          El extracto bancario es de demostración (datos sintéticos). Formato del CSV, una fila por movimiento:{" "}
          <code className="break-all rounded bg-surface px-1.5 py-0.5 font-mono text-ink">{CSV_FORMAT}</code> (fecha
          AAAA-MM-DD, monto en USD).
        </p>
      </section>
    </Shell>
  );
}

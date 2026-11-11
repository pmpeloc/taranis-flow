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
    <li className="rounded border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 break-words font-medium">
          {item.reference || "(sin referencia)"} <span className="ml-1 text-slate-600">{usd.format(item.amount)}</span>
        </p>
        <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">{REASON_LABEL[item.reason]}</span>
      </div>
      <p className="text-sm text-slate-500">Pago del {item.date}</p>
      <p className="mt-2 break-words text-sm">
        {item.candidate ? (
          <>
            Candidato: <strong>{item.candidate.number}</strong> de {item.candidate.clientName} por {usd.format(item.candidate.amount)}
            {item.candidate.status !== "open" && ` (${item.candidate.status === "paid" ? "ya pagado" : "ya con pago parcial"})`}
          </>
        ) : (
          "Sin candidato: lo resuelve una persona fuera de esta pantalla."
        )}
      </p>
      {canAct && (
        <button
          type="button"
          onClick={resolve}
          disabled={busy || !item.candidate || item.candidate.status !== "open"}
          className="mt-3 rounded bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? "Resolviendo…" : "Resolver"}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </li>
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

  return (
    <Shell title="Conciliación">
      <p className="mb-3 text-sm text-slate-600">
        El extracto bancario es de demostración (datos sintéticos). Formato del CSV, una fila por movimiento:{" "}
        <code className="break-all rounded bg-slate-100 px-1">{CSV_FORMAT}</code> (fecha AAAA-MM-DD, monto en USD). Se cruza por
        referencia del boleto, CNPJ y monto; lo que no coincide queda en revisión para una persona.
      </p>
      {canAct && (
        <div className="mb-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={importDemo}
            disabled={busy !== ""}
            className="rounded bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {busy === "import" ? "Importando…" : "Importar extracto de demo"}
          </button>
          <button
            type="button"
            onClick={sendReminders}
            disabled={busy !== ""}
            className="rounded border border-[#1e3a5f] px-4 py-2 text-sm font-medium text-[#1e3a5f] disabled:opacity-50"
          >
            {busy === "reminders" ? "Enviando…" : "Enviar recordatorios"}
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className="mb-3 break-words text-sm text-slate-800">
          {notice}
        </p>
      )}
      {error && <p className="text-red-700">No se pudo cargar la conciliación.</p>}
      {data && (
        <div className="space-y-8">
          <section>
            <h2 className="mb-2 text-lg font-semibold">Cola de revisión ({data.review.length})</h2>
            {data.review.length === 0 && <p className="text-slate-500">No hay movimientos por revisar.</p>}
            <ul className="space-y-3">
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
            </ul>
          </section>

          <section>
            <h2 className="mb-2 text-lg font-semibold">Conciliados ({data.matchedCount})</h2>
            {data.matched.length === 0 && <p className="text-slate-500">Todavía no hay pagos conciliados.</p>}
            <ul className="space-y-2">
              {data.matched.map((m, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-x-4 rounded border border-slate-200 bg-white px-3 py-2 text-sm">
                  <span className="min-w-0 break-words">
                    {m.boletoNumber} · {m.date}
                  </span>
                  <span>
                    {usd.format(m.amount)} · {m.kind === "exact" ? "automático" : "manual"}
                  </span>
                </li>
              ))}
            </ul>
            {data.matchedCount > data.matched.length && (
              <p className="mt-1 text-xs text-slate-500">Se muestran los {data.matched.length} más recientes.</p>
            )}
          </section>

          <section>
            <h2 className="mb-2 text-lg font-semibold">Bandeja de salida (simulada)</h2>
            <p className="mb-2 text-sm text-slate-500">Nada se envía de verdad: son los mensajes que saldrían.</p>
            {data.outbox.length === 0 && <p className="text-slate-500">La bandeja está vacía.</p>}
            <ul className="space-y-2">
              {data.outbox.map((o) => (
                <li key={o.id} className="break-words rounded border border-slate-200 bg-white px-3 py-2 text-sm">
                  <strong>{o.to}</strong> · {o.body}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </Shell>
  );
}

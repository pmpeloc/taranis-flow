"use client";

import { useCallback, useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { ApiError, apiFetch } from "@/lib/api";
import { usd } from "@/lib/orders";

type InboxItem = {
  id: string;
  number: string;
  status: string;
  total: number;
  clientName: string;
  explanation: string | null;
  waitingHours: number;
  overSla: boolean;
};

// Mensaje legible a partir del error de la API (el cuerpo trae `message`).
function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const m = (e.body as { message?: string | string[] } | null)?.message;
    if (m) return Array.isArray(m) ? m.join(" ") : m;
    return `Error ${e.status}`;
  }
  return "No se pudo completar la acción.";
}

function Card({ item, onDone }: { item: InboxItem; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [justification, setJustification] = useState("");
  const [error, setError] = useState("");
  const isPrice = item.status === "pending_price_approval";

  async function run(path: string, body?: object) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await apiFetch(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });
      onDone();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  const tooShort = justification.trim().length < 10;

  return (
    <li className="grid gap-4 px-5 py-5 md:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono text-sm font-medium">{item.number}</span>
          <span className={isPrice ? "pill pill-warning" : "pill"}>
            {isPrice ? "Precio fuera de tabla" : item.status === "manager_review" ? "Va a gerente" : "Va a analista"}
          </span>
        </div>
        <p className="mt-1 break-words text-base font-semibold">{item.clientName}</p>
        <p className="mt-2 max-w-[70ch] break-words text-sm text-ink">
          <span className="text-muted">Por qué llegó acá: </span>
          {isPrice
            ? "Precio fuera de tabla: requiere aprobación de precio antes de evaluar el crédito."
            : (item.explanation ?? "Sin explicación del motor.")}
        </p>

        {rejecting && (
          <div className="mt-4 max-w-[60ch]">
            <label className="field-label" htmlFor={`j-${item.id}`}>
              Justificación del rechazo (mínimo 10 caracteres)
            </label>
            <textarea
              id={`j-${item.id}`}
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              rows={3}
              className="field"
            />
          </div>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm text-negative">
            {error}
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {isPrice ? (
            <button
              disabled={busy}
              onClick={() => run(`/orders/${item.id}/price-approval`)}
              className="btn btn-primary"
            >
              {busy ? "Aprobando…" : "Aprobar precio"}
            </button>
          ) : rejecting ? (
            <>
              <button
                disabled={busy || tooShort}
                onClick={() =>
                  run(`/orders/${item.id}/decision`, { decision: "rejected", justification: justification.trim() })
                }
                className="btn btn-danger"
              >
                {busy ? "Rechazando…" : "Confirmar rechazo"}
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setRejecting(false);
                  setError("");
                }}
                className="btn btn-secondary"
              >
                Cancelar
              </button>
            </>
          ) : (
            <>
              <button
                disabled={busy}
                onClick={() => run(`/orders/${item.id}/decision`, { decision: "approved" })}
                className="btn btn-primary"
              >
                {busy ? "Aprobando…" : "Aprobar"}
              </button>
              <button disabled={busy} onClick={() => setRejecting(true)} className="btn btn-danger-outline">
                Rechazar
              </button>
            </>
          )}
        </div>
      </div>

      <div className="order-first flex flex-wrap items-baseline gap-x-4 gap-y-1 md:order-none md:flex-col md:items-end md:gap-2 md:text-right">
        <p className="num text-2xl">{usd.format(item.total)}</p>
        <p className={`num text-sm ${item.overSla ? "font-semibold text-negative" : "text-muted"}`}>
          {item.waitingHours.toLocaleString("es-AR")} h de espera
          {item.overSla && " (fuera de plazo)"}
        </p>
      </div>
    </li>
  );
}

export default function BandejaPage() {
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    apiFetch<InboxItem[]>("/inbox")
      .then((r) => {
        setItems(r);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);

  useEffect(load, [load]);

  const late = items?.filter((i) => i.overSla).length ?? 0;
  // Primero lo que lleva más tiempo esperando.
  const sorted = items ? [...items].sort((x, y) => y.waitingHours - x.waitingHours) : null;

  return (
    <Shell
      title="Bandeja"
      subtitle={
        items && items.length > 0
          ? `${items.length} ${items.length === 1 ? "pedido espera" : "pedidos esperan"} una decisión${late > 0 ? `; ${late} ${late === 1 ? "está" : "están"} fuera del plazo de 4 h` : ""}. El motor nunca rechaza: rechazar es una decisión humana y pide justificación.`
          : "Los pedidos que el motor no puede aprobar solo llegan acá, con el motivo."
      }
      stage="human_approval"
    >
      {error && <p className="note note-error">No se pudo cargar la bandeja.</p>}
      {items && items.length === 0 && (
        <div className="rounded-lg bg-raised px-6 py-10 text-center">
          <p className="font-medium">No hay pedidos esperando decisión.</p>
          <p className="mt-1 text-sm text-muted">Cuando el motor derive un pedido, va a aparecer acá con su motivo.</p>
        </div>
      )}
      {sorted && sorted.length > 0 && (
        <ul className="panel divide-y divide-rule">
          {sorted.map((i) => (
            <Card key={i.id} item={i} onDone={load} />
          ))}
        </ul>
      )}
    </Shell>
  );
}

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
    <li className="rounded border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {item.number} <span className="ml-1 break-words text-slate-600">{item.clientName}</span>
          </p>
          <p className="tabular-nums">{usd.format(item.total)}</p>
        </div>
        <p className={`text-sm ${item.overSla ? "font-semibold text-red-700" : "text-slate-500"}`}>
          {item.waitingHours.toLocaleString("es-AR")} h de espera
          {item.overSla && " (fuera de plazo)"}
        </p>
      </div>
      <p className="mt-2 break-words text-sm text-slate-600">
        {isPrice
          ? "Precio fuera de tabla: requiere aprobación de precio antes de evaluar el crédito."
          : (item.explanation ?? "Sin explicación del motor.")}
      </p>

      {rejecting && (
        <div className="mt-3">
          <label className="block text-sm font-medium" htmlFor={`j-${item.id}`}>
            Justificación del rechazo (mínimo 10 caracteres)
          </label>
          <textarea
            id={`j-${item.id}`}
            value={justification}
            onChange={(e) => setJustification(e.target.value)}
            rows={3}
            className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
          />
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {isPrice ? (
          <button
            disabled={busy}
            onClick={() => run(`/orders/${item.id}/price-approval`)}
            className="rounded bg-[#1e3a5f] px-4 py-2 text-white disabled:opacity-50"
          >
            Aprobar precio
          </button>
        ) : rejecting ? (
          <>
            <button
              disabled={busy || tooShort}
              onClick={() =>
                run(`/orders/${item.id}/decision`, { decision: "rejected", justification: justification.trim() })
              }
              className="rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50"
            >
              Confirmar rechazo
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setRejecting(false);
                setError("");
              }}
              className="rounded border border-slate-300 px-4 py-2 disabled:opacity-50"
            >
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button
              disabled={busy}
              onClick={() => run(`/orders/${item.id}/decision`, { decision: "approved" })}
              className="rounded bg-[#1e3a5f] px-4 py-2 text-white disabled:opacity-50"
            >
              Aprobar
            </button>
            <button
              disabled={busy}
              onClick={() => setRejecting(true)}
              className="rounded border border-red-700 px-4 py-2 text-red-700 disabled:opacity-50"
            >
              Rechazar
            </button>
          </>
        )}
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

  return (
    <Shell title="Bandeja">
      {error && <p className="text-red-700">No se pudo cargar la bandeja.</p>}
      {items && items.length === 0 && <p className="text-slate-500">No hay pedidos esperando decisión.</p>}
      <ul className="space-y-3">
        {items?.map((i) => (
          <Card key={i.id} item={i} onDone={load} />
        ))}
      </ul>
    </Shell>
  );
}

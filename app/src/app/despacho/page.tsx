"use client";

import { useCallback, useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { ApiError, apiFetch } from "@/lib/api";
import { FREIGHT_LABEL, formatDateTime } from "@/lib/orders";

type DispatchItem = {
  orderId: string;
  number: string;
  clientName: string;
  city: string;
  region: string;
  freightMode: string;
  releasedAt: string;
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

function Card({ item, onDone }: { item: DispatchItem; onDone: (notice?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function dispatch() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await apiFetch(`/dispatch/${item.orderId}`, { method: "POST" });
      onDone();
    } catch (e) {
      const text = errorText(e);
      setError(text);
      setBusy(false);
      // 409: el pedido ya no está pendiente; se recarga la lista y se avisa arriba.
      if (e instanceof ApiError && e.status === 409) onDone(`${item.number}: ${text}`);
    }
  }

  return (
    <li className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono text-sm font-medium">{item.number}</span>
          <span className={item.freightMode === "CIF" ? "pill pill-accent" : "pill"}>
            {FREIGHT_LABEL[item.freightMode] ?? item.freightMode}
          </span>
        </div>
        <p className="mt-1 break-words font-semibold">{item.clientName}</p>
        <p className="text-sm text-muted">
          {item.city}, {item.region} · liberado {formatDateTime(item.releasedAt)}
        </p>
        {error && (
          <p role="alert" className="mt-2 text-sm text-negative">
            {error}
          </p>
        )}
      </div>
      <button type="button" onClick={dispatch} disabled={busy} className="btn btn-primary w-full sm:w-auto">
        {busy ? "Despachando…" : "Marcar despachado"}
      </button>
    </li>
  );
}

export default function DespachoPage() {
  const [items, setItems] = useState<DispatchItem[] | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    apiFetch<DispatchItem[]>("/dispatch")
      .then((r) => {
        setItems(r);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);

  useEffect(() => load(), [load]);

  // Tras una acción: recarga y, si hubo un 409, deja el aviso arriba.
  const reload = (msg?: string) => {
    setNotice(msg ?? "");
    load();
  };

  return (
    <Shell
      title="Despacho"
      subtitle={
        items && items.length > 0
          ? `${items.length} ${items.length === 1 ? "pedido facturado espera" : "pedidos facturados esperan"} salir del centro de distribución de Joinville.`
          : "Los pedidos facturados aparecen acá para salir del centro de distribución."
      }
      stage="dispatch"
    >
      {notice && (
        <p role="alert" className="note note-error mb-4">
          {notice}
        </p>
      )}
      {error && <p className="note note-error">No se pudo cargar la lista de despacho.</p>}
      {items && items.length === 0 && (
        <div className="rounded-lg bg-raised px-6 py-10 text-center">
          <p className="font-medium">No hay pedidos liberados para despachar.</p>
        </div>
      )}
      {items && items.length > 0 && (
        <ul className="panel divide-y divide-rule">
          {items.map((it) => (
            <Card key={it.orderId} item={it} onDone={reload} />
          ))}
        </ul>
      )}
    </Shell>
  );
}

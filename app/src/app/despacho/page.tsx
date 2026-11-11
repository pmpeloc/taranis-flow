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
    <li className="rounded border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {item.number} <span className="ml-1 break-words text-slate-600">{item.clientName}</span>
          </p>
          <p className="text-sm text-slate-600">
            {item.city}, {item.region}
          </p>
        </div>
        <p className="text-sm text-slate-500">Liberado {formatDateTime(item.releasedAt)}</p>
      </div>
      <p className="mt-2 text-sm">
        Flete: <strong>{FREIGHT_LABEL[item.freightMode] ?? item.freightMode}</strong>
      </p>
      <button
        type="button"
        onClick={dispatch}
        disabled={busy}
        className="mt-3 rounded bg-[#1e3a5f] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {busy ? "Despachando…" : "Marcar despachado"}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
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
    <Shell title="Despacho">
      {notice && (
        <p role="alert" className="mb-3 text-sm text-red-700">
          {notice}
        </p>
      )}
      {error && <p className="text-red-700">No se pudo cargar la lista de despacho.</p>}
      {items && items.length === 0 && <p className="text-slate-500">No hay pedidos liberados para despachar.</p>}
      {items && (
        <ul className="space-y-3">
          {items.map((it) => (
            <Card key={it.orderId} item={it} onDone={reload} />
          ))}
        </ul>
      )}
    </Shell>
  );
}

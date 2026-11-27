"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { apiFetch } from "@/lib/api";
import { AUDIT_ACTION_LABEL, formatShort } from "@/lib/orders";

type Entry = {
  id: number;
  at: string;
  actor: string;
  action: string;
  entity: string;
  entity_id: string;
};

export default function AuditPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [orderId, setOrderId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const qs = orderId.trim() ? `?entityId=${encodeURIComponent(orderId.trim())}` : "";
    apiFetch<Entry[]>(`/audit${qs}`)
      .then((rows) => {
        setEntries(rows);
        setError("");
      })
      .catch(() => setError("No se pudo cargar la auditoría."));
  }, [orderId]);

  return (
    <Shell
      title="Auditoría"
      subtitle="Cada acción de personas y del motor queda registrada. No hay forma de editar ni borrar entradas: lo impide la base de datos."
    >
      <div className="mb-4 max-w-sm">
        <label className="field-label" htmlFor="audit-filter">
          Filtrar por pedido
        </label>
        <input
          id="audit-filter"
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          placeholder="Identificador del pedido"
          className="field font-mono"
        />
      </div>
      {error && <p className="note note-error mb-4">{error}</p>}
      <div className="panel overflow-x-auto">
        <table className="data-table min-w-[40rem]">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Quién</th>
              <th>Acción</th>
              <th>Sobre</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td className="num whitespace-nowrap text-muted">{formatShort(e.at)}</td>
                <td className="break-all">{e.actor}</td>
                <td>
                  <span className="block">{AUDIT_ACTION_LABEL[e.action] ?? e.action}</span>
                  <span className="font-mono text-xs text-muted">{e.action}</span>
                </td>
                <td className="text-muted">
                  {e.entity} <span className="font-mono text-xs">{e.entity_id?.slice(0, 8)}</span>
                </td>
              </tr>
            ))}
            {entries.length === 0 && (
              <tr>
                <td colSpan={4} className="py-8 text-center text-muted">
                  Sin registros.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { apiFetch } from "@/lib/api";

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
    <Shell title="Auditoría">
      <p className="mb-4 rounded border border-slate-300 bg-white p-3 text-sm">
        No hay forma de editar o borrar entradas: lo impide la base de datos.
      </p>
      <label className="mb-4 block text-sm">
        Filtrar por pedido
        <input
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          placeholder="Identificador del pedido"
          className="mt-1 block w-full max-w-sm rounded border border-slate-300 px-3 py-2"
        />
      </label>
      {error && <p className="mb-2 text-red-700">{error}</p>}
      <div className="overflow-x-auto rounded border border-slate-200 bg-white">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="bg-slate-100">
            <tr>
              <th className="p-2">Fecha</th>
              <th className="p-2">Actor</th>
              <th className="p-2">Acción</th>
              <th className="p-2">Entidad</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id} className="border-t border-slate-200">
                <td className="p-2">{new Date(e.at).toLocaleString("es-AR")}</td>
                <td className="p-2">{e.actor}</td>
                <td className="p-2">{e.action}</td>
                <td className="p-2">
                  {e.entity} {e.entity_id}
                </td>
              </tr>
            ))}
            {entries.length === 0 && (
              <tr>
                <td colSpan={4} className="p-3 text-slate-500">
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

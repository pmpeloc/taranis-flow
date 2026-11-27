"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Shell } from "@/components/Shell";
import { StatusPill } from "@/components/StatusPill";
import { apiFetch } from "@/lib/api";
import { formatShort, usd } from "@/lib/orders";

type OrderRow = {
  id: string;
  number: string;
  status: string;
  total: number;
  created_at: string;
  client: { name: string } | null;
};

// Grupos de estado que filtran la lista (las tarjetas de conteo son el filtro).
const GROUPS: { key: string; label: string; statuses: string[] | null }[] = [
  { key: "all", label: "Todos", statuses: null },
  { key: "waiting", label: "Esperan decisión", statuses: ["pending_price_approval", "analyst_review", "manager_review"] },
  { key: "approved", label: "Aprobados", statuses: ["approved", "invoiced"] },
  { key: "dispatched", label: "Despachados", statuses: ["dispatched"] },
  { key: "rejected", label: "Rechazados", statuses: ["rejected"] },
];

export default function PedidosPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [isSeller, setIsSeller] = useState(false);
  const [error, setError] = useState(false);
  const [group, setGroup] = useState("all");

  useEffect(() => {
    apiFetch<OrderRow[]>("/orders").then(setOrders).catch(() => setError(true));
    apiFetch<{ role: string }>("/me").then((m) => setIsSeller(m.role === "seller")).catch(() => {});
  }, []);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        GROUPS.map((g) => [g.key, orders?.filter((o) => !g.statuses || g.statuses.includes(o.status)).length ?? 0]),
      ),
    [orders],
  );
  const statuses = GROUPS.find((g) => g.key === group)?.statuses;
  const visible = orders?.filter((o) => !statuses || statuses.includes(o.status)) ?? [];

  return (
    <Shell
      title="Pedidos"
      subtitle="Cada pedido entra al circuito acá. Los claros los aprueba el motor; el resto va a la bandeja de una persona."
      stage="capture"
      actions={
        isSeller && (
          <Link href="/pedidos/nuevo" className="btn btn-primary">
            Nuevo pedido
          </Link>
        )
      }
    >
      {error && <p className="note note-error">No se pudieron cargar los pedidos.</p>}

      {orders && (
        <>
          {/* Tarjetas de conteo que filtran la tabla. */}
          <div role="tablist" aria-label="Filtrar por estado" className="mb-4 flex gap-2 overflow-x-auto pb-1">
            {GROUPS.map((g) => {
              const selected = g.key === group;
              return (
                <button
                  key={g.key}
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setGroup(g.key)}
                  className={`flex min-w-[132px] shrink-0 flex-col items-start rounded-lg px-3 py-2 text-left transition-colors ${
                    selected ? "bg-accent-soft ring-[1.5px] ring-accent" : "bg-raised hover:bg-frame-active"
                  }`}
                >
                  <span className="text-xs text-muted">{g.label}</span>
                  <span className={`num text-lg font-semibold ${counts[g.key] === 0 ? "text-muted" : ""}`}>
                    {counts[g.key]}
                  </span>
                </button>
              );
            })}
          </div>

          {visible.length === 0 ? (
            <div className="rounded-lg bg-raised px-6 py-10 text-center">
              <p className="font-medium">
                {orders.length === 0 ? "Todavía no hay pedidos." : "No hay pedidos en este estado."}
              </p>
              {isSeller && orders.length === 0 && (
                <Link href="/pedidos/nuevo" className="btn btn-primary mt-4">
                  Cargar el primero
                </Link>
              )}
            </div>
          ) : (
            <div className="panel overflow-x-auto">
              <table className="data-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Pedido</th>
                    <th>Cliente</th>
                    <th>Estado</th>
                    <th className="num">Total</th>
                    <th className="num">Cargado</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((o) => (
                    <tr key={o.id} className="row-link" onClick={() => router.push(`/pedidos/${o.id}`)}>
                      <td>
                        <Link href={`/pedidos/${o.id}`} className="font-mono text-sm font-medium hover:underline">
                          {o.number}
                        </Link>
                      </td>
                      <td className="max-w-[320px] truncate">{o.client?.name ?? "—"}</td>
                      <td>
                        <StatusPill status={o.status} />
                      </td>
                      <td className="num font-medium">{usd.format(o.total)}</td>
                      <td className="num text-muted">{formatShort(o.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}

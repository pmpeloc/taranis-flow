"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { apiFetch } from "@/lib/api";
import { STATUS_LABEL, usd } from "@/lib/orders";

type OrderRow = {
  id: string;
  number: string;
  status: string;
  total: number;
  created_at: string;
  client: { name: string } | null;
};

export default function PedidosPage() {
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [isSeller, setIsSeller] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    apiFetch<OrderRow[]>("/orders").then(setOrders).catch(() => setError(true));
    apiFetch<{ role: string }>("/me").then((m) => setIsSeller(m.role === "seller")).catch(() => {});
  }, []);

  return (
    <Shell title="Pedidos">
      {isSeller && (
        <Link
          href="/pedidos/nuevo"
          className="mb-4 inline-flex min-h-11 items-center rounded bg-[#1e3a5f] px-4 text-white"
        >
          Nuevo pedido
        </Link>
      )}
      {error && <p className="text-red-700">No se pudieron cargar los pedidos.</p>}
      {orders && orders.length === 0 && <p className="text-slate-500">Todavía no hay pedidos.</p>}
      <ul className="space-y-2">
        {orders?.map((o) => (
          <li key={o.id}>
            <Link
              href={`/pedidos/${o.id}`}
              className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-white p-3 hover:border-[#1e3a5f]"
            >
              <span>
                <span className="font-medium">{o.number}</span>
                <span className="ml-2 text-slate-600">{o.client?.name}</span>
              </span>
              <span className="flex items-center gap-3">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                  {STATUS_LABEL[o.status] ?? o.status}
                </span>
                <span className="tabular-nums">{usd.format(o.total)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

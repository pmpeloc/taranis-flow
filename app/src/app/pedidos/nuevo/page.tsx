"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Shell } from "@/components/Shell";
import { ApiError, apiFetch } from "@/lib/api";
import { CatalogClient, CatalogProduct, FREIGHT_LABEL, usd } from "@/lib/orders";

type Line = { productId: string; qty: number; unitPrice: number };
type FieldError = { field: string; message: string };

// Misma regla que la API: CIF solo con total > 35.000 en capital de Sur o Sudeste.
function freightFor(total: number, c?: CatalogClient): "CIF" | "shared" {
  return c && total > 35000 && c.is_capital && ["Sur", "Sudeste"].includes(c.region) ? "CIF" : "shared";
}

const inputClass = "w-full rounded border border-slate-300 bg-white px-2 py-1.5";

function Err({ errors, field }: { errors: FieldError[]; field: string }) {
  return (
    <>
      {errors
        .filter((e) => e.field === field)
        .map((e) => (
          <p key={e.message} className="mt-1 text-sm text-red-700">
            {e.message}
          </p>
        ))}
    </>
  );
}

export default function NuevoPedidoPage() {
  const router = useRouter();
  const [clients, setClients] = useState<CatalogClient[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [clientId, setClientId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [paymentTerms, setPaymentTerms] = useState("30");
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch<CatalogClient[]>("/catalog/clients").then(setClients).catch(() => {});
    apiFetch<CatalogProduct[]>("/catalog/products").then(setProducts).catch(() => {});
  }, []);

  const client = clients.find((c) => c.id === clientId);
  const total = useMemo(() => lines.reduce((s, l) => s + Math.max(l.qty, 0) * l.unitPrice, 0), [lines]);
  const freight = freightFor(total, client);

  function addLine(productId: string) {
    const p = products.find((x) => x.id === productId);
    if (p) setLines([...lines, { productId, qty: 1, unitPrice: Number(p.unit_price) }]);
  }
  const patch = (i: number, v: Partial<Line>) =>
    setLines(lines.map((l, idx) => (idx === i ? { ...l, ...v } : l)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setErrors([]);
    try {
      const r = await apiFetch<{ id: string }>("/orders", {
        method: "POST",
        body: JSON.stringify({ clientId, items: lines, paymentTerms, source: "form" }),
      });
      router.push(`/pedidos/${r.id}`);
    } catch (ex) {
      const body = ex instanceof ApiError ? (ex.body as { errors?: FieldError[] } | null) : null;
      setErrors(body?.errors ?? [{ field: "form", message: "No se pudo enviar el pedido." }]);
      setSending(false);
    }
  }

  return (
    <Shell title="Nuevo pedido">
      <form onSubmit={submit} className="space-y-5">
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="client">
            Cliente
          </label>
          <select id="client" className={inputClass} value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="">Elegí un cliente…</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {client && (
            <p className="mt-1 text-sm text-slate-600">
              CNPJ {client.cnpj} · {client.city}, región {client.region}
              {client.is_capital ? " (capital)" : ""}
            </p>
          )}
          <Err errors={errors} field="clientId" />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="add">
            Agregar producto
          </label>
          <select id="add" className={inputClass} value="" onChange={(e) => addLine(e.target.value)}>
            <option value="">Elegí un producto…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {usd.format(Number(p.unit_price))}
              </option>
            ))}
          </select>
          <Err errors={errors} field="items" />
        </div>

        <ul className="space-y-3">
          {lines.map((l, i) => {
            const p = products.find((x) => x.id === l.productId);
            const off = p ? l.unitPrice !== Number(p.unit_price) : false;
            return (
              <li key={i} className="rounded border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{p?.name}</span>
                  <button
                    type="button"
                    className="text-sm text-red-700 underline"
                    onClick={() => setLines(lines.filter((_, k) => k !== i))}
                  >
                    Quitar
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <label className="text-sm">
                    Cantidad
                    <input
                      type="number"
                      min={1}
                      className={inputClass}
                      value={l.qty}
                      onChange={(e) => patch(i, { qty: Number(e.target.value) })}
                    />
                  </label>
                  <label className="text-sm">
                    Precio unitario (USD)
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className={inputClass}
                      value={l.unitPrice}
                      onChange={(e) => patch(i, { unitPrice: Number(e.target.value) })}
                    />
                  </label>
                </div>
                {off && (
                  <p className="mt-1 text-sm text-amber-700">
                    Fuera de tabla (tabla: {usd.format(Number(p?.unit_price))}): requiere aprobación de precio.
                  </p>
                )}
                <Err errors={errors} field={`items.${i}.productId`} />
                <Err errors={errors} field={`items.${i}.qty`} />
                <Err errors={errors} field={`items.${i}.unitPrice`} />
              </li>
            );
          })}
        </ul>

        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="terms">
            Condición de pago
          </label>
          <select id="terms" className={inputClass} value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)}>
            <option value="30">30 días</option>
            <option value="30/60/90">30/60/90 días</option>
            <option value="card">Tarjeta</option>
          </select>
          <Err errors={errors} field="paymentTerms" />
        </div>

        <div className="rounded bg-slate-100 p-3">
          <p>
            Total: <strong className="tabular-nums">{usd.format(total)}</strong>
          </p>
          <p className="text-sm text-slate-600">Flete: {FREIGHT_LABEL[freight]}</p>
        </div>

        <Err errors={errors} field="form" />
        <button
          disabled={sending || !clientId || lines.length === 0}
          className="w-full rounded bg-[#1e3a5f] px-4 py-2 text-white disabled:opacity-50 sm:w-auto"
        >
          {sending ? "Enviando…" : "Enviar pedido"}
        </button>
      </form>
    </Shell>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Shell } from "@/components/Shell";
import { ApiError, apiFetch } from "@/lib/api";
import { CatalogClient, CatalogProduct, FREIGHT_LABEL, usd } from "@/lib/orders";

type Flag = { reason: string; confirmed: boolean };
type Line = {
  productId: string;
  qty: number;
  unitPrice: number;
  flags?: { code?: Flag; qty?: Flag; unitPrice?: Flag };
};
type XField<T> = { value: T | null; confidence: "high" | "low"; mismatch?: string };
type Extracted = {
  looksLikeProposal: boolean;
  message?: string;
  client: XField<string>;
  cnpj: XField<string>;
  items: { code: XField<string>; qty: XField<number>; unitPrice: XField<number> }[];
  paymentTerms: XField<string>;
};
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

// Un campo se marca si el modelo dudó o si contradice el catálogo; la persona lo confirma a mano.
function flagOf(f: XField<unknown>): Flag | undefined {
  const reason = f.mismatch ?? (f.confidence === "low" ? "La lectura no es segura: revisalo contra el PDF." : undefined);
  return reason ? { reason, confirmed: false } : undefined;
}

const digitsOnly = (s: string) => s.replace(/\D/g, "");

// Aviso de un campo marcado, con su casilla «Confirmo».
function FlagNote({ flag, onConfirm }: { flag?: Flag; onConfirm: (v: boolean) => void }) {
  if (!flag) return null;
  return (
    <div className="mt-1 rounded border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900">
      <p>{flag.reason}</p>
      <label className="mt-1 flex min-h-11 items-center gap-2">
        <input type="checkbox" className="h-5 w-5" checked={flag.confirmed} onChange={(e) => onConfirm(e.target.checked)} />
        Confirmo este dato
      </label>
    </div>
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
  const [mode, setMode] = useState<"form" | "pdf">("form");
  const [reading, setReading] = useState(false);
  const [pdfMessage, setPdfMessage] = useState("");
  const [fromPdf, setFromPdf] = useState(false);
  const [clientFlag, setClientFlag] = useState<Flag | undefined>();
  const [termsFlag, setTermsFlag] = useState<Flag | undefined>();

  useEffect(() => {
    apiFetch<CatalogClient[]>("/catalog/clients").then(setClients).catch(() => {});
    apiFetch<CatalogProduct[]>("/catalog/products").then(setProducts).catch(() => {});
  }, []);

  const client = clients.find((c) => c.id === clientId);
  const total = useMemo(() => lines.reduce((s, l) => s + Math.max(l.qty, 0) * l.unitPrice, 0), [lines]);
  const freight = freightFor(total, client);

  function switchMode(next: "form" | "pdf") {
    setMode(next);
    setErrors([]);
    setPdfMessage("");
    if (next === "form") {
      setFromPdf(false);
      setClientFlag(undefined);
      setTermsFlag(undefined);
    }
  }

  async function readPdf(file: File | undefined) {
    if (!file) return;
    setReading(true);
    setPdfMessage("");
    setFromPdf(false);
    try {
      const body = new FormData();
      body.append("file", file);
      const x = await apiFetch<Extracted>("/extraction", { method: "POST", body });
      if (!x.looksLikeProposal) {
        setPdfMessage(x.message ?? "No parece una propuesta comercial; cargá el pedido con el formulario");
        return;
      }
      const cnpj = x.cnpj.value ? digitsOnly(x.cnpj.value) : "";
      const found =
        clients.find((c) => cnpj && digitsOnly(c.cnpj) === cnpj) ??
        clients.find((c) => x.client.value && c.name.toLowerCase() === x.client.value.toLowerCase());
      setClientId(found?.id ?? "");
      setClientFlag(
        flagOf(x.client) ??
          flagOf(x.cnpj) ??
          (found ? undefined : { reason: "No se encontró el cliente: elegilo a mano.", confirmed: false }),
      );
      setLines(
        x.items.map((it) => {
          const p = products.find((q) => q.code.toLowerCase() === (it.code.value ?? "").toLowerCase());
          const flags: Line["flags"] = {
            code:
              flagOf(it.code) ??
              (p ? undefined : { reason: "El código no existe en el catálogo: elegí el producto.", confirmed: false }),
            qty: flagOf(it.qty),
            unitPrice: flagOf(it.unitPrice),
          };
          return { productId: p?.id ?? "", qty: it.qty.value ?? 1, unitPrice: it.unitPrice.value ?? 0, flags };
        }),
      );
      setPaymentTerms(
        ["30", "30/60/90", "card"].includes(x.paymentTerms.value ?? "") ? (x.paymentTerms.value as string) : "30",
      );
      setTermsFlag(flagOf(x.paymentTerms));
      setFromPdf(true);
    } catch (ex) {
      const b = ex instanceof ApiError ? (ex.body as { message?: string } | null) : null;
      setPdfMessage(b?.message ?? "No se pudo leer el PDF. Cargá el pedido con el formulario.");
    } finally {
      setReading(false);
    }
  }

  const patchFlag = (i: number, key: "code" | "qty" | "unitPrice", confirmed: boolean) =>
    setLines((ls) =>
      ls.map((l, idx) =>
        idx === i && l.flags?.[key] ? { ...l, flags: { ...l.flags, [key]: { ...l.flags[key]!, confirmed } } } : l,
      ),
    );

  // Campos marcados y su estado: bloquean «Enviar» hasta que cada uno se confirma.
  const pending: string[] = [];
  const confirmedKeys: string[] = [];
  const track = (key: string, f?: Flag) => {
    if (f) (f.confirmed ? confirmedKeys : pending).push(key);
  };
  if (fromPdf) {
    track("client", clientFlag);
    track("paymentTerms", termsFlag);
    lines.forEach((l, i) =>
      (["code", "qty", "unitPrice"] as const).forEach((k) => track(`items.${i}.${k}`, l.flags?.[k])),
    );
  }
  const unresolved = lines.some((l) => !l.productId);

  function addLine(productId: string) {
    const p = products.find((x) => x.id === productId);
    if (p) setLines([...lines, { productId, qty: 1, unitPrice: Number(p.unit_price) }]);
  }
  // Edita un valor: si el campo estaba marcado y confirmado, la confirmación se pierde.
  const unconfirm = (l: Line, key: "qty" | "unitPrice"): Line["flags"] =>
    l.flags?.[key] ? { ...l.flags, [key]: { ...l.flags[key]!, confirmed: false } } : l.flags;
  const patch = (i: number, v: Partial<Line>) =>
    setLines(lines.map((l, idx) => (idx === i ? { ...l, ...v } : l)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setErrors([]);
    try {
      const r = await apiFetch<{ id: string }>("/orders", {
        method: "POST",
        body: JSON.stringify({
          clientId,
          items: lines.map(({ productId, qty, unitPrice }) => ({ productId, qty, unitPrice })),
          paymentTerms,
          source: fromPdf ? "pdf" : "form",
          confirmedFields: fromPdf ? confirmedKeys : undefined,
        }),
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
      <div role="tablist" className="mb-4 flex gap-2">
        {(["form", "pdf"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => switchMode(m)}
            className={`rounded px-3 py-1.5 text-sm ${mode === m ? "bg-[#1e3a5f] text-white" : "border border-slate-300 bg-white"}`}
          >
            {m === "form" ? "Formulario" : "Desde PDF"}
          </button>
        ))}
      </div>

      {mode === "pdf" && (
        <section className="mb-5 space-y-3 rounded border border-slate-200 bg-white p-3">
          <p className="text-sm text-slate-700">
            Subí una propuesta en PDF (hasta 2 MB y 3 páginas). La IA solo extrae los datos: vos los revisás y
            confirmás cada campo marcado antes de enviar.
          </p>
          <p className="text-sm">
            PDF de ejemplo:{" "}
            {[1, 2, 3].map((n) => (
              <a key={n} className="mr-3 inline-flex min-h-11 items-center underline" href={`/demo/propuesta-${n}.pdf`} download>
                Propuesta {n}
              </a>
            ))}
          </p>
          <input
            type="file"
            accept="application/pdf"
            aria-label="Archivo PDF"
            disabled={reading}
            className="block min-h-11 w-full max-w-full text-sm"
            onChange={(e) => {
              void readPdf(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {reading && <p className="text-sm text-slate-600">Leyendo el PDF…</p>}
          {pdfMessage && (
            <p role="alert" className="text-sm text-red-700">
              {pdfMessage}
            </p>
          )}
        </section>
      )}

      {(mode === "form" || fromPdf) && (
      <form onSubmit={submit} className="space-y-5">
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="client">
            Cliente
          </label>
          <select id="client" className={inputClass} value={clientId} onChange={(e) => {
              setClientId(e.target.value);
              // Cambiar un dato ya confirmado exige confirmarlo de nuevo.
              setClientFlag((f) => f && { ...f, confirmed: false });
            }}
          >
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
          <FlagNote flag={clientFlag} onConfirm={(v) => setClientFlag(clientFlag && { ...clientFlag, confirmed: v })} />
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
                  {l.productId && !l.flags?.code ? (
                    <span className="font-medium">{p?.name}</span>
                  ) : (
                    <select
                      aria-label="Producto"
                      className={inputClass}
                      value={l.productId}
                      onChange={(e) => {
                        const q = products.find((x) => x.id === e.target.value);
                        if (!q) return;
                        // Elegir el producto cuenta como confirmar el código; lo mismo si se vuelve al original.
                        patch(i, {
                          productId: q.id,
                          flags: l.flags?.code ? { ...l.flags, code: { ...l.flags.code, confirmed: true } } : l.flags,
                        });
                      }}
                    >
                      <option value="">Elegí el producto…</option>
                      {products.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.name}
                        </option>
                      ))}
                    </select>
                  )}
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
                      onChange={(e) => patch(i, { qty: Number(e.target.value), flags: unconfirm(l, "qty") })}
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
                      onChange={(e) => patch(i, { unitPrice: Number(e.target.value), flags: unconfirm(l, "unitPrice") })}
                    />
                  </label>
                </div>
                <FlagNote flag={l.flags?.code} onConfirm={(v) => patchFlag(i, "code", v)} />
                <FlagNote flag={l.flags?.qty} onConfirm={(v) => patchFlag(i, "qty", v)} />
                <FlagNote flag={l.flags?.unitPrice} onConfirm={(v) => patchFlag(i, "unitPrice", v)} />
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
          <select id="terms" className={inputClass} value={paymentTerms} onChange={(e) => {
              setPaymentTerms(e.target.value);
              setTermsFlag((f) => f && { ...f, confirmed: false });
            }}
          >
            <option value="30">30 días</option>
            <option value="30/60/90">30/60/90 días</option>
            <option value="card">Tarjeta</option>
          </select>
          <FlagNote flag={termsFlag} onConfirm={(v) => setTermsFlag(termsFlag && { ...termsFlag, confirmed: v })} />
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
          disabled={sending || !clientId || lines.length === 0 || unresolved || pending.length > 0}
          className="w-full rounded bg-[#1e3a5f] px-4 py-2 text-white disabled:opacity-50 sm:w-auto"
        >
          {sending ? "Enviando…" : "Enviar pedido"}
        </button>
        {pending.length > 0 && (
          <p className="text-sm text-amber-800">Confirmá los {pending.length} campos marcados para poder enviar.</p>
        )}
      </form>
      )}
    </Shell>
  );
}

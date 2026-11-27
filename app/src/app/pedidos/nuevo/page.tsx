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

function Err({ errors, field }: { errors: FieldError[]; field: string }) {
  return (
    <>
      {errors
        .filter((e) => e.field === field)
        .map((e) => (
          <p key={e.message} className="mt-1.5 text-sm text-negative">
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
    <div className={`mt-2 rounded-md px-3 pt-2 text-sm ${flag.confirmed ? "bg-raised text-muted" : "bg-warning-soft text-[#6b2f08]"}`}>
      <p>{flag.reason}</p>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 font-medium text-ink">
        <input
          type="checkbox"
          className="h-5 w-5 accent-[var(--color-ink)]"
          checked={flag.confirmed}
          onChange={(e) => onConfirm(e.target.checked)}
        />
        Confirmo este dato
      </label>
    </div>
  );
}

// Contenedor de un campo: si la IA lo marcó y todavía no se confirmó, se resalta en ámbar.
function FieldBox({ flag, children }: { flag?: Flag; children: React.ReactNode }) {
  const open = flag && !flag.confirmed;
  return <div className={open ? "rounded-lg bg-warning-soft/50 p-3 ring-1 ring-[#f0d9b5]" : ""}>{children}</div>;
}

const MODES: { key: "form" | "pdf"; label: string; hint: string }[] = [
  { key: "form", label: "Formulario", hint: "Elegís cliente y productos a mano." },
  { key: "pdf", label: "Desde PDF", hint: "La IA lee la propuesta y vos revisás cada dato." },
];

const SAMPLES: { n: number; hint: string }[] = [
  { n: 1, hint: "Propuesta de ejemplo" },
  { n: 2, hint: "Tiene una trampa: revisala bien" },
  { n: 3, hint: "Propuesta de ejemplo" },
];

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

  const canSend = !sending && Boolean(clientId) && lines.length > 0 && !unresolved && pending.length === 0;

  return (
    <Shell
      title="Nuevo pedido"
      subtitle="Cargá el pedido a mano o desde la propuesta en PDF. Al enviarlo pasa al motor de crédito."
      stage="capture"
    >
      {/* Los dos caminos de carga, como control segmentado. */}
      <div
        role="tablist"
        aria-label="Forma de carga"
        className="mb-6 grid gap-1 rounded-lg bg-raised p-1 sm:max-w-[600px] sm:grid-cols-2"
      >
        {MODES.map((m) => {
          const selected = mode === m.key;
          return (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => switchMode(m.key)}
              className={`flex flex-col items-start rounded-md px-4 py-2.5 text-left transition-colors ${
                selected ? "bg-surface ring-1 ring-line" : "hover:bg-frame-active/60"
              }`}
            >
              <span className={`text-[15px] ${selected ? "font-semibold text-ink" : "font-medium text-ink"}`}>{m.label}</span>
              <span className="text-xs text-muted">{m.hint}</span>
            </button>
          );
        })}
      </div>

      <div className="space-y-6">
        {mode === "pdf" && (
          <section className="panel" aria-labelledby="pdf-title">
            <div className="panel-head">
              <h2 id="pdf-title" className="panel-title">
                Subí la propuesta
              </h2>
              <span className="text-sm text-muted">PDF de hasta 2 MB y 3 páginas</span>
            </div>
            <div className="space-y-5 px-5 pb-5">
              <p className="max-w-[70ch] text-sm text-muted">
                La IA solo extrae los datos: vos los revisás y confirmás cada campo marcado antes de enviar.
              </p>

              <div>
                <p className="mb-2 text-sm font-medium">PDF de ejemplo</p>
                <ul className="grid gap-2 sm:grid-cols-3">
                  {SAMPLES.map((s) => (
                    <li key={s.n}>
                      <a
                        href={`/demo/propuesta-${s.n}.pdf`}
                        download
                        className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-line px-3 py-2.5 transition-colors hover:border-control hover:bg-raised"
                      >
                        <span className="min-w-0">
                          <span className="block font-mono text-sm font-medium">propuesta-{s.n}.pdf</span>
                          <span className="block text-xs text-muted">{s.hint}</span>
                        </span>
                        <span className="shrink-0 text-sm font-medium text-accent">Descargar</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <label htmlFor="pdf-file" className="field-label">
                  Archivo de la propuesta
                </label>
                <input
                  id="pdf-file"
                  type="file"
                  accept="application/pdf"
                  aria-label="Archivo PDF"
                  disabled={reading}
                  className="block min-h-11 w-full max-w-full rounded-md border border-dashed border-control bg-raised px-3 py-2.5 text-sm file:mr-3 file:min-h-9 file:cursor-pointer file:rounded-md file:border-0 file:bg-ink file:px-3 file:text-sm file:font-medium file:text-white disabled:opacity-50"
                  onChange={(e) => {
                    void readPdf(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
              {reading && (
                <p role="status" className="note">
                  Leyendo el PDF…
                </p>
              )}
              {pdfMessage && (
                <p role="alert" className="note note-error">
                  {pdfMessage}
                </p>
              )}
            </div>
          </section>
        )}

        {(mode === "form" || fromPdf) && (
          <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
            <div className="min-w-0 space-y-6">
              {fromPdf && (
                <div className={`note ${pending.length > 0 ? "note-warning" : "note-success"}`}>
                  <p className="font-semibold">Revisá lo que leyó la IA</p>
                  <p className="mt-0.5">
                    {pending.length > 0
                      ? `${pending.length === 1 ? "Hay 1 campo marcado" : `Hay ${pending.length} campos marcados`} en ámbar: la lectura no es segura o no coincide con el catálogo. Confirmalos o corregilos.`
                      : "Todos los campos marcados están confirmados. Revisá el total y enviá el pedido."}
                  </p>
                </div>
              )}

              <section className="panel" aria-labelledby="client-title">
                <div className="panel-head">
                  <h2 id="client-title" className="panel-title">
                    Cliente
                  </h2>
                </div>
                <div className="px-5 pb-5">
                  <FieldBox flag={clientFlag}>
                    <label className="field-label" htmlFor="client">
                      Cliente
                    </label>
                    <select
                      id="client"
                      className="field"
                      value={clientId}
                      onChange={(e) => {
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
                      <p className="mt-1.5 break-words text-sm text-muted">
                        CNPJ <span className="font-mono">{client.cnpj}</span> · {client.city}, región {client.region}
                        {client.is_capital ? " (capital)" : ""}
                      </p>
                    )}
                    <FlagNote flag={clientFlag} onConfirm={(v) => setClientFlag(clientFlag && { ...clientFlag, confirmed: v })} />
                    <Err errors={errors} field="clientId" />
                  </FieldBox>
                </div>
              </section>

              <section className="panel" aria-labelledby="items-title">
                <div className="panel-head">
                  <h2 id="items-title" className="panel-title">
                    Productos
                  </h2>
                  <span className="num text-sm text-muted">
                    {lines.length} {lines.length === 1 ? "línea" : "líneas"}
                  </span>
                </div>
                <div className="space-y-4 px-5 pb-5">
                  <div>
                    <label className="field-label" htmlFor="add">
                      Agregar producto
                    </label>
                    <select id="add" className="field" value="" onChange={(e) => addLine(e.target.value)}>
                      <option value="">Elegí un producto…</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {usd.format(Number(p.unit_price))}
                        </option>
                      ))}
                    </select>
                    <Err errors={errors} field="items" />
                  </div>

                  {lines.length === 0 ? (
                    <p className="rounded-lg bg-raised px-4 py-6 text-center text-sm text-muted">
                      Todavía no agregaste productos.
                    </p>
                  ) : (
                    <ul className="divide-y divide-rule rounded-lg border border-line">
                      {lines.map((l, i) => {
                        const p = products.find((x) => x.id === l.productId);
                        const off = p ? l.unitPrice !== Number(p.unit_price) : false;
                        return (
                          <li key={i} className="space-y-3 p-4">
                            <FieldBox flag={l.flags?.code}>
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  {l.productId && !l.flags?.code ? (
                                    <p className="flex min-h-11 flex-wrap items-center gap-x-2 font-medium">
                                      {p?.code && <span className="font-mono text-sm text-muted">{p.code}</span>}
                                      <span className="min-w-0 break-words">{p?.name}</span>
                                    </p>
                                  ) : (
                                    <select
                                      aria-label="Producto"
                                      className="field"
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
                                </div>
                                <button
                                  type="button"
                                  className="shrink-0 rounded-md px-3 text-sm font-medium text-negative transition-colors hover:bg-negative-soft"
                                  onClick={() => setLines(lines.filter((_, k) => k !== i))}
                                >
                                  Quitar
                                </button>
                              </div>
                              <FlagNote flag={l.flags?.code} onConfirm={(v) => patchFlag(i, "code", v)} />
                            </FieldBox>

                            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start">
                              <FieldBox flag={l.flags?.qty}>
                                <label className="field-label" htmlFor={`qty-${i}`}>
                                  Cantidad
                                </label>
                                <input
                                  id={`qty-${i}`}
                                  type="number"
                                  min={1}
                                  className="field num"
                                  value={l.qty}
                                  onChange={(e) => patch(i, { qty: Number(e.target.value), flags: unconfirm(l, "qty") })}
                                />
                                <FlagNote flag={l.flags?.qty} onConfirm={(v) => patchFlag(i, "qty", v)} />
                                <Err errors={errors} field={`items.${i}.qty`} />
                              </FieldBox>
                              <FieldBox flag={l.flags?.unitPrice}>
                                <label className="field-label" htmlFor={`price-${i}`}>
                                  Precio unitario (USD)
                                </label>
                                <input
                                  id={`price-${i}`}
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  className="field num"
                                  value={l.unitPrice}
                                  onChange={(e) =>
                                    patch(i, { unitPrice: Number(e.target.value), flags: unconfirm(l, "unitPrice") })
                                  }
                                />
                                <FlagNote flag={l.flags?.unitPrice} onConfirm={(v) => patchFlag(i, "unitPrice", v)} />
                                <Err errors={errors} field={`items.${i}.unitPrice`} />
                              </FieldBox>
                              <div className="sm:min-w-[120px] sm:text-right">
                                <p className="field-label text-muted">Subtotal</p>
                                <p className="num flex min-h-11 items-center font-medium sm:justify-end">
                                  {usd.format(Math.max(l.qty, 0) * l.unitPrice)}
                                </p>
                              </div>
                            </div>

                            {off && (
                              <p className="note note-warning">
                                Fuera de tabla (tabla: <span className="num">{usd.format(Number(p?.unit_price))}</span>):
                                requiere aprobación de precio.
                              </p>
                            )}
                            <Err errors={errors} field={`items.${i}.productId`} />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>

              <section className="panel" aria-labelledby="terms-title">
                <div className="panel-head">
                  <h2 id="terms-title" className="panel-title">
                    Pago
                  </h2>
                </div>
                <div className="px-5 pb-5 sm:max-w-[400px]">
                  <FieldBox flag={termsFlag}>
                    <label className="field-label" htmlFor="terms">
                      Condición de pago
                    </label>
                    <select
                      id="terms"
                      className="field"
                      value={paymentTerms}
                      onChange={(e) => {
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
                  </FieldBox>
                </div>
              </section>
            </div>

            {/* Resumen y envío: al costado en desktop, al final en el celular. */}
            <aside className="panel lg:sticky lg:top-6" aria-labelledby="summary-title">
              <div className="panel-head">
                <h2 id="summary-title" className="panel-title">
                  Resumen
                </h2>
              </div>
              <div className="space-y-4 px-5 pb-5">
                <div>
                  <p className="text-sm text-muted">Total</p>
                  <p className="num text-2xl font-semibold">{usd.format(total)}</p>
                </div>
                <dl className="space-y-1.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Flete</dt>
                    <dd className="text-right">{FREIGHT_LABEL[freight]}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Origen</dt>
                    <dd className="text-right">{fromPdf ? "PDF leído por la IA" : "Formulario"}</dd>
                  </div>
                </dl>
                <Err errors={errors} field="form" />
                <button type="submit" disabled={!canSend} className="btn btn-primary w-full">
                  {sending ? "Enviando…" : "Enviar pedido"}
                </button>
                {pending.length > 0 && (
                  <p className="text-sm text-warning">Confirmá los {pending.length} campos marcados para poder enviar.</p>
                )}
              </div>
            </aside>
          </form>
        )}
      </div>
    </Shell>
  );
}

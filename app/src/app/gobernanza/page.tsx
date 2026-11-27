"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Shell } from "@/components/Shell";
import { ApiError, apiFetch } from "@/lib/api";

type Thresholds = {
  autoMaxAmount: number;
  autoMinScore: number;
  autoMinCnpjAgeYears: number;
  autoMaxOpenDebt: number;
  analystMaxAmount: number;
  analystMinScore: number;
};
type Rules = { version: number; thresholds: Thresholds; isDefault: boolean; revertAt: string | null };
type Flag = { module: "credit_engine" | "pdf_extraction"; enabled: boolean; revertAt: string | null };

const FIELDS: { key: keyof Thresholds; label: string; hint: string }[] = [
  { key: "autoMaxAmount", label: "Monto máximo de aprobación automática (USD)", hint: "0 a 1.000.000" },
  { key: "autoMinScore", label: "Score mínimo para aprobación automática", hint: "300 a 1000" },
  { key: "autoMinCnpjAgeYears", label: "Antigüedad mínima del CNPJ (años)", hint: "0 a 50" },
  { key: "autoMaxOpenDebt", label: "Deuda abierta máxima para aprobación automática (USD)", hint: "0 a 1.000.000" },
  { key: "analystMaxAmount", label: "Monto máximo que resuelve el analista (USD)", hint: "0 a 1.000.000" },
  { key: "analystMinScore", label: "Score mínimo para el analista", hint: "300 a 1000" },
];

// Tramos de la matriz: cada uno agrupa sus umbrales con una explicación a la izquierda.
const GROUPS: { title: string; text: string; keys: (keyof Thresholds)[] }[] = [
  {
    title: "Aprobación automática",
    text: "Lo que tiene que cumplir un pedido para que el motor lo apruebe sin intervención humana. El motor nunca rechaza solo.",
    keys: ["autoMaxAmount", "autoMinScore", "autoMinCnpjAgeYears", "autoMaxOpenDebt"],
  },
  {
    title: "Tramo del analista",
    text: "Lo que no aprueba el motor y queda dentro de estos límites va a la bandeja del analista; el resto sube al gerente.",
    keys: ["analystMaxAmount", "analystMinScore"],
  },
];

const MODULES: { module: Flag["module"]; label: string; off: string }[] = [
  {
    module: "credit_engine",
    label: "Motor de crédito",
    off: "Apagado, todo pedido vuelve al flujo manual: lo decide el gerente.",
  },
  {
    module: "pdf_extraction",
    label: "Lectura de PDF",
    off: "Apagada, el alta de pedido queda solo con el formulario.",
  },
];

// Cuenta regresiva mm:ss hasta la fecha indicada.
function useCountdown(until: string | null, now: number): string | null {
  if (!until) return null;
  const left = Math.max(0, new Date(until).getTime() - now);
  const mm = String(Math.floor(left / 60000)).padStart(2, "0");
  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
  return `${mm}:${ss}`;
}

function Countdown({ until, now, text }: { until: string | null; now: number; text: string }) {
  const left = useCountdown(until, now);
  if (!left || now === 0) return null;
  return (
    <p className="text-sm text-warning">
      {text} <span className="num font-mono font-medium">{left}</span>
    </p>
  );
}

export default function GovernancePage() {
  const [rules, setRules] = useState<Rules | null>(null);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [form, setForm] = useState<Record<keyof Thresholds, string> | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Thresholds, string>>>({});
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState<"" | "publish" | Flag["module"]>("");

  // reset: reemplaza lo escrito en el formulario por los umbrales vigentes.
  const load = useCallback(async (reset = false) => {
    try {
      const [r, f] = await Promise.all([
        apiFetch<Rules>("/governance/rules"),
        apiFetch<Flag[]>("/governance/flags"),
      ]);
      setRules(r);
      setFlags(f);
      setForm((prev) =>
        (!reset && prev) || (Object.fromEntries(Object.entries(r.thresholds).map(([k, v]) => [k, String(v)])) as Record<keyof Thresholds, string>),
      );
    } catch {
      setMessage("No se pudo cargar la gobernanza.");
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // Reloj de 1 s; al vencer un plazo se vuelve a leer para que la reversión se vea.
  const deadlines = useRef<string[]>([]);
  useEffect(() => {
    deadlines.current = [rules?.revertAt, ...flags.map((f) => f.revertAt)].filter(Boolean) as string[];
  }, [rules, flags]);
  useEffect(() => {
    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (deadlines.current.some((d) => new Date(d).getTime() <= t)) {
        deadlines.current = [];
        load(true);
      }
    };
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load]);

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    setMessage("");
    setBusy("publish");
    const body = Object.fromEntries(
      Object.entries(form).map(([k, v]) => [k, v.trim() === "" ? Number.NaN : Number(v)]),
    );
    try {
      await apiFetch("/governance/rules", { method: "POST", body: JSON.stringify(body) });
      setErrors({});
      setMessage("Versión publicada.");
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && err.body && typeof err.body === "object") {
        setErrors(err.body as Partial<Record<keyof Thresholds, string>>);
      } else {
        setMessage("No se pudo publicar la versión.");
      }
    } finally {
      setBusy("");
    }
  }

  async function toggle(flag: Flag) {
    if (busy) return;
    setMessage("");
    setBusy(flag.module);
    try {
      await apiFetch(`/governance/flags/${flag.module}`, {
        method: "POST",
        body: JSON.stringify({ enabled: !flag.enabled }),
      });
      await load();
    } catch {
      setMessage("No se pudo cambiar el interruptor.");
    } finally {
      setBusy("");
    }
  }

  const fieldsByKey = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<keyof Thresholds, (typeof FIELDS)[number]>;
  const ok = message === "Versión publicada.";

  return (
    <Shell
      title="Gobernanza"
      subtitle="Quién decide qué en el crédito: la matriz de alzada versionada y el botón de apagado de cada módulo. Lo que cambies acá vuelve solo al estado por defecto a los 30 minutos."
    >
      {message && (
        <p role={ok ? "status" : "alert"} className={`note mb-6 ${ok ? "note-success" : "note-error"}`}>
          {message}
        </p>
      )}

      <div className="space-y-6">
        {/* Botón de apagado: el estado de cada módulo, arriba y a la vista. */}
        <section aria-labelledby="switch-title">
          <h2 id="switch-title" className="mb-3 text-base font-semibold">
            Botón de apagado
          </h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {MODULES.map(({ module, label, off }) => {
              const flag = flags.find((f) => f.module === module);
              const enabled = flag ? flag.enabled : true;
              const working = busy === module;
              return (
                <li
                  key={module}
                  className={`flex items-start justify-between gap-4 rounded-lg border p-5 ${
                    enabled ? "border-line bg-surface" : "border-[#f0d9b5] bg-warning-soft/60"
                  }`}
                >
                  <div className="min-w-0 space-y-1.5">
                    <p className="font-semibold">{label}</p>
                    <span className={`pill ${enabled ? "pill-positive" : "pill-negative"}`}>
                      {working ? "Cambiando…" : enabled ? "Encendido" : "Apagado"}
                    </span>
                    {!enabled && <p className="text-sm text-muted">{off}</p>}
                    {!enabled && <Countdown until={flag?.revertAt ?? null} now={now} text="Se vuelve a encender solo en" />}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={label}
                    aria-busy={working}
                    onClick={() => flag && toggle(flag)}
                    disabled={!flag || busy !== ""}
                    className="flex h-11 w-14 shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {/* La zona táctil es de 44 px; el interruptor visible es la pista de abajo. */}
                    <span className={`relative block h-7 w-12 rounded-full transition-colors ${enabled ? "bg-positive" : "bg-control"}`}>
                      <span
                        className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all ${enabled ? "left-[1.375rem]" : "left-0.5"}`}
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="panel" aria-labelledby="matrix-title">
          <div className="panel-head">
            <h2 id="matrix-title" className="panel-title">
              Matriz de alzada
            </h2>
            {rules && (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">Versión activa</span>
                <span className="num font-mono font-semibold">v{rules.version}</span>
                <span className={`pill ${rules.isDefault ? "" : "pill-accent"}`}>
                  {rules.isDefault ? "Por defecto" : "Publicada"}
                </span>
              </p>
            )}
          </div>
          {rules && !rules.isDefault && (
            <div className="px-5 pb-3">
              <Countdown until={rules.revertAt} now={now} text="Vuelve sola a la versión por defecto en" />
            </div>
          )}

          {form && (
            <form onSubmit={publish} noValidate>
              {GROUPS.map((g) => (
                <div
                  key={g.title}
                  className="grid gap-4 border-t border-rule px-5 py-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-10"
                >
                  <div>
                    <h3 className="font-semibold">{g.title}</h3>
                    <p className="mt-1 max-w-[46ch] text-sm text-muted">{g.text}</p>
                  </div>
                  <div className="grid gap-4 rounded-lg bg-raised p-4 sm:grid-cols-2">
                    {g.keys.map((key) => {
                      const f = fieldsByKey[key];
                      return (
                        <label key={f.key} className="block">
                          <span className="field-label">{f.label}</span>
                          <input
                            type="number"
                            inputMode="decimal"
                            value={form[f.key]}
                            onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                            aria-invalid={Boolean(errors[f.key])}
                            className={`field num ${errors[f.key] ? "border-negative" : ""}`}
                          />
                          <span className="mt-1 block text-xs text-muted">Rango: {f.hint}</span>
                          {errors[f.key] && <span className="mt-1 block text-sm text-negative">{errors[f.key]}</span>}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-rule px-5 py-4">
                <p className="mr-auto text-sm text-muted">Publicar crea una versión nueva; la anterior queda registrada en la auditoría.</p>
                <button type="submit" disabled={busy !== ""} className="btn btn-primary">
                  {busy === "publish" ? "Publicando…" : "Publicar nueva versión"}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </Shell>
  );
}

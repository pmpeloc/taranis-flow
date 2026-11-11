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

const MODULES: { module: Flag["module"]; label: string }[] = [
  { module: "credit_engine", label: "Motor de crédito" },
  { module: "pdf_extraction", label: "Lectura de PDF" },
];

// Cuenta regresiva mm:ss hasta la fecha indicada.
function useCountdown(until: string | null, now: number): string | null {
  if (!until) return null;
  const left = Math.max(0, new Date(until).getTime() - now);
  const mm = String(Math.floor(left / 60000)).padStart(2, "0");
  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
  return `${mm}:${ss}`;
}

function Countdown({ until, now }: { until: string | null; now: number }) {
  const left = useCountdown(until, now);
  if (!left || now === 0) return null;
  return (
    <p className="text-sm text-amber-800">
      Vuelve sola a la versión por defecto en <span className="font-mono">{left}</span>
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
    if (!form) return;
    setMessage("");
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
    }
  }

  async function toggle(flag: Flag) {
    setMessage("");
    try {
      await apiFetch(`/governance/flags/${flag.module}`, {
        method: "POST",
        body: JSON.stringify({ enabled: !flag.enabled }),
      });
      await load();
    } catch {
      setMessage("No se pudo cambiar el interruptor.");
    }
  }

  return (
    <Shell title="Gobernanza">
      {message && <p className="mb-3 rounded border border-slate-300 bg-white p-3 text-sm">{message}</p>}

      <section className="mb-6 rounded border border-slate-200 bg-white p-4">
        <h2 className="mb-1 text-lg font-semibold">Matriz de alzada</h2>
        {rules && (
          <>
            <p className="text-sm">
              Versión activa: <strong>v{rules.version}</strong> {rules.isDefault ? "(por defecto)" : "(publicada)"}
            </p>
            {!rules.isDefault && <Countdown until={rules.revertAt} now={now} />}
          </>
        )}
        {form && (
          <form onSubmit={publish} className="mt-4 grid gap-4 sm:grid-cols-2" noValidate>
            {FIELDS.map((f) => (
              <label key={f.key} className="block text-sm">
                {f.label}
                <input
                  type="number"
                  inputMode="decimal"
                  value={form[f.key]}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  aria-invalid={Boolean(errors[f.key])}
                  className="mt-1 block w-full rounded border border-slate-300 px-3 py-2"
                />
                <span className="text-xs text-slate-500">{f.hint}</span>
                {errors[f.key] && <span className="block text-red-700">{errors[f.key]}</span>}
              </label>
            ))}
            <div className="sm:col-span-2">
              <button type="submit" className="rounded bg-[#1e3a5f] px-4 py-2 text-white">
                Publicar nueva versión
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="rounded border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-lg font-semibold">Botón de apagado</h2>
        <ul className="space-y-3">
          {MODULES.map(({ module, label }) => {
            const flag = flags.find((f) => f.module === module);
            const enabled = flag ? flag.enabled : true;
            return (
              <li key={module} className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-medium">{label}</span>{" "}
                  <span className="text-sm text-slate-600">{enabled ? "encendido" : "apagado"}</span>
                  {!enabled && <Countdown until={flag?.revertAt ?? null} now={now} />}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={label}
                  onClick={() => flag && toggle(flag)}
                  disabled={!flag}
                  className="flex h-11 w-14 items-center justify-center"
                >
                  {/* La zona táctil es de 44 px; el interruptor visible es la pista de abajo. */}
                  <span className={`relative block h-7 w-12 rounded-full transition-colors ${enabled ? "bg-emerald-600" : "bg-slate-400"}`}>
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
    </Shell>
  );
}

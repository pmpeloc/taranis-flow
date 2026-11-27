"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { apiFetch } from "@/lib/api";
import { CircuitStrip } from "@/components/CircuitStrip";

type Stage = "capture" | "credit" | "human_approval" | "billing" | "dispatch";
type Segment = "baseline" | "pilot" | "live";
type Summary = {
  segment: Segment;
  medianCreditHours: number | null;
  medianCycleBusinessDays: number | null;
  autoApprovedPct: number | null;
  stuckByStage: Record<Stage, number>;
};

const COLUMNS: { segment: Segment; title: string }[] = [
  { segment: "baseline", title: "Antes (línea base)" },
  { segment: "pilot", title: "Piloto simulado" },
  { segment: "live", title: "En vivo" },
];

const fmt = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 1 });

type MetricKey = "medianCreditHours" | "medianCycleBusinessDays" | "autoApprovedPct";

// Las tres métricas del informe, con su unidad, su meta y si "más" es mejor.
const METRICS: { key: MetricKey; label: string; unit: string; goal: string | null; max: number; higherIsBetter: boolean }[] = [
  { key: "medianCreditHours", label: "Aprobar un crédito", unit: "h", goal: "Meta: 4 h", max: 60, higherIsBetter: false },
  {
    key: "medianCycleBusinessDays",
    label: "Ciclo pedido a despacho",
    unit: "días hábiles",
    goal: "Meta: 24 h hábiles",
    max: 8,
    higherIsBetter: false,
  },
  { key: "autoApprovedPct", label: "Aprobados automáticamente", unit: "%", goal: null, max: 100, higherIsBetter: true },
];

// Barra de dato: el ancho es el valor relativo al máximo de referencia (nunca desborda).
function Bar({ value, max, live }: { value: number; max: number; live: boolean }) {
  const pct = Math.min(100, (value / max) * 100);
  return (
    <div className="mt-1.5 h-1.5 w-full rounded-full bg-rule" aria-hidden>
      <div className={`h-1.5 rounded-full ${live ? "bg-accent" : "bg-ink/70"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export default function DashboardPage() {
  const [rows, setRows] = useState<Summary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch<Summary[]>("/metrics")
      .then(setRows)
      .catch(() => setError("No se pudo cargar el tablero."));
  }, []);

  const bySegment = (seg: Segment) => rows?.find((r) => r.segment === seg);
  const live = bySegment("live");
  const base = bySegment("baseline");
  const stuck = live ? Object.values(live.stuckByStage).reduce((a, b) => a + b, 0) : 0;

  return (
    <Shell
      title="Tablero"
      subtitle="Cuánto tarda hoy el circuito frente a la línea base del informe. Datos sintéticos: las metas son objetivos, no resultados logrados."
    >
      {error && <p className="note note-error mb-4">{error}</p>}
      {!rows && !error && <div className="h-40 animate-pulse rounded-lg bg-raised" />}
      {rows && (
        <div className="space-y-6">
          {/* Las tres cifras en vivo, contra la línea base. */}
          <section aria-label="En vivo" className="grid gap-px overflow-hidden rounded-xl bg-line sm:grid-cols-3">
            {METRICS.map((m) => {
              const v = live?.[m.key] ?? null;
              const b = base?.[m.key] ?? null;
              const better = v !== null && b !== null && (m.higherIsBetter ? v > b : v < b);
              return (
                <div key={m.key} className="bg-surface p-5">
                  <p className="text-sm font-medium">{m.label}</p>
                  <p className="mt-2 text-[36px] leading-none tracking-[-0.02em]">
                    {v === null ? <span className="text-muted">—</span> : <span className="num">{fmt(v)}</span>}
                    <span className="ml-1.5 text-base text-muted">{v === null ? "sin datos" : m.unit}</span>
                  </p>
                  <p className="mt-3 text-sm text-muted">
                    {b !== null ? (
                      <>
                        Antes: <span className="num text-ink">{fmt(b)} {m.unit}</span>
                        {v !== null && (
                          <span className={`ml-2 font-medium ${better ? "text-positive" : "text-negative"}`}>
                            {better ? "mejor" : "peor"}
                          </span>
                        )}
                      </>
                    ) : (
                      "Sin línea base"
                    )}
                    {m.goal && <span className="block">{m.goal}</span>}
                  </p>
                </div>
              );
            })}
          </section>

          {/* El circuito con los pedidos trabados en cada etapa. */}
          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Pedidos trabados por etapa, en vivo</h2>
              <span className="text-sm text-muted">
                <span className="num text-ink">{stuck}</span> en total
              </span>
            </div>
            <div className="px-5 pb-5">
              <CircuitStrip counts={live?.stuckByStage} />
            </div>
          </section>

          {/* Antes, piloto y en vivo, lado a lado. */}
          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Antes, piloto y en vivo</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Mediana</th>
                    {COLUMNS.map((c) => (
                      <th key={c.segment} className="w-[22%]">
                        {c.title}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {METRICS.map((m) => (
                    <tr key={m.key}>
                      <td>
                        <span className="block font-medium">{m.label}</span>
                        {m.goal && <span className="text-xs text-muted">{m.goal}</span>}
                      </td>
                      {COLUMNS.map(({ segment }) => {
                        const v = bySegment(segment)?.[m.key] ?? null;
                        return (
                          <td key={segment}>
                            {v === null ? (
                              <span className="text-muted">—</span>
                            ) : (
                              <>
                                <span className="num">
                                  {fmt(v)} <span className="text-muted">{m.unit}</span>
                                </span>
                                <Bar value={v} max={m.max} live={segment === "live"} />
                              </>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </Shell>
  );
}

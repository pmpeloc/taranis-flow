"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { apiFetch } from "@/lib/api";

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

const STAGES: { stage: Stage; label: string }[] = [
  { stage: "capture", label: "Captura" },
  { stage: "credit", label: "Crédito" },
  { stage: "human_approval", label: "Aprobación humana" },
  { stage: "billing", label: "Facturación" },
  { stage: "dispatch", label: "Despacho" },
];

const fmt = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 1 });

// Barra simple: el ancho es el valor relativo al máximo de referencia (nunca desborda).
function Bar({ value, max }: { value: number; max: number }) {
  const pct = Math.min(100, (value / max) * 100);
  return (
    <div className="mt-1 h-2 w-full rounded bg-slate-200" aria-hidden>
      <div className="h-2 rounded bg-slate-700" style={{ width: `${pct}%` }} />
    </div>
  );
}

function Metric({
  label,
  value,
  unit,
  goal,
  max,
}: {
  label: string;
  value: number | null;
  unit: string;
  goal?: string;
  max: number;
}) {
  return (
    <div className="mb-4">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="text-2xl font-semibold">
        {value === null ? "—" : `${fmt(value)} ${unit}`}
      </p>
      {value !== null && <Bar value={value} max={max} />}
      {goal && <p className="mt-1 text-xs text-slate-600">{goal}</p>}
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

  const live = rows?.find((r) => r.segment === "live");

  return (
    <Shell title="Tablero">
      <p className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
        Datos sintéticos. Las metas son los objetivos del informe, no resultados logrados.
      </p>
      {error && <p className="mb-2 text-red-700">{error}</p>}
      {!rows && !error && <p>Cargando…</p>}
      {rows && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {COLUMNS.map(({ segment, title }) => {
              const r = rows.find((x) => x.segment === segment);
              const empty =
                !r ||
                (r.medianCreditHours === null &&
                  r.medianCycleBusinessDays === null &&
                  r.autoApprovedPct === null);
              return (
                <section key={segment} className="rounded border border-slate-200 bg-white p-4">
                  <h2 className="mb-3 font-semibold">{title}</h2>
                  {empty ? (
                    <p className="text-slate-600">Sin datos todavía</p>
                  ) : (
                    <>
                      <Metric
                        label="Aprobar un crédito (mediana)"
                        value={r.medianCreditHours}
                        unit="h"
                        goal="Meta: 4 h"
                        max={60}
                      />
                      <Metric
                        label="Ciclo pedido a despacho (mediana)"
                        value={r.medianCycleBusinessDays}
                        unit="días hábiles"
                        goal="Meta: 24 h hábiles"
                        max={8}
                      />
                      <Metric
                        label="Aprobados automáticamente"
                        value={r.autoApprovedPct}
                        unit="%"
                        max={100}
                      />
                    </>
                  )}
                </section>
              );
            })}
          </div>

          <section className="mt-4 rounded border border-slate-200 bg-white p-4">
            <h2 className="mb-3 font-semibold">Pedidos trabados por etapa (en vivo)</h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
              {STAGES.map(({ stage, label }) => (
                <li key={stage} className="rounded bg-slate-100 p-3">
                  <p className="text-sm text-slate-600">{label}</p>
                  <p className="text-2xl font-semibold">{live?.stuckByStage[stage] ?? 0}</p>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </Shell>
  );
}

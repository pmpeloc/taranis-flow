"use client";

// El circuito del pedido de Taranis Black, de la captura al cobro. Cada pantalla marca su etapa;
// el tablero le suma cuántos pedidos están trabados en cada una.
export type Stage = "capture" | "credit" | "human_approval" | "billing" | "dispatch" | "collection";

export const CIRCUIT: { stage: Stage; label: string; hint: string }[] = [
  { stage: "capture", label: "Pedido", hint: "Vendedor/a" },
  { stage: "credit", label: "Crédito", hint: "Motor de reglas" },
  { stage: "human_approval", label: "Aprobación", hint: "Analista o gerente" },
  { stage: "billing", label: "Facturación", hint: "NF-e y boletos" },
  { stage: "dispatch", label: "Despacho", hint: "Centro de distribución" },
  { stage: "collection", label: "Cobro", hint: "Conciliación" },
];

import { useEffect, useRef } from "react";

export function CircuitStrip({
  current,
  counts,
  className = "",
}: {
  current?: Stage;
  counts?: Partial<Record<Stage, number>>;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);

  // En pantallas angostas la tira se desplaza sola hasta la etapa actual.
  useEffect(() => {
    const nav = ref.current;
    const el = nav?.querySelector<HTMLElement>('[aria-current="step"]');
    if (nav && el && nav.scrollWidth > nav.clientWidth) {
      nav.scrollLeft = el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2;
    }
  }, [current]);

  return (
    <nav ref={ref} aria-label="Circuito del pedido" className={`relative overflow-x-auto ${className}`}>
      <ol className="flex min-w-max items-stretch lg:min-w-0">
        {CIRCUIT.map((s, i) => {
          const isCurrent = s.stage === current;
          const count = counts?.[s.stage];
          return (
            <li key={s.stage} className="flex flex-1 items-stretch">
              <div
                aria-current={isCurrent ? "step" : undefined}
                className={`flex min-w-[124px] flex-1 flex-col justify-center border-b-2 px-3 py-2 ${
                  isCurrent ? "border-accent bg-accent-soft/60" : "border-line"
                }`}
              >
                <span className={`text-sm ${isCurrent ? "font-semibold text-ink" : "text-ink"}`}>{s.label}</span>
                {count !== undefined ? (
                  <span className={`num text-xl ${count > 0 ? "text-ink" : "text-muted"}`}>
                    {count}
                    <span className="ml-1 text-xs text-muted">{count === 1 ? "trabado" : "trabados"}</span>
                  </span>
                ) : (
                  <span className="text-xs text-muted">{s.hint}</span>
                )}
              </div>
              {i < CIRCUIT.length - 1 && (
                <span aria-hidden className="flex items-center px-1 text-control">
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path d="M5 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

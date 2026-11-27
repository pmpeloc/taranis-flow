"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabase";

const STORAGE_KEY = "taranis-guide-collapsed";

const STEPS = [
  "Entrá como Vendedor y cargá un pedido (probá la propuesta-2.pdf: tiene una trampa).",
  "Entrá como Gerente o Analista y resolvé la bandeja.",
  "Entrá como Directora: mirá el tablero, la auditoría y probá apagar el motor.",
];

// Mensaje legible a partir del error del reinicio (el 429 trae `message`).
function resetErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    const m = (e.body as { message?: string | string[] } | null)?.message;
    if (m) return Array.isArray(m) ? m.join(" ") : m;
    return `No se pudo restablecer la demo (error ${e.status}).`;
  }
  return "No se pudo restablecer la demo.";
}

// Guía plegable del recorrido de la demo, con el botón para restablecerla.
// Recuerda en localStorage si el usuario la plegó. `compact` es la versión de la barra lateral.
export function Guide({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    try {
      // Leer localStorage en el montaje evita el desajuste de hidratación del render del servidor.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem(STORAGE_KEY) === "1") setOpen(false);
    } catch {
      // Sin acceso a localStorage: queda desplegada.
    }
  }, []);

  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "0" : "1");
    } catch {
      // Se ignora: solo se pierde la preferencia.
    }
  }

  async function reset() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await apiFetch("/demo/reset", { method: "POST" });
      setMessage({ ok: true, text: "Demo restablecida. Volvemos al ingreso…" });
      // La sesión pudo quedar apuntando a datos que ya no existen: se cierra y se vuelve al ingreso.
      await supabase().auth.signOut().catch(() => {});
      setTimeout(() => {
        router.replace("/ingresar");
        router.refresh();
        setBusy(false);
      }, 1200);
    } catch (e) {
      setMessage({ ok: false, text: resetErrorText(e) });
      setBusy(false);
    }
  }

  const chevron = (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden
      className={`shrink-0 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
    >
      <path d="M5 3l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );

  return (
    <section
      aria-label="Guía de recorrido"
      className={compact ? "rounded-lg bg-surface/70 p-2" : "rounded-xl bg-raised p-5"}
    >
      <div className={`flex flex-wrap items-center justify-between gap-2 ${compact ? "" : "sm:flex-nowrap"}`}>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={compact ? "guide-steps-side" : "guide-steps"}
          className={`flex min-h-11 items-center gap-2 rounded-md px-1 text-left font-semibold ${compact ? "text-sm" : "text-base"}`}
        >
          {chevron}
          Guía de recorrido
        </button>
        {!compact && (
          <button type="button" onClick={reset} disabled={busy} className="btn btn-secondary">
            {busy ? "Restableciendo…" : "Restablecer demo"}
          </button>
        )}
      </div>
      {open && (
        <div id={compact ? "guide-steps-side" : "guide-steps"} className={compact ? "px-1 pb-1" : "mt-3"}>
          <ol className={`list-decimal space-y-2 pl-5 marker:text-muted ${compact ? "text-xs leading-relaxed" : "text-[15px]"}`}>
            {STEPS.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <p className={`text-muted ${compact ? "mt-2 text-xs" : "mt-3 text-sm"}`}>
            Los PDF de ejemplo (propuesta-1, 2 y 3) están en la pantalla de alta de pedido; sus resultados están
            guardados, así que funcionan aunque el módulo de lectura de PDF esté apagado.
          </p>
        </div>
      )}
      {compact && (
        <button type="button" onClick={reset} disabled={busy} className="btn btn-secondary mt-2 w-full">
          {busy ? "Restableciendo…" : "Restablecer demo"}
        </button>
      )}
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`note mt-3 ${message.ok ? "note-success" : "note-error"}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}

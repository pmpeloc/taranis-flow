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
// Recuerda en localStorage si el usuario la plegó.
export function Guide() {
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

  return (
    <section aria-label="Guía de recorrido" className="mb-4 rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls="guide-steps"
          className="min-h-11 rounded px-1 text-left font-semibold text-sky-900"
        >
          {open ? "▾" : "▸"} Guía de recorrido
        </button>
        <button
          type="button"
          onClick={reset}
          disabled={busy}
          className="min-h-11 rounded border border-sky-700 bg-white px-4 text-sky-900 disabled:opacity-60"
        >
          {busy ? "Restableciendo…" : "Restablecer demo"}
        </button>
      </div>
      {open && (
        <div id="guide-steps" className="mt-2">
          <ol className="list-decimal space-y-1 pl-5">
            {STEPS.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <p className="mt-2 text-slate-700">
            Los PDF de ejemplo (propuesta-1, 2 y 3) funcionan aunque el módulo de lectura de PDF esté apagado: sus resultados
            están guardados.
          </p>
        </div>
      )}
      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={`mt-2 rounded border p-2 ${message.ok ? "border-green-300 bg-green-50 text-green-900" : "border-red-300 bg-red-50 text-red-800"}`}
        >
          {message.text}
        </p>
      )}
    </section>
  );
}

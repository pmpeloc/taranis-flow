"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CircuitStrip } from "@/components/CircuitStrip";
import { Footer } from "@/components/Footer";
import { Guide } from "@/components/Guide";
import { Wordmark } from "@/components/Wordmark";
import { DEMO_USERS, ROLE_HOME, Role } from "@/lib/demo-users";
import { supabase } from "@/lib/supabase";

// Qué hace cada rol dentro del circuito (lo que el juez va a poder probar al entrar).
const ROLE_JOB: Record<Role, string> = {
  seller: "Carga pedidos con el formulario o desde una propuesta en PDF que lee la IA.",
  analyst: "Resuelve la bandeja de crédito y concilia los pagos del extracto bancario.",
  manager: "Decide los pedidos grandes y los precios fuera de tabla, con justificación.",
  warehouse: "Despacha los pedidos ya facturados y liberados.",
  director: "Mira el tablero, publica la matriz de crédito y puede apagar el motor.",
};

export default function LoginPage() {
  const router = useRouter();
  const [busy, setBusy] = useState<Role | null>(null);
  const [error, setError] = useState("");

  // Con cacheComponents, Next oculta esta página con <Activity> en vez de desmontarla y conserva el estado: al
  // volver (Salir, sesión vencida, API caída) quedaba «Entrando…» y todos los botones deshabilitados. La limpieza
  // corre cada vez que la página se oculta.
  useEffect(() => () => setBusy(null), []);

  async function enter(user: (typeof DEMO_USERS)[number]) {
    setBusy(user.role);
    setError("");
    try {
      const { error: authError } = await supabase().auth.signInWithPassword({
        email: user.email,
        password: user.password,
      });
      if (authError) throw authError;
      router.push(ROLE_HOME[user.role]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo ingresar");
      setBusy(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-frame text-ink">
      <header className="mx-auto flex h-16 w-full max-w-[1200px] items-center px-4 sm:px-8">
        <Wordmark />
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 pb-12 sm:px-8">
        <section className="pt-6 sm:pt-10">
          <h1 className="text-3xl font-semibold tracking-[-0.02em] sm:text-[44px] sm:leading-[1.05]">
            Taranis Flow
          </h1>
          <p className="mt-4 max-w-[62ch] text-lg text-ink">
            El circuito de pedidos B2B de Taranis Black, de la carga al cobro. Un motor de reglas resuelve los casos
            claros en minutos; las excepciones las decide una persona y todo queda en una auditoría que nadie puede
            borrar.
          </p>
          <CircuitStrip className="mt-8" />
        </section>

        <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="space-y-4 lg:order-2">
            <div className="rounded-xl bg-surface p-2 sm:p-3">
              <h2 className="px-3 pb-2 pt-2 text-base font-semibold">Elegí un rol para entrar</h2>
              <p className="px-3 pb-3 text-sm text-muted">
                Las credenciales son de demo y están a la vista. Contraseña de todos los roles:{" "}
                <span className="whitespace-nowrap font-mono text-ink">{DEMO_USERS[0].password}</span>
              </p>
              {error && (
                <p role="alert" className="note note-error mx-3 mb-3">
                  {error}
                </p>
              )}
              <ul>
                {DEMO_USERS.map((u) => (
                  <li
                    key={u.role}
                    className="flex flex-col gap-3 rounded-lg px-3 py-4 transition-colors hover:bg-raised sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-semibold">{u.label}</h3>
                      <p className="mt-0.5 text-sm text-muted">{ROLE_JOB[u.role]}</p>
                      <p className="mt-1 break-all font-mono text-xs text-muted">{u.email}</p>
                    </div>
                    <button
                      data-role={u.role}
                      disabled={busy !== null}
                      onClick={() => enter(u)}
                      aria-label={`Entrar como ${u.label}`}
                      className="btn btn-primary w-full shrink-0 sm:w-auto"
                    >
                      {busy === u.role ? "Entrando…" : "Entrar"}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="space-y-4 lg:order-1">
            <Guide />
            <p className="note note-warning">
              Demo compartida: lo que cambies lo ven otros jueces. Se restablece sola cada día y con el botón
              «Restablecer demo».
            </p>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-line">
              <div className="bg-frame p-4">
                <dt className="text-sm text-muted">Aprobación de crédito</dt>
                <dd className="mt-1 text-2xl">48 h</dd>
                <dd className="text-sm text-muted">Meta: 4 h</dd>
              </div>
              <div className="bg-frame p-4">
                <dt className="text-sm text-muted">Ciclo pedido a despacho</dt>
                <dd className="mt-1 text-2xl">+5 días</dd>
                <dd className="text-sm text-muted">Meta: 24 h</dd>
              </div>
            </dl>
            <p className="text-xs text-muted">Línea base y metas del informe del challenge, no resultados logrados.</p>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

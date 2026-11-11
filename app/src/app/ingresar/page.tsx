"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Guide } from "@/components/Guide";
import { DEMO_USERS, ROLE_HOME, Role } from "@/lib/demo-users";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const [busy, setBusy] = useState<Role | null>(null);
  const [error, setError] = useState("");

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
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        <h1 className="mb-4 text-3xl font-semibold">Taranis Flow</h1>
        <Guide />
        <p className="mt-2 text-slate-700">
          Elegí un rol para recorrer el sistema. Las credenciales son de demo y están a la vista.
        </p>
        <p className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          Demo compartida: lo que cambies lo ven otros jueces; se restablece sola cada día y con el botón.
        </p>
        {error && (
          <p role="alert" className="mt-3 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </p>
        )}
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {DEMO_USERS.map((u) => (
            <li key={u.role} className="rounded-lg border border-slate-200 bg-white p-4">
              <h2 className="font-semibold">{u.label}</h2>
              <dl className="mt-2 text-sm break-all">
                <dt className="text-slate-500">Correo</dt>
                <dd>{u.email}</dd>
                <dt className="mt-1 text-slate-500">Contraseña</dt>
                <dd>{u.password}</dd>
              </dl>
              <button
                data-role={u.role}
                disabled={busy !== null}
                onClick={() => enter(u)}
                className="mt-3 w-full rounded bg-[#1e3a5f] px-3 py-2 text-white disabled:opacity-60"
              >
                Entrar como {u.label}
              </button>
            </li>
          ))}
        </ul>
      </main>
      <Footer />
    </div>
  );
}

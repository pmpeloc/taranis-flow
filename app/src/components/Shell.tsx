"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Footer } from "./Footer";
import { Guide } from "./Guide";
import { ROLE_NAV, Role } from "@/lib/demo-users";
import { apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabase";

type Me = { id: string; role: Role; name: string };

// Marco común de las pantallas internas: lee la sesión, pide el rol real a /me,
// arma la navegación según ese rol y redirige a /ingresar si no hay sesión.
export function Shell({ title, children }: { title: string; children?: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data } = await supabase().auth.getSession();
        if (!data.session) return router.replace("/ingresar");
        const user = await apiFetch<Me>("/me");
        if (active) setMe(user);
      } catch {
        if (active) router.replace("/ingresar");
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  async function logout() {
    await supabase().auth.signOut();
    router.push("/ingresar");
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#1e3a5f] px-4 py-3 text-white">
        <span className="font-semibold">Taranis Flow</span>
        <nav className="flex flex-wrap items-center gap-4 text-sm">
          {me &&
            ROLE_NAV[me.role].map((item) => (
              <Link key={item.href} href={item.href} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">
                {item.label}
              </Link>
            ))}
          <button onClick={logout} className="rounded border border-white/60 px-3 py-1">
            Salir
          </button>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        <Guide />
        <h1 className="mb-4 text-2xl font-semibold">{title}</h1>
        {me ? children : <p className="text-slate-500">Cargando…</p>}
      </main>
      <Footer />
    </div>
  );
}

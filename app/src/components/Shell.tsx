"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Footer } from "./Footer";
import { ROLE_NAV, Role } from "@/lib/demo-users";
import { supabase } from "@/lib/supabase";

// Marco común de las pantallas internas: navegación según el rol, salida y pie.
export function Shell({ role, title, children }: { role: Role; title: string; children?: React.ReactNode }) {
  const router = useRouter();

  async function logout() {
    await supabase().auth.signOut();
    router.push("/ingresar");
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#1e3a5f] px-4 py-3 text-white">
        <span className="font-semibold">Taranis Flow</span>
        <nav className="flex flex-wrap items-center gap-4 text-sm">
          {ROLE_NAV[role].map((item) => (
            <Link key={item.href} href={item.href} className="underline-offset-4 hover:underline">
              {item.label}
            </Link>
          ))}
          <button onClick={logout} className="rounded border border-white/60 px-3 py-1">
            Salir
          </button>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        <h1 className="mb-4 text-2xl font-semibold">{title}</h1>
        {children}
      </main>
      <Footer />
    </div>
  );
}

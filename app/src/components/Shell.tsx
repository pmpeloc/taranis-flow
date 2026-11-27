"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Footer } from "./Footer";
import { Guide } from "./Guide";
import { CircuitStrip, Stage } from "./CircuitStrip";
import { Wordmark } from "./Wordmark";
import { DEMO_USERS, ROLE_NAV, Role } from "@/lib/demo-users";
import { apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabase";

type Me = { id: string; role: Role; name: string };

const ROLE_LABEL = Object.fromEntries(DEMO_USERS.map((u) => [u.role, u.label])) as Record<Role, string>;

// Marco común de las pantallas internas: lee la sesión, pide el rol real a /me,
// arma la navegación según ese rol y redirige a /ingresar si no hay sesión.
// Desktop: marco piedra en L (barra lateral) y la hoja blanca. Celular: barra superior y menú desplegable.
export function Shell({
  title,
  subtitle,
  stage,
  actions,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  stage?: Stage;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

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

  // Al navegar se cierra el menú del celular.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMenuOpen(false), [pathname]);

  async function logout() {
    setLeaving(true);
    await supabase().auth.signOut();
    router.push("/ingresar");
  }

  const nav = me ? ROLE_NAV[me.role] : [];

  const sideContent = (
    <>
      <nav aria-label="Secciones" className="flex flex-col gap-0.5">
        {nav.map((item) => {
          const current = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={current ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-md px-3 text-[15px] transition-colors ${
                current ? "bg-frame-active font-semibold text-ink" : "text-muted hover:bg-frame-active/60 hover:text-ink"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-6">
        <Guide compact />
      </div>
      <div className="mt-auto pt-6">
        {me && (
          <div className="px-3">
            <p className="text-xs text-muted">Sesión de demo</p>
            <p className="text-sm font-semibold">{ROLE_LABEL[me.role]}</p>
          </div>
        )}
        <button onClick={logout} disabled={leaving} className="btn btn-secondary mt-3 w-full">
          {leaving ? "Saliendo…" : "Salir"}
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-frame text-ink lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
      {/* Barra lateral (desktop). */}
      <aside className="sticky top-0 hidden h-screen flex-col overflow-y-auto px-3 pb-4 pt-4 lg:flex">
        <Link href={nav[0]?.href ?? "/ingresar"} className="mb-6 flex min-h-11 items-center px-3">
          <Wordmark />
        </Link>
        {sideContent}
      </aside>

      {/* Barra superior (celular y tablet). */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-frame px-4 lg:hidden">
        <Wordmark />
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          className="btn btn-secondary"
        >
          {menuOpen ? "Cerrar" : "Menú"}
        </button>
      </header>
      {menuOpen && (
        <div id="mobile-menu" className="sticky top-14 z-20 flex max-h-[calc(100vh-3.5rem)] flex-col overflow-y-auto bg-frame px-3 pb-4 lg:hidden">
          {sideContent}
        </div>
      )}

      {/* La hoja de trabajo. */}
      <div className="flex min-h-[calc(100vh-3.5rem)] flex-col lg:min-h-screen lg:py-2 lg:pr-2">
        <div className="flex flex-1 flex-col bg-surface lg:rounded-2xl lg:border lg:border-line">
          <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 pb-10 pt-6 sm:px-8 lg:pt-8">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-[-0.01em] sm:text-2xl">{title}</h1>
                {subtitle && <p className="mt-1 max-w-[70ch] text-[15px] text-muted">{subtitle}</p>}
              </div>
              {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
            </div>
            {stage && <CircuitStrip current={stage} className="mb-6" />}
            {me ? children : <Loading />}
          </main>
          <Footer />
        </div>
      </div>
    </div>
  );
}

// Esqueleto mientras se verifica la sesión.
function Loading() {
  return (
    <div aria-busy className="space-y-3">
      <p className="sr-only">Cargando…</p>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-16 animate-pulse rounded-lg bg-raised" />
      ))}
    </div>
  );
}

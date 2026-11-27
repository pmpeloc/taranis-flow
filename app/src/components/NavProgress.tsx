"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

// Barra fina arriba de todo: aparece apenas se toca un link interno o hay llamadas a la API en curso,
// para que ningún clic quede "muerto" mientras carga la vista.
export function NavProgress() {
  const pathname = usePathname();
  const [navigating, setNavigating] = useState(false);
  const [pending, setPending] = useState(0);

  // Al cambiar de ruta termina la navegación.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setNavigating(false), [pathname]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as HTMLElement).closest("a");
      if (!a || a.target === "_blank") return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      setNavigating(true);
    }
    function onBusy(e: Event) {
      setPending((n) => Math.max(0, n + (e as CustomEvent<number>).detail));
    }
    document.addEventListener("click", onClick);
    window.addEventListener("taranis:busy", onBusy);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("taranis:busy", onBusy);
    };
  }, []);

  const active = navigating || pending > 0;
  return (
    <div
      aria-hidden
      data-testid="nav-progress"
      data-active={active ? "true" : "false"}
      className={`pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] overflow-hidden transition-opacity duration-150 ${active ? "opacity-100" : "opacity-0"}`}
    >
      <div className="h-full w-2/5 bg-accent" style={{ animation: "nav-progress 1s ease-in-out infinite" }} />
    </div>
  );
}

import { supabase } from "./supabase";

// Error de la API con el estado HTTP y el cuerpo (p. ej. el mapa de errores por campo).
export class ApiError extends Error {
  constructor(
    public status: number,
    public body: unknown,
    path: string,
  ) {
    super(`Error ${status} en ${path}`);
  }
}

// Avisa a la barra de progreso global cuántas llamadas hay en curso.
function signal(delta: 1 | -1) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("taranis:busy", { detail: delta }));
}

// Llama a la API agregando el JWT de la sesión actual.
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  signal(1);
  try {
    return await request<T>(path, init);
  } finally {
    signal(-1);
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const base = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
  const { data } = await supabase().auth.getSession();
  const headers = new Headers(init.headers);
  if (data.session) headers.set("Authorization", `Bearer ${data.session.access_token}`);
  // Con FormData el navegador pone el Content-Type (con el boundary).
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(`${base}${path}`, { ...init, headers });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null), path);
  return (await res.json()) as T;
}

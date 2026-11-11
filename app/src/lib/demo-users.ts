export type Role = "seller" | "analyst" | "manager" | "warehouse" | "director";

export const DEMO_PASSWORD = "Taranis-2026";

export const DEMO_USERS: {
  role: Role;
  email: string;
  password: string;
  label: string;
}[] = [
  { role: "seller", email: "vendedor@taranis.demo", password: DEMO_PASSWORD, label: "Vendedor/a B2B" },
  { role: "analyst", email: "analista@taranis.demo", password: DEMO_PASSWORD, label: "Analista financiero" },
  { role: "manager", email: "gerente@taranis.demo", password: DEMO_PASSWORD, label: "Gerente financiero" },
  { role: "warehouse", email: "cd@taranis.demo", password: DEMO_PASSWORD, label: "Centro de distribución" },
  { role: "director", email: "directora@taranis.demo", password: DEMO_PASSWORD, label: "Directora / Comité de IA" },
];

// Home de cada rol tras ingresar.
export const ROLE_HOME: Record<Role, string> = {
  seller: "/pedidos",
  analyst: "/bandeja",
  manager: "/bandeja",
  warehouse: "/despacho",
  director: "/tablero",
};

export const ROLE_NAV: Record<Role, { href: string; label: string }[]> = {
  seller: [{ href: "/pedidos", label: "Pedidos" }],
  analyst: [
    { href: "/bandeja", label: "Bandeja" },
    { href: "/conciliacion", label: "Conciliación" },
    { href: "/auditoria", label: "Auditoría" },
  ],
  manager: [{ href: "/bandeja", label: "Bandeja" }],
  warehouse: [{ href: "/despacho", label: "Despacho" }],
  director: [
    { href: "/conciliacion", label: "Conciliación" },
    { href: "/tablero", label: "Tablero" },
    { href: "/gobernanza", label: "Gobernanza" },
    { href: "/auditoria", label: "Auditoría" },
  ],
};

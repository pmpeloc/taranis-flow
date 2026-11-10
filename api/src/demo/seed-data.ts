import { Role } from '../common/roles.decorator';

// Usuarios de demo: contraseña común y visible en pantalla (es un prototipo).
export const DEMO_PASSWORD = 'Taranis-2026';

export const DEMO_USERS: {
  role: Role;
  email: string;
  password: string;
  label: string;
}[] = [
  {
    role: 'seller',
    email: 'vendedor@taranis.demo',
    password: DEMO_PASSWORD,
    label: 'Vendedor/a B2B',
  },
  {
    role: 'analyst',
    email: 'analista@taranis.demo',
    password: DEMO_PASSWORD,
    label: 'Analista financiero',
  },
  {
    role: 'manager',
    email: 'gerente@taranis.demo',
    password: DEMO_PASSWORD,
    label: 'Gerente financiero',
  },
  {
    role: 'warehouse',
    email: 'cd@taranis.demo',
    password: DEMO_PASSWORD,
    label: 'Centro de distribución',
  },
  {
    role: 'director',
    email: 'directora@taranis.demo',
    password: DEMO_PASSWORD,
    label: 'Directora / Comité de IA',
  },
];

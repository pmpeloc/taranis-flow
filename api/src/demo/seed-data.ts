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

// ---------------------------------------------------------------------------
// Datos fijos del seed (kit de datos sintéticos). Precios en USD.
// ---------------------------------------------------------------------------

export interface SeedProduct {
  code: string;
  name: string;
  line: string;
  variant: string | null;
  unit_price: number;
}

// Catálogo 01: las ErgoPro tienen variantes de color como productos distintos.
export const SEED_PRODUCTS: SeedProduct[] = [
  ...[
    ['EXE', 'Executive', 3490],
    ['SPE', 'Specialist', 2490],
    ['COR', 'Core', 1890],
  ].flatMap(([short, model, price]) =>
    [
      ['NEG', 'negro'],
      ['GRI', 'gris'],
    ].map(([colorCode, color]) => ({
      code: `ERGO-${short}-${colorCode}`,
      name: `ErgoPro ${model} ${color}`,
      line: 'ErgoPro',
      variant: color,
      unit_price: price as number,
    })),
  ),
  {
    code: 'DESK-D160',
    name: 'SmartDesk Pro Dual 160',
    line: 'SmartDesk',
    variant: null,
    unit_price: 4800,
  },
  {
    code: 'DESK-S140',
    name: 'SmartDesk Pro Studio 140',
    line: 'SmartDesk',
    variant: null,
    unit_price: 3600,
  },
  {
    code: 'DESK-C120',
    name: 'SmartDesk Pro Compact 120',
    line: 'SmartDesk',
    variant: null,
    unit_price: 2700,
  },
  {
    code: 'SIL-QUAD',
    name: 'Silence Quad',
    line: 'Silence',
    variant: null,
    unit_price: 28000,
  },
  {
    code: 'SIL-DUO',
    name: 'Silence Duo',
    line: 'Silence',
    variant: null,
    unit_price: 21000,
  },
  {
    code: 'SIL-SOLO',
    name: 'Silence Solo',
    line: 'Silence',
    variant: null,
    unit_price: 14500,
  },
];

export interface SeedClient {
  name: string;
  region: 'Sur' | 'Sudeste' | 'Centro-Oeste' | 'Nordeste' | 'Norte';
  city: string;
  is_capital: boolean;
  cnpj_age_years: number;
  score: number;
  open_debt: number;
}

// Los 20 prospectos B2B (empresas sintéticas brasileñas). Score, antigüedad y deuda
// repartidos para que, con la matriz por defecto, haya aprobación automática,
// derivación al analista y derivación al gerente.
export const SEED_CLIENTS: SeedClient[] = [
  {
    name: 'FinCloud Soluções',
    region: 'Sudeste',
    city: 'São Paulo',
    is_capital: true,
    cnpj_age_years: 12,
    score: 920,
    open_debt: 0,
  },
  {
    name: 'LogiMax Transportes',
    region: 'Sur',
    city: 'Curitiba',
    is_capital: true,
    cnpj_age_years: 8,
    score: 850,
    open_debt: 0,
  },
  {
    name: 'Studio Alfa Arquitetura',
    region: 'Sur',
    city: 'Joinville',
    is_capital: false,
    cnpj_age_years: 5,
    score: 780,
    open_debt: 0,
  },
  {
    name: 'Vanguarda Softwares',
    region: 'Sudeste',
    city: 'Belo Horizonte',
    is_capital: true,
    cnpj_age_years: 6,
    score: 720,
    open_debt: 0,
  },
  {
    name: 'BioSaúde Diagnósticos',
    region: 'Sudeste',
    city: 'Campinas',
    is_capital: false,
    cnpj_age_years: 15,
    score: 880,
    open_debt: 0,
  },
  {
    name: 'InovaPay Meios de Pagamento',
    region: 'Sudeste',
    city: 'Rio de Janeiro',
    is_capital: true,
    cnpj_age_years: 1.5,
    score: 690,
    open_debt: 0,
  },
  {
    name: 'Rede Orion Educação',
    region: 'Centro-Oeste',
    city: 'Goiânia',
    is_capital: true,
    cnpj_age_years: 9,
    score: 760,
    open_debt: 0,
  },
  {
    name: 'Nexo Consultoria Estratégica',
    region: 'Sur',
    city: 'Porto Alegre',
    is_capital: true,
    cnpj_age_years: 3,
    score: 640,
    open_debt: 12000,
  },
  {
    name: 'Atlas Manufatura Inteligente',
    region: 'Sur',
    city: 'Blumenau',
    is_capital: false,
    cnpj_age_years: 20,
    score: 810,
    open_debt: 0,
  },
  {
    name: 'Solaris Energia Sustentável',
    region: 'Nordeste',
    city: 'Salvador',
    is_capital: true,
    cnpj_age_years: 4,
    score: 670,
    open_debt: 0,
  },
  {
    name: 'Apex Capital Gestão',
    region: 'Sudeste',
    city: 'Vitória',
    is_capital: true,
    cnpj_age_years: 7,
    score: 740,
    open_debt: 5000,
  },
  {
    name: 'Hub Criativo Comunicação',
    region: 'Nordeste',
    city: 'Recife',
    is_capital: true,
    cnpj_age_years: 0.8,
    score: 480,
    open_debt: 0,
  },
  {
    name: 'MetaData Ciência de Dados',
    region: 'Sudeste',
    city: 'Uberlândia',
    is_capital: false,
    cnpj_age_years: 2.5,
    score: 710,
    open_debt: 0,
  },
  {
    name: 'OmniVarejo Soluções Digitais',
    region: 'Centro-Oeste',
    city: 'Brasília',
    is_capital: true,
    cnpj_age_years: 11,
    score: 900,
    open_debt: 0,
  },
  {
    name: 'Prisma Sociedade de Advogados',
    region: 'Norte',
    city: 'Manaus',
    is_capital: true,
    cnpj_age_years: 14,
    score: 690,
    open_debt: 0,
  },
  {
    name: 'Delta Cadeia de Suprimentos',
    region: 'Nordeste',
    city: 'Fortaleza',
    is_capital: true,
    cnpj_age_years: 6,
    score: 580,
    open_debt: 8000,
  },
  {
    name: 'Prime Health Operadora',
    region: 'Norte',
    city: 'Belém',
    is_capital: true,
    cnpj_age_years: 10,
    score: 730,
    open_debt: 0,
  },
  {
    name: 'Aurora Cosméticos Naturais',
    region: 'Sur',
    city: 'Florianópolis',
    is_capital: true,
    cnpj_age_years: 2,
    score: 760,
    open_debt: 0,
  },
  {
    name: 'Zenith Seguradora Global',
    region: 'Sudeste',
    city: 'São Paulo',
    is_capital: true,
    cnpj_age_years: 25,
    score: 980,
    open_debt: 0,
  },
  {
    name: 'NeoOffice Hub de Coworking',
    region: 'Centro-Oeste',
    city: 'Campo Grande',
    is_capital: true,
    cnpj_age_years: 1,
    score: 350,
    open_debt: 25000,
  },
];

// Umbrales de la matriz de alzada por defecto (versión 1, publicada, is_default).
export const DEFAULT_THRESHOLDS = {
  auto_max_amount: 50000,
  auto_min_score: 700,
  auto_min_cnpj_age_years: 2,
  auto_max_open_debt: 0,
  analyst_max_amount: 150000,
  analyst_min_score: 600,
};

// Módulos con botón de apagado; ambos encendidos por defecto.
export const SEED_FLAG_MODULES = ['credit_engine', 'pdf_extraction'];

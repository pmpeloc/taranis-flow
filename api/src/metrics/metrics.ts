export type Stage = 'capture' | 'credit' | 'human_approval' | 'billing' | 'dispatch';
export type Segment = 'baseline' | 'pilot' | 'live';

export const STAGE_ORDER: Stage[] = ['capture', 'credit', 'human_approval', 'billing', 'dispatch'];

export interface OrderWithStages {
  simulated: boolean;
  pilot: boolean;
  // Resultado de la decisión de crédito (auto_approved | analyst | manager), si hay.
  outcome: string | null;
  stages: { stage: Stage; entered_at: string; left_at: string | null }[];
}

export interface SegmentSummary {
  segment: Segment;
  medianCreditHours: number | null;
  medianCycleBusinessDays: number | null;
  autoApprovedPct: number | null;
  stuckByStage: Record<Stage, number>;
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Días hábiles (lunes a viernes) transcurridos entre dos instantes, fraccionarios; días en UTC.
export function businessDaysBetween(from: Date, to: Date): number {
  const end = to.getTime();
  let t = from.getTime();
  let total = 0;
  while (t < end) {
    const dayStart = Math.floor(t / DAY) * DAY;
    const next = Math.min(dayStart + DAY, end);
    const weekday = new Date(dayStart).getUTCDay();
    if (weekday !== 0 && weekday !== 6) total += (next - t) / DAY;
    t = next;
  }
  return total;
}

export function segmentOf(o: { simulated: boolean; pilot: boolean }): Segment {
  if (!o.simulated) return 'live';
  return o.pilot ? 'pilot' : 'baseline';
}

// Horas desde el inicio de crédito hasta el fin de la aprobación humana (o del crédito si fue
// autoaprobado). Null si el pedido aún no terminó esa parte.
function creditHours(o: OrderWithStages): number | null {
  const credit = o.stages.find((s) => s.stage === 'credit');
  if (!credit || !credit.left_at) return null;
  const human = o.stages.find((s) => s.stage === 'human_approval');
  let end: string | null;
  if (human) end = human.left_at;
  else if (o.outcome === 'analyst' || o.outcome === 'manager') return null;
  else end = credit.left_at;
  if (!end) return null;
  return (Date.parse(end) - Date.parse(credit.entered_at)) / HOUR;
}

// Días hábiles de captura a fin de despacho; solo pedidos despachados.
function cycleDays(o: OrderWithStages): number | null {
  const capture = o.stages.find((s) => s.stage === 'capture');
  const dispatch = o.stages.find((s) => s.stage === 'dispatch');
  if (!capture || !dispatch?.left_at) return null;
  return businessDaysBetween(new Date(capture.entered_at), new Date(dispatch.left_at));
}

export function summarize(orders: OrderWithStages[], now: Date): SegmentSummary[] {
  const segments: Segment[] = ['baseline', 'pilot', 'live'];
  return segments.map((segment) => {
    const group = orders.filter((o) => segmentOf(o) === segment);
    const stuckByStage = Object.fromEntries(STAGE_ORDER.map((s) => [s, 0])) as Record<Stage, number>;
    for (const o of group)
      for (const s of o.stages)
        if (!s.left_at && Date.parse(s.entered_at) <= now.getTime()) stuckByStage[s.stage]++;
    const credit = group.map(creditHours).filter((v): v is number => v !== null);
    const cycle = group.map(cycleDays).filter((v): v is number => v !== null);
    const decided = group.filter((o) => o.outcome);
    return {
      segment,
      medianCreditHours: median(credit),
      medianCycleBusinessDays: median(cycle),
      autoApprovedPct: decided.length
        ? (decided.filter((o) => o.outcome === 'auto_approved').length / decided.length) * 100
        : null,
      stuckByStage,
    };
  });
}

import { businessDaysBetween, median, summarize, OrderWithStages } from './metrics';

const H = 3600_000;
const T0 = Date.parse('2026-11-02T08:00:00Z'); // lunes
const iso = (ms: number) => new Date(ms).toISOString();

// Arma un pedido con duraciones en horas por etapa (secuenciales desde `start`).
function order(
  o: Partial<OrderWithStages> & { start?: number; d?: Partial<Record<string, number>>; open?: string },
): OrderWithStages {
  let t = o.start ?? T0;
  const stages: OrderWithStages['stages'] = [];
  for (const stage of ['capture', 'credit', 'human_approval', 'billing', 'dispatch'] as const) {
    if (stage === o.open) {
      stages.push({ stage, entered_at: iso(t), left_at: null });
      break;
    }
    const h = o.d?.[stage];
    if (h === undefined) continue;
    stages.push({ stage, entered_at: iso(t), left_at: iso(t + h * H) });
    t += h * H;
  }
  return {
    simulated: o.simulated ?? true,
    pilot: o.pilot ?? false,
    outcome: o.outcome ?? null,
    stages,
  };
}

const seg = (rows: ReturnType<typeof summarize>, s: string) => rows.find((r) => r.segment === s)!;
const NOW = new Date(T0 + 1000 * H);

describe('median', () => {
  it('cantidad impar', () => expect(median([5, 1, 3])).toBe(3));
  it('cantidad par promedia los dos centrales', () => expect(median([4, 1, 2, 3])).toBe(2.5));
  it('vacío devuelve null', () => expect(median([])).toBeNull());
});

describe('businessDaysBetween', () => {
  it('dentro de un día hábil', () =>
    expect(businessDaysBetween(new Date(T0), new Date(T0 + 12 * H))).toBeCloseTo(0.5));
  it('salta el fin de semana de viernes a lunes', () => {
    const fri = Date.parse('2026-11-06T18:00:00Z');
    const mon = Date.parse('2026-11-09T06:00:00Z');
    expect(businessDaysBetween(new Date(fri), new Date(mon))).toBeCloseTo(0.5);
  });
  it('una semana completa son 5 días hábiles', () =>
    expect(businessDaysBetween(new Date(T0 - 8 * H), new Date(T0 - 8 * H + 7 * 24 * H))).toBeCloseTo(5));
});

describe('summarize', () => {
  it('segmenta baseline, pilot y live', () => {
    const rows = summarize(
      [
        order({ simulated: true, pilot: false, d: { credit: 10, human_approval: 10 } }),
        order({ simulated: true, pilot: true, d: { credit: 2, human_approval: 2 } }),
        order({ simulated: false, pilot: false, d: { credit: 1, human_approval: 1 } }),
      ],
      NOW,
    );
    expect(seg(rows, 'baseline').medianCreditHours).toBe(20);
    expect(seg(rows, 'pilot').medianCreditHours).toBe(4);
    expect(seg(rows, 'live').medianCreditHours).toBe(2);
  });

  it('mediana de horas de crédito (crédito + aprobación humana), par e impar', () => {
    const odd = summarize(
      [10, 30, 20].map((h) => order({ d: { credit: 1, human_approval: h - 1 } })),
      NOW,
    );
    expect(seg(odd, 'baseline').medianCreditHours).toBe(20);
    const even = summarize(
      [10, 20, 30, 40].map((h) => order({ d: { credit: 1, human_approval: h - 1 } })),
      NOW,
    );
    expect(seg(even, 'baseline').medianCreditHours).toBe(25);
  });

  it('un pedido autoaprobado cuenta solo la etapa de crédito', () => {
    const rows = summarize([order({ outcome: 'auto_approved', d: { credit: 0.5 } })], NOW);
    expect(seg(rows, 'baseline').medianCreditHours).toBe(0.5);
  });

  it('ciclo en días hábiles: solo despachados, de captura a fin de despacho', () => {
    const rows = summarize(
      [
        order({ d: { capture: 1, credit: 1, human_approval: 10, billing: 1, dispatch: 1 } }),
        order({ d: { capture: 1, credit: 1 }, open: 'human_approval' }), // no despachado
      ],
      NOW,
    );
    expect(seg(rows, 'baseline').medianCycleBusinessDays).toBeCloseTo(14 / 24);
  });

  it('el ciclo salta el fin de semana', () => {
    const fri = Date.parse('2026-11-06T18:00:00Z');
    const rows = summarize(
      [order({ start: fri, d: { capture: 1, credit: 1, human_approval: 1, billing: 1, dispatch: 58 } })],
      NOW,
    );
    // viernes 18:00 -> lunes 08:00 = 6 h del viernes + 8 h del lunes = 14 h
    expect(seg(rows, 'baseline').medianCycleBusinessDays).toBeCloseTo(14 / 24);
  });

  it('pedidos pendientes quedan fuera de las medianas y cuentan en stuckByStage', () => {
    const rows = summarize(
      [
        order({ simulated: false, d: { capture: 1, credit: 1, human_approval: 4 } }),
        order({ simulated: false, d: { capture: 1, credit: 1 }, open: 'human_approval', outcome: 'analyst' }),
        order({ simulated: false, d: { capture: 1, credit: 1, human_approval: 1 }, open: 'billing' }),
      ],
      NOW,
    );
    const live = seg(rows, 'live');
    expect(live.medianCreditHours).toBe(3.5); // mediana de 5 h y 2 h; el pedido en aprobación no cuenta
    expect(live.stuckByStage.human_approval).toBe(1);
    expect(live.stuckByStage.billing).toBe(1);
    expect(live.stuckByStage.capture).toBe(0);
  });

  it('% autoaprobado sobre pedidos con decisión de crédito', () => {
    const rows = summarize(
      [
        order({ outcome: 'auto_approved' }),
        order({ outcome: 'analyst' }),
        order({ outcome: 'manager' }),
        order({ outcome: 'auto_approved' }),
        order({ outcome: null }), // sin decisión: no entra en la base
      ],
      NOW,
    );
    expect(seg(rows, 'baseline').autoApprovedPct).toBe(50);
  });

  it('segmento sin datos: medianas y porcentaje en null', () => {
    const rows = summarize([], NOW);
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.medianCreditHours).toBeNull();
      expect(r.medianCycleBusinessDays).toBeNull();
      expect(r.autoApprovedPct).toBeNull();
      expect(r.stuckByStage.credit).toBe(0);
    }
  });
});

import { describe, expect, it } from 'vitest';
import cases from '../../conformance/plan-cost-cases.json';
import raw from '../Content/plans.json';
import { validatePlanCatalog, type PlanCatalog } from '../Domain/PlanCatalog';
import { parseSimulationInput, simulate } from '../Domain/PlanSimulator';

const result = validatePlanCatalog(raw);
if (!result.ok) throw new Error('catálogo inválido');
const catalog = result.catalog;

describe('PlanSimulator: o custo de cada plano e o mais barato que cabe (casos de conformidade)', () => {
  it.each(cases.simulate)('Gherkin: $why', ({ input, costs, fits, recommended }) => {
    const simulation = simulate(catalog, input);
    const got = Object.fromEntries(
      simulation.costs.map((c) => [c.planId, c.kind === 'custom' ? 'custom' : [c.totalCents.min, c.totalCents.max]]),
    );
    expect(got).toEqual(costs);
    expect(Object.fromEntries(simulation.costs.map((c) => [c.planId, c.fitsQuota]))).toEqual(fits);
    expect(simulation.recommendedPlanId).toBe(recommended);
  });

  it.each(cases.parse)('lê "$sales" e "$mau" digitados', (c) => {
    const parsed = parseSimulationInput(c.sales, c.mau);
    if ('expected' in c) expect(parsed).toEqual({ ok: true, input: c.expected });
    else expect(parsed.ok ? [] : parsed.problems.map((p) => [p.field, p.code])).toEqual(c.problems);
  });

  it('no empate do custo máximo vence o menor mínimo, e no empate dos dois a ordem do catálogo', () => {
    const tie: PlanCatalog = {
      version: 1,
      currency: 'BRL',
      features: [{ id: 'campus', status: 'available' }],
      plans: [
        { id: 'a', pricing: { kind: 'priced', monthlyFeeCents: { min: 100, max: 500 }, revshareBps: { min: 0, max: 0 } }, mauQuota: null, features: [] },
        { id: 'b', pricing: { kind: 'priced', monthlyFeeCents: { min: 50, max: 500 }, revshareBps: { min: 0, max: 0 } }, mauQuota: null, features: [] },
        { id: 'c', pricing: { kind: 'priced', monthlyFeeCents: { min: 50, max: 500 }, revshareBps: { min: 0, max: 0 } }, mauQuota: null, features: [] },
      ],
    };
    expect(simulate(tie, { salesCents: 0, mau: 1 }).recommendedPlanId).toBe('b');
  });

  it('propriedade: vender mais nunca deixa um plano mais barato (300 pares aleatórios, semente fixa)', () => {
    let seed = 20261222;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < 300; i++) {
      const a = Math.floor(random() * 9_000_000) * 100; // até R$ 9 milhões, para o par caber no teto de R$ 10 milhões
      const b = a + Math.floor(random() * 1_000_000) * 100;
      const low = simulate(catalog, { salesCents: a, mau: 10 });
      const high = simulate(catalog, { salesCents: b, mau: 10 });
      low.costs.forEach((cost, j) => {
        const other = high.costs[j];
        if (cost.kind === 'priced' && other.kind === 'priced') {
          expect(other.totalCents.min).toBeGreaterThanOrEqual(cost.totalCents.min);
          expect(other.totalCents.max).toBeGreaterThanOrEqual(cost.totalCents.max);
        }
      });
    }
  });
});

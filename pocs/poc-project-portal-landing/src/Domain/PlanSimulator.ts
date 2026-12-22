// O simulador de custo: dadas as vendas do mês e os alunos ativos (MAU), quanto cada plano custa à instituição e qual sai
// mais barato. Regra pura, sem tela: a mesma conta, pelos mesmos casos de conformidade, vai para o PHP da cobrança (US103).
import { addCents, applyBps, MAX_CENTS, type Range } from './Money';
import type { PlanCatalog } from './PlanCatalog';

export const MAX_MAU_INPUT = 1_000_000;

export interface SimulationInput {
  /** As vendas de cursos no mês, em centavos. */
  readonly salesCents: number;
  /** Os alunos ativos no mês. */
  readonly mau: number;
}

export type InputProblemCode = 'REQUIRED' | 'NOT_INTEGER' | 'NEGATIVE' | 'TOO_LARGE';

export type InputResult =
  | { readonly ok: true; readonly input: SimulationInput }
  | { readonly ok: false; readonly problems: readonly { readonly field: 'sales' | 'mau'; readonly code: InputProblemCode }[] };

/**
 * Lê o que a pessoa digitou: as vendas em reais inteiros e o MAU. Nada lança erro: a entrada ruim volta como problema,
 * com o campo e o código, e a tela mostra a mensagem no idioma dela.
 */
export function parseSimulationInput(salesReais: string, mau: string): InputResult {
  const problems: { field: 'sales' | 'mau'; code: InputProblemCode }[] = [];
  const sales = readInteger(salesReais, MAX_CENTS / 100);
  const students = readInteger(mau, MAX_MAU_INPUT);
  if (typeof sales === 'string') problems.push({ field: 'sales', code: sales });
  if (typeof students === 'string') problems.push({ field: 'mau', code: students });
  if (problems.length > 0 || typeof sales === 'string' || typeof students === 'string') return { ok: false, problems };
  return { ok: true, input: { salesCents: sales * 100, mau: students } };
}

function readInteger(raw: string, max: number): number | InputProblemCode {
  const text = raw.trim();
  if (text === '') return 'REQUIRED';
  if (!/^-?\d+$/.test(text)) return 'NOT_INTEGER';
  const value = Number(text);
  if (value < 0) return 'NEGATIVE';
  if (value > max) return 'TOO_LARGE';
  return value;
}

/** O custo de um plano no mês: a faixa de referência (mínimo e máximo), ou sob consulta. */
export type PlanCost =
  | { readonly planId: string; readonly kind: 'priced'; readonly totalCents: Range; readonly fitsQuota: boolean }
  | { readonly planId: string; readonly kind: 'custom'; readonly fitsQuota: true };

export interface Simulation {
  readonly costs: readonly PlanCost[];
  /** O plano com preço que cabe no MAU e tem o menor custo máximo; `null` se nenhum couber (vale o contrato sob medida). */
  readonly recommendedPlanId: string | null;
}

/** Calcula o custo de cada plano (mensalidade + revshare sobre as vendas) e recomenda o mais barato que cabe. */
export function simulate(catalog: PlanCatalog, input: SimulationInput): Simulation {
  const costs: PlanCost[] = catalog.plans.map((plan) => {
    if (plan.pricing.kind === 'custom') return { planId: plan.id, kind: 'custom', fitsQuota: true };
    const { monthlyFeeCents: fee, revshareBps: share } = plan.pricing;
    return {
      planId: plan.id,
      kind: 'priced',
      totalCents: {
        min: addCents(fee.min, applyBps(input.salesCents, share.min)),
        max: addCents(fee.max, applyBps(input.salesCents, share.max)),
      },
      fitsQuota: plan.mauQuota === null || input.mau <= plan.mauQuota,
    };
  });

  // O critério é o pior caso (o custo máximo), porque é o que a instituição precisa caber no orçamento; no empate, o menor
  // mínimo; no empate dos dois, a ordem do catálogo (do plano mais simples ao mais completo).
  let best: Extract<PlanCost, { kind: 'priced' }> | null = null;
  for (const cost of costs) {
    if (cost.kind !== 'priced' || !cost.fitsQuota) continue;
    if (
      best === null ||
      cost.totalCents.max < best.totalCents.max ||
      (cost.totalCents.max === best.totalCents.max && cost.totalCents.min < best.totalCents.min)
    ) {
      best = cost;
    }
  }
  return { costs, recommendedPlanId: best?.planId ?? null };
}

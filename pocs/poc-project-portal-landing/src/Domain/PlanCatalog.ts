// O catálogo de planos é um documento (JSON), como a sede e o curso no produto: ele chega de fora, então é validado antes
// de qualquer conta. Cada problema traz um código estável e o caminho (JSON Pointer) até o campo, para a tela ou o editor
// apontarem o lugar exato.
import { isBps, isCents, type Range } from './Money';

/** Um recurso da tabela comparativa: o que já está no ar ou o que é planejado (nunca prometido como pronto). */
export interface Feature {
  readonly id: string;
  readonly status: 'available' | 'planned';
}

/** O preço de um plano: com mensalidade e revshare (faixas de referência) ou sob consulta (contrato sob medida). */
export type Pricing =
  | { readonly kind: 'priced'; readonly monthlyFeeCents: Range; readonly revshareBps: Range }
  | { readonly kind: 'custom' };

export interface Plan {
  readonly id: string;
  readonly pricing: Pricing;
  /** Alunos ativos no mês (MAU) incluídos; `null` é sem limite (negociado no contrato). */
  readonly mauQuota: number | null;
  /** Os recursos do plano, pelos ids de {@link PlanCatalog.features}. */
  readonly features: readonly string[];
}

export interface PlanCatalog {
  readonly version: 1;
  readonly currency: 'BRL';
  readonly features: readonly Feature[];
  readonly plans: readonly Plan[];
}

export type CatalogProblemCode =
  | 'NOT_AN_OBJECT'
  | 'VERSION_UNSUPPORTED'
  | 'CURRENCY_UNSUPPORTED'
  | 'LIST_EMPTY'
  | 'ID_INVALID'
  | 'ID_DUPLICATE'
  | 'FEATURE_STATUS_INVALID'
  | 'PRICING_KIND_INVALID'
  | 'MONEY_INVALID'
  | 'BPS_INVALID'
  | 'RANGE_INVERTED'
  | 'MAU_QUOTA_INVALID'
  | 'FEATURE_UNKNOWN';

export interface CatalogProblem {
  readonly code: CatalogProblemCode;
  readonly path: string;
}

export type CatalogResult = { readonly ok: true; readonly catalog: PlanCatalog } | { readonly ok: false; readonly problems: readonly CatalogProblem[] };

const ID = /^[a-z][a-z0-9-]{0,31}$/;
const MAX_MAU = 10_000_000;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Valida o documento do catálogo e devolve todos os problemas de uma vez (não para no primeiro). */
export function validatePlanCatalog(input: unknown): CatalogResult {
  const problems: CatalogProblem[] = [];
  const report = (code: CatalogProblemCode, path: string) => problems.push({ code, path });

  if (!isObject(input)) return { ok: false, problems: [{ code: 'NOT_AN_OBJECT', path: '' }] };
  if (input.version !== 1) report('VERSION_UNSUPPORTED', '/version');
  if (input.currency !== 'BRL') report('CURRENCY_UNSUPPORTED', '/currency');

  const featureIds = new Set<string>();
  const features = Array.isArray(input.features) ? input.features : [];
  if (features.length === 0) report('LIST_EMPTY', '/features');
  features.forEach((feature, i) => {
    const path = `/features/${i}`;
    if (!isObject(feature)) return report('NOT_AN_OBJECT', path);
    checkId(feature.id, `${path}/id`, featureIds, report);
    if (feature.status !== 'available' && feature.status !== 'planned') report('FEATURE_STATUS_INVALID', `${path}/status`);
  });

  const planIds = new Set<string>();
  const plans = Array.isArray(input.plans) ? input.plans : [];
  if (plans.length === 0) report('LIST_EMPTY', '/plans');
  plans.forEach((plan, i) => {
    const path = `/plans/${i}`;
    if (!isObject(plan)) return report('NOT_AN_OBJECT', path);
    checkId(plan.id, `${path}/id`, planIds, report);
    checkPricing(plan.pricing, `${path}/pricing`, report);
    const quota = plan.mauQuota;
    if (quota !== null && !(typeof quota === 'number' && Number.isSafeInteger(quota) && quota > 0 && quota <= MAX_MAU)) {
      report('MAU_QUOTA_INVALID', `${path}/mauQuota`);
    }
    if (!Array.isArray(plan.features)) return report('FEATURE_UNKNOWN', `${path}/features`);
    plan.features.forEach((id, j) => {
      if (typeof id !== 'string' || !featureIds.has(id)) report('FEATURE_UNKNOWN', `${path}/features/${j}`);
    });
  });

  return problems.length === 0 ? { ok: true, catalog: input as unknown as PlanCatalog } : { ok: false, problems };
}

function checkId(id: unknown, path: string, seen: Set<string>, report: (c: CatalogProblemCode, p: string) => void): void {
  if (typeof id !== 'string' || !ID.test(id)) return report('ID_INVALID', path);
  if (seen.has(id)) return report('ID_DUPLICATE', path);
  seen.add(id);
}

function checkPricing(pricing: unknown, path: string, report: (c: CatalogProblemCode, p: string) => void): void {
  if (!isObject(pricing)) return report('PRICING_KIND_INVALID', path);
  if (pricing.kind === 'custom') return;
  if (pricing.kind !== 'priced') return report('PRICING_KIND_INVALID', `${path}/kind`);
  checkRange(pricing.monthlyFeeCents, `${path}/monthlyFeeCents`, isCents, 'MONEY_INVALID', report);
  checkRange(pricing.revshareBps, `${path}/revshareBps`, isBps, 'BPS_INVALID', report);
}

function checkRange(
  range: unknown,
  path: string,
  isValid: (v: unknown) => boolean,
  code: CatalogProblemCode,
  report: (c: CatalogProblemCode, p: string) => void,
): void {
  if (!isObject(range)) return report(code, path);
  const minOk = isValid(range.min);
  const maxOk = isValid(range.max);
  if (!minOk) report(code, `${path}/min`);
  if (!maxOk) report(code, `${path}/max`);
  if (minOk && maxOk && (range.min as number) > (range.max as number)) report('RANGE_INVERTED', path);
}

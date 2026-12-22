import { describe, expect, it } from 'vitest';
import catalog from '../Content/plans.json';
import { validatePlanCatalog } from '../Domain/PlanCatalog';

const clone = () => JSON.parse(JSON.stringify(catalog));
const problems = (doc: unknown) => {
  const result = validatePlanCatalog(doc);
  return result.ok ? [] : result.problems.map((p) => `${p.code} ${p.path}`);
};

describe('PlanCatalog: o documento dos planos validado com o código e o caminho de cada problema', () => {
  it('o catálogo publicado é válido', () => {
    expect(problems(catalog)).toEqual([]);
  });

  it('o que não é objeto, a versão e a moeda', () => {
    expect(problems(null)).toEqual(['NOT_AN_OBJECT ']);
    const doc = clone();
    doc.version = 2;
    doc.currency = 'USD';
    expect(problems(doc)).toEqual(['VERSION_UNSUPPORTED /version', 'CURRENCY_UNSUPPORTED /currency']);
  });

  it('listas vazias, id inválido e id repetido', () => {
    expect(problems({ ...clone(), features: [], plans: [] })).toEqual(['LIST_EMPTY /features', 'LIST_EMPTY /plans']);
    const doc = clone();
    doc.plans[1].id = 'Free Plan';
    doc.plans[2].id = 'free';
    expect(problems(doc)).toEqual(['ID_INVALID /plans/1/id', 'ID_DUPLICATE /plans/2/id']);
  });

  it('dinheiro com fração ou negativo, bps acima de 100% e a faixa invertida apontam o campo', () => {
    const doc = clone();
    doc.plans[1].pricing.monthlyFeeCents.min = 299.9;
    doc.plans[1].pricing.monthlyFeeCents.max = -1;
    doc.plans[0].pricing.revshareBps.max = 15_000;
    doc.plans[2].pricing.monthlyFeeCents = { min: 249_900, max: 89_900 };
    expect(problems(doc)).toEqual([
      'BPS_INVALID /plans/0/pricing/revshareBps/max',
      'MONEY_INVALID /plans/1/pricing/monthlyFeeCents/min',
      'MONEY_INVALID /plans/1/pricing/monthlyFeeCents/max',
      'RANGE_INVERTED /plans/2/pricing/monthlyFeeCents',
    ]);
  });

  it('o tipo de preço, a cota de alunos, o status e o recurso que não existe', () => {
    const doc = clone();
    doc.plans[0].pricing.kind = 'free';
    doc.plans[1].mauQuota = 0;
    doc.features[0].status = 'soon';
    doc.plans[2].features.push('teleport');
    expect(problems(doc)).toEqual([
      'FEATURE_STATUS_INVALID /features/0/status',
      'PRICING_KIND_INVALID /plans/0/pricing/kind',
      'MAU_QUOTA_INVALID /plans/1/mauQuota',
      'FEATURE_UNKNOWN /plans/2/features/11',
    ]);
  });
});

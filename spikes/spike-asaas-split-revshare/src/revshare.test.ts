// Os casos de cases/ nas regras em TypeScript (o PHP roda os mesmos em scripts/verify.php).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as R from './revshare.ts';

const catalog: R.Catalog = JSON.parse(readFileSync(new URL('../catalog.json', import.meta.url), 'utf8'));

/** O resultado da regra para o caso, no mesmo formato do "expect" (o mesmo switch do scripts/verify.php). */
export function run(c: Record<string, any>): unknown {
  switch (c.action) {
    case 'terms': return R.terms(c.institution, c.today, c.previousRevenueCents, catalog);
    case 'contract': return { problem: R.contractProblem(c.contract) };
    case 'split': return { split: R.split(c.cents, c.bp) };
    case 'splitPercent': return { percent: R.splitPercent(c.bp) };
    case 'formatPercent': return { text: R.formatPercent(c.bp) };
    case 'formatBrl': return { text: R.formatBrl(c.cents) };
    case 'sale': return { problem: R.saleProblem(c.cents) };
    case 'quota': return { quota: R.quotaState(c.mau, c.mauQuota) };
    case 'enroll': return { problem: R.enrollProblem(c.mau, c.mauQuota, c.alreadyStudent) };
    case 'invoice': {
      const t = R.terms(c.institution, c.today, c.previousRevenueCents, catalog);
      return { problem: t.problem, invoice: t.terms === null ? null : R.invoice(t.terms, c.salesCents) };
    }
    case 'previousMonth': return { month: R.previousMonth(c.date) };
    case 'monthRange': return { range: R.monthRange(c.month) };
    case 'isDate': return { valid: R.isDate(c.value) };
    case 'catalog': return { problem: R.catalogProblem(c.catalog) };
    case 'limit': return { problem: R.limitProblem(c.inSession, c.today) };
    default: throw new Error(`ação desconhecida: ${c.action}`);
  }
}

const dir = new URL('../cases/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const c = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
  test(`${file}: ${c.description}`, () => assert.deepEqual(run(c), c.expect));
}

test('a faixa muda só na virada do teto, para cada plano com faixas, centavo a centavo', () => {
  for (const [id, plan] of Object.entries(catalog.plans)) {
    if ('custom' in plan) continue;
    plan.tiers.forEach((tier, i) => {
      if (tier.upToCents === null) return;
      assert.equal(R.tierFor(plan.tiers, tier.upToCents).index, i, `${id}: no teto`);
      assert.equal(R.tierFor(plan.tiers, tier.upToCents + 1).index, i + 1, `${id}: um centavo acima`);
    });
  }
});

test('o revshare das faixas fica dentro do que a página de planos do PMLife publica (US96)', () => {
  const published: Record<string, [number, number]> = { free: [1200, 1500], growth: [500, 800], pro: [0, 0] };
  for (const [id, [min, max]] of Object.entries(published)) {
    const plan = catalog.plans[id] as R.PricedPlan;
    for (const t of plan.tiers) assert.ok(t.bp >= min && t.bp <= max, `${id}: ${t.bp}`);
    assert.equal(plan.tiers[0].bp, max, `${id}: a 1ª faixa é a mais alta (regressivo)`);
    assert.equal(plan.tiers[plan.tiers.length - 1].bp, min, `${id}: a última é a mais baixa`);
  }
});

test('o split nunca passa da venda, e a soma das partes é sempre a venda', () => {
  for (let cents = R.MIN_SALE_CENTS; cents <= 20_000; cents += 37) {
    for (const bp of [0, 1, 500, 650, 800, 1200, 1350, 1500, 3000]) {
      const s = R.split(cents, bp);
      assert.equal(s.pmlifeCents + s.institutionCents, cents);
      assert.ok(s.pmlifeCents >= 0 && s.pmlifeCents <= Math.ceil((cents * bp) / 10_000));
    }
  }
});

test('a trava nunca pega quem já estuda, com qualquer cota e qualquer número de ativos', () => {
  for (const quota of [1, 7, 50, 500, null]) {
    for (let mau = 0; mau <= 700; mau += 13) assert.equal(R.enrollProblem(mau, quota, true), null);
  }
});

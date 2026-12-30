// Os casos de cases/ nas regras em TypeScript (o PHP roda os mesmos em scripts/verify.php).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as R from './sales.ts';

/** O resultado da regra para o caso, no mesmo formato do "expect". */
export function run(c: Record<string, any>): unknown {
  switch (c.action) {
    case 'offer': return { problem: R.offerProblem(c.offer) };
    case 'discount': return { percent: R.discountPercent(c.offer) };
    case 'apiValue': return { value: R.apiValue(c.cents) };
    case 'centsFromApi': return { cents: R.centsFromApi(c.value) };
    case 'formatBrl': return { text: R.formatBrl(c.cents) };
    case 'revshare': return { problem: R.revshareProblem(c.bp) };
    case 'splitPercent': return { percent: R.splitPercent(c.bp) };
    case 'split': return { split: R.split(c.cents, c.bp) };
    case 'buyer': return R.buyer(c.input);
    case 'transition': return { result: R.transition(c.current, c.event) };
    case 'accessUntil': return { until: R.accessUntil(c.paidAt, c.accessDays) };
    case 'hasAccess': return { access: R.hasAccess(c.state, c.until, c.now) };
    case 'limit': return { problem: R.limitProblem(c.inSession, c.today) };
    default: throw new Error(`ação desconhecida: ${c.action}`);
  }
}

const dir = new URL('../cases/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const c = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
  test(`${file}: ${c.description}`, () => assert.deepEqual(run(c), c.expect));
}

test('todo status da consulta vira um evento que a máquina conhece', () => {
  for (const event of Object.values(R.STATUS_EVENT)) assert.ok(event in R.EVENT_STATE, event);
});

test('o valor da API e os centavos vão e voltam sem perder um centavo', () => {
  for (const cents of [1, 99, 100, 1990, 14990, 123456, R.MAX_CENTS]) assert.equal(R.centsFromApi(R.apiValue(cents)), cents);
});

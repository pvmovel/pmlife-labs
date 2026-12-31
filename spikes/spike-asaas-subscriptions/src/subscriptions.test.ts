// Os casos de cases/ nas regras em TypeScript (o PHP roda os mesmos em scripts/verify.php).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as R from './subscriptions.ts';

/** O resultado da regra para o caso, no mesmo formato do "expect". */
export function run(c: Record<string, any>): unknown {
  switch (c.action) {
    case 'offer': return { problem: R.offerProblem(c.offer) };
    case 'plan': return { problem: R.planProblem(c.plan) };
    case 'period': return { info: R.PERIODS[c.period as R.Period] };
    case 'savings': return { percent: R.savingsPercent(c.plans, c.period) };
    case 'covers': return { covers: R.covers(c.offer, c.item) };
    case 'addMonths': return { date: R.addMonths(c.date, c.months) };
    case 'transition': return { result: R.transition(c.current, c.event) };
    case 'coverage': return { coverage: R.coverage(c.period, c.charges) };
    case 'access': return { access: R.accessState(c.contract, c.today) };
    case 'afterAccess': return { keep: R.afterAccess(c.state) };
    case 'cancel': return { problem: R.cancelProblem(c.contract) };
    case 'apiValue': return { value: R.apiValue(c.cents) };
    case 'centsFromApi': return { cents: R.centsFromApi(c.value) };
    case 'formatBrl': return { text: R.formatBrl(c.cents) };
    case 'splitPercent': return { percent: R.splitPercent(c.bp) };
    case 'split': return { split: R.split(c.cents, c.bp) };
    case 'revshare': return { problem: R.revshareProblem(c.bp) };
    case 'buyer': return R.buyer(c.input);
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

test('cada periodicidade tem o ciclo e os meses coerentes (o vitalício sem ciclo)', () => {
  for (const [period, info] of Object.entries(R.PERIODS)) {
    assert.equal(info.cycle === null, period === 'lifetime', period);
    assert.equal(info.months === null, info.cycle === null, period);
  }
});

test('a tolerância vale exatamente 7 dias depois do fim do período pago, em qualquer mês', () => {
  for (const due of ['2027-01-31', '2027-02-28', '2028-02-29', '2027-12-31']) {
    const charges = [{ due, state: 'paid' as const }];
    const until = R.addMonths(due, 1);
    const at = (d: string) => R.accessState({ period: 'monthly', status: 'active', revoked: false, charges }, d).state;
    assert.equal(at(R.addDays(until, -1)), 'active', due);
    assert.equal(at(R.addDays(until, 6)), 'grace', due);
    assert.equal(at(R.addDays(until, 7)), 'suspended', due);
  }
});

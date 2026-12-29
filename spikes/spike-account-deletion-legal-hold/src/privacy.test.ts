// Os casos de cases/ nas regras em TypeScript (o PHP roda os mesmos em scripts/verify.php).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as R from './privacy.ts';

/** O resultado da regra para o caso, no mesmo formato do "expect". */
export function run(c: Record<string, any>): unknown {
  switch (c.action) {
    case 'cpf': return { valid: R.cpfValid(c.cpf) };
    case 'mask': return { masked: R.maskCpf(c.cpf) };
    case 'age': return { age: R.age(c.birthdate, c.today) };
    case 'registration': return { registration: R.registration(c.institution, c.input, c.today) };
    case 'guardian': return { problem: R.guardianProblem(c.guardian) };
    case 'enroll': return { canEnroll: R.canEnroll(c.status) };
    case 'terms': return { outdated: R.termsOutdated(c.accepted) };
    case 'scheduledFor': return { scheduledFor: R.scheduledFor(c.requestedAt) };
    case 'deletionRequest': return { problem: R.deletionRequestProblem(c.account, c.passwordOk) };
    case 'login': return { outcome: R.loginOutcome(c.account, c.now) };
    case 'due': return { due: R.isDue(c.deletion, c.now) };
    case 'policy': return { problem: R.policyProblem(c.role, c.regulated, c.policy) };
    case 'holdUntil': return { until: R.holdUntil(c.type, c.issuedAt, c.retention) };
    case 'documentAction': return { result: R.documentAction(c.type, c.issuedAt, c.retention, c.now) };
    default: throw new Error(`ação desconhecida: ${c.action}`);
  }
}

const dir = new URL('../cases/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const c = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
  test(`${file}: ${c.description}`, () => assert.deepEqual(run(c), c.expect));
}

test('o padrão de cada tipo respeita o mínimo da lei, com e sem o MEC', () => {
  for (const regulated of [true, false]) assert.equal(R.policyProblem('tenant_admin', regulated, R.defaultPolicy(regulated)), null);
});

test('o código do "Anônimo" usa o alfabeto sem I, L, O e U', () => {
  assert.equal(R.anonLabel('7KQ2M'), 'Anônimo #7KQ2M');
  assert.ok(R.anonCodeValid('7KQ2M'));
  assert.ok(!R.anonCodeValid('7KQ2I') && !R.anonCodeValid('7KQ2') && !R.anonCodeValid(12345));
});

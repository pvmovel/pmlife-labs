// Os casos de cases/ nas regras em TypeScript (o PHP roda os mesmos em scripts/verify.php).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { publicView, revokeProblem, studentView, unrevokeProblem, REASONS, type Actor, type Certificate } from './revocation.ts';

const dir = new URL('../cases/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const c = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
  test(`${file}: ${c.description}`, () => {
    const cert = c.certificate as Certificate;
    if (c.action === 'revoke') assert.equal(revokeProblem(c.actor as Actor, cert, c.input), c.expect.problem);
    else if (c.action === 'unrevoke') assert.equal(unrevokeProblem(c.actor as Actor, cert), c.expect.problem);
    else if (c.action === 'public') assert.deepEqual(publicView(cert), c.expect.view);
    else if (c.action === 'student') assert.deepEqual(studentView(cert), c.expect.view);
    else assert.fail(`ação desconhecida: ${c.action}`);
  });
}

test('a inadimplência não está entre os motivos', () => {
  assert.deepEqual([...REASONS], ['chargeback', 'academic_fraud', 'issuance_error']);
});

test('a vista pública e a do aluno nunca levam o motivo', () => {
  const cert: Certificate = { tenant: 1, revokedAt: '2026-12-20 14:30:00', revokedReason: 'academic_fraud' };
  assert.ok(!JSON.stringify(publicView(cert)).includes('academic_fraud'));
  assert.ok(!JSON.stringify(studentView(cert)).includes('academic_fraud'));
});

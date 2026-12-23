// US121: os casos da decisão geral × seletivo e a conferência das dependências entre itens (dependsOn do labs.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide } from './test-scope.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const now = new Date('2026-12-23T15:00:00Z');
const recent = '2026-12-23T10:40:00Z';

test('1 item mudou e houve geral há poucas horas: seletivo', () => {
  const r = decide({ changed: ['spikes/spike-public-tenant-visit/README.md'], lastFull: recent, now });
  assert.equal(r.mode, 'seletivo');
});

test('o build-site.sh, um workflow ou o lockfile do site mudaram: geral', () => {
  for (const file of ['scripts/build-site.sh', '.github/workflows/ci.yml', 'site/yarn.lock', 'scripts/ci/test-scope.mjs']) {
    assert.equal(decide({ changed: [file], lastFull: recent, now }).mode, 'geral', file);
  }
});

test('sem teste geral há mais de 24 h, ou nenhum registrado: geral (a primeira demanda do dia)', () => {
  assert.equal(decide({ changed: ['pocs/x/a.ts'], lastFull: '2026-12-22T14:00:00Z', now }).mode, 'geral');
  assert.equal(decide({ changed: ['pocs/x/a.ts'], lastFull: null, now }).mode, 'geral');
});

test('a etiqueta teste-geral e a marca [teste-geral] no merge pedem o geral (a última demanda do dia)', () => {
  assert.equal(decide({ changed: ['pocs/x/a.ts'], lastFull: recent, now, labels: ['teste-geral'] }).mode, 'geral');
  assert.equal(decide({ changed: ['pocs/x/a.ts'], lastFull: recent, now, message: 'Merge pull request #80\n\n[teste-geral]' }).mode, 'geral');
});

test('sem saber o que mudou (sem o commit anterior): geral', () => {
  assert.equal(decide({ changed: null, lastFull: recent, now }).mode, 'geral');
});

test('o pedido manual vence a regra', () => {
  assert.equal(decide({ requested: 'geral', changed: [], lastFull: recent, now }).mode, 'geral');
  assert.equal(decide({ requested: 'seletivo', changed: null, lastFull: null, now }).mode, 'seletivo');
});

test('todo item que lê a pasta de outro item declara a dependência no dependsOn do labs.json', () => {
  const items = ['pocs', 'spikes', 'benchmarks'].flatMap((group) => {
    const dir = path.join(ROOT, group);
    if (!existsSync(dir)) return [];
    return execFileSync('git', ['ls-files', '--', `${group}/*/labs.json`], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').filter(Boolean).map((f) => path.dirname(f));
  });
  const names = new Map(items.map((rel) => [path.basename(rel), rel]));
  const problems = [];
  for (const rel of items) {
    const meta = JSON.parse(readFileSync(path.join(ROOT, rel, 'labs.json'), 'utf8'));
    const declared = new Set(meta.dependsOn ?? []);
    for (const dep of declared) if (!items.includes(dep)) problems.push(`${rel}: dependsOn cita ${dep}, que não é um item`);
    const files = execFileSync('git', ['ls-files', '--', rel], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').filter((f) => /\.(ts|tsx|mts|mjs|js|json|php|html|sh)$/.test(f) && !f.endsWith('labs.json'));
    for (const file of files) {
      const text = readFileSync(path.join(ROOT, file), 'utf8');
      for (const match of text.matchAll(/\.\.\/(?:[\w.-]+\/)*?((?:poc|spike|bench)-[a-z0-9-]+)/g)) {
        const other = names.get(match[1]);
        if (other && other !== rel && !declared.has(other)) problems.push(`${file} lê ${other} sem o dependsOn`);
      }
    }
  }
  assert.deepEqual([...new Set(problems)], []);
});

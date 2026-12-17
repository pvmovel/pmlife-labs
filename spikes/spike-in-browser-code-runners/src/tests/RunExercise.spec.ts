import { describe, expect, it } from 'vitest';
import type { CodeRunnerPort, RunRequest } from '../Application/Ports/CodeRunnerPort';
import { RunExercise } from '../Application/UseCases/RunExercise';
import { NO_ATTEMPTS } from '../Domain/Attempts';
import type { Exercise, Language } from '../Domain/Exercise';
import type { RunResult } from '../Domain/RunResult';
import { ResultCollector, toCell } from '../Infrastructure/sql/cells';
import { pythonError } from '../Infrastructure/python/traceback';

class FakeRunner implements CodeRunnerPort {
  requests: RunRequest[] = [];
  constructor(readonly language: Language, private readonly result: RunResult) {}
  state() {
    return 'ready' as const;
  }
  async load() {
    return 0;
  }
  async run(request: RunRequest) {
    this.requests.push(request);
    return this.result;
  }
  dispose() {}
}

const sqlEx: Exercise = {
  id: 's',
  language: 'sql',
  setup: 'CREATE TABLE t(a)',
  starterCode: '',
  expected: { kind: 'rows', result: { columns: ['a'], rows: [[1]] } },
  timeoutMs: 2000,
};

describe('caso de uso: rodar o exercício', () => {
  it('usa o runner da linguagem, passa o setup e o limite, confere e conta a tentativa', async () => {
    const runner = new FakeRunner('sql', { stdout: '', result: { columns: ['a'], rows: [[1]] }, timedOut: false, ms: 3 });
    const out = await new RunExercise(() => runner).execute(sqlEx, 'SELECT a FROM t', NO_ATTEMPTS);
    expect(runner.requests).toEqual([{ code: 'SELECT a FROM t', setup: 'CREATE TABLE t(a)', timeoutMs: 2000 }]);
    expect(out.verdict).toBe('pass');
    expect(out.attempts).toEqual({ wrongRuns: 0, solved: true });
  });
  it('o limite de tempo conta como execução errada', async () => {
    const runner = new FakeRunner('sql', { stdout: '', timedOut: true, ms: 2000 });
    const out = await new RunExercise(() => runner).execute(sqlEx, 'x', NO_ATTEMPTS);
    expect(out.verdict).toBe('timeout');
    expect(out.attempts.wrongRuns).toBe(1);
  });
});

describe('adapters: valores do SQLite e erro do Python', () => {
  it('BigInt seguro vira número, o grande vira texto, o blob vira resumo', () => {
    expect(toCell(5n)).toBe(5);
    expect(toCell(2n ** 60n)).toBe('1152921504606846976');
    expect(toCell(new Uint8Array(3))).toBe('[blob 3 bytes]');
    expect(toCell(undefined)).toBeNull();
  });
  it('fica com o resultado do último comando que devolveu linhas', () => {
    const c = new ResultCollector();
    const s1 = {};
    const s2 = {};
    c.add([1], s1, () => ['a']);
    c.add([2], s1, () => ['a']);
    c.add(['x'], s2, () => ['b']);
    expect(c.result([])).toEqual({ columns: ['b'], rows: [['x']] });
    expect(new ResultCollector().result(['a'])).toEqual({ columns: ['a'], rows: [] });
    expect(new ResultCollector().result([])).toBeUndefined();
  });
  it('o erro do Python mostra a linha do aluno e o tipo do erro, sem as linhas do Pyodide', () => {
    const tb = [
      'Traceback (most recent call last):',
      '  File "/lib/python314.zip/_pyodide/_base.py", line 597, in eval_code_async',
      '  File "<exec>", line 2, in <module>',
      "NameError: name 'x' is not defined",
      '',
    ].join('\n');
    expect(pythonError(tb)).toBe('File "<exec>", line 2, in <module>\nNameError: name \'x\' is not defined');
    expect(pythonError('SyntaxError: bad')).toBe('SyntaxError: bad');
  });
});

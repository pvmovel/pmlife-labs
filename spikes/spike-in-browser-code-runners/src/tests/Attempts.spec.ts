import { describe, expect, it } from 'vitest';
import { canSeeSolution, NO_ATTEMPTS, recordRun, runsUntilSolution } from '../Domain/Attempts';
import { draftFrom, restart } from '../Domain/Draft';
import { problemsOf, timeoutOf, type Exercise } from '../Domain/Exercise';
import { EXERCISES } from '../Content/exercises';

const ex: Exercise = { id: 'x', language: 'python', starterCode: 'print(1)\n', expected: { kind: 'stdout', text: '1' }, solution: 'print(1)' };

describe('tentativas e solução (decisão do Pablo: depois de 3 execuções erradas)', () => {
  it('a solução aparece na 3ª execução errada, não antes', () => {
    let a = NO_ATTEMPTS;
    for (const v of ['fail', 'error'] as const) a = recordRun(a, v);
    expect(canSeeSolution(a, true)).toBe(false);
    expect(runsUntilSolution(a)).toBe(1);
    a = recordRun(a, 'timeout');
    expect(canSeeSolution(a, true)).toBe(true);
    expect(runsUntilSolution(a)).toBe(0);
  });
  it('quem acerta também vê a solução, para comparar; sem solução do autor, nunca', () => {
    expect(canSeeSolution(recordRun(NO_ATTEMPTS, 'pass'), true)).toBe(true);
    expect(canSeeSolution({ wrongRuns: 9, solved: true }, false)).toBe(false);
  });
});

describe('rascunho no aparelho', () => {
  it('sem nada guardado ou com lixo, abre o código inicial', () => {
    expect(draftFrom(null, ex)).toEqual({ code: 'print(1)\n', attempts: NO_ATTEMPTS });
    expect(draftFrom({ code: 42 }, ex).code).toBe('print(1)\n');
    expect(draftFrom({ code: 'x'.repeat(20001) }, ex).code).toBe('print(1)\n');
  });
  it('guarda o código e as tentativas; tentativas inválidas viram zero', () => {
    expect(draftFrom({ code: 'print(2)', attempts: { wrongRuns: 2, solved: false } }, ex)).toEqual({ code: 'print(2)', attempts: { wrongRuns: 2, solved: false } });
    expect(draftFrom({ code: 'a', attempts: { wrongRuns: -1 } }, ex).attempts.wrongRuns).toBe(0);
  });
  it('"Recomeçar" volta ao código inicial e mantém as tentativas', () => {
    expect(restart({ code: 'outro', attempts: { wrongRuns: 3, solved: false } }, ex)).toEqual({ code: 'print(1)\n', attempts: { wrongRuns: 3, solved: false } });
  });
});

describe('o exercício', () => {
  it('limite de tempo: o padrão por linguagem, entre 0,5 s e 10 s', () => {
    expect(timeoutOf(ex)).toBe(5000);
    expect(timeoutOf({ ...ex, language: 'javascript', timeoutMs: 99999 })).toBe(10000);
  });
  it('o validador recusa setup fora do SQL e saída do tipo errado', () => {
    expect(problemsOf({ ...ex, setup: 'CREATE TABLE t(a)' })).toContain('SETUP_NOT_SQL');
    expect(problemsOf({ ...ex, language: 'sql' })).toContain('EXPECTED_KIND');
  });
  it('os 3 exercícios da demo são válidos e cobrem as 3 linguagens', () => {
    expect(EXERCISES.flatMap(problemsOf)).toEqual([]);
    expect(new Set(EXERCISES.map((e) => e.language))).toEqual(new Set(['javascript', 'sql', 'python']));
  });
});

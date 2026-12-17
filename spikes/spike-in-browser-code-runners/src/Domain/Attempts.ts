// As tentativas de um exercício: a solução do autor aparece depois de 3 execuções erradas (decisão do Pablo,
// 2026-12-17). "Errada" é qualquer execução que não passou: saída diferente, erro ou limite de tempo. Depois de acertar,
// a solução também fica disponível, para comparar.
import type { Verdict } from './OutputCheck';

export const SOLUTION_AFTER_WRONG_RUNS = 3;

export interface Attempts {
  wrongRuns: number;
  solved: boolean;
}

export const NO_ATTEMPTS: Attempts = { wrongRuns: 0, solved: false };

export function recordRun(attempts: Attempts, verdict: Verdict): Attempts {
  return verdict === 'pass' ? { ...attempts, solved: true } : { ...attempts, wrongRuns: attempts.wrongRuns + 1 };
}

export function canSeeSolution(attempts: Attempts, hasSolution: boolean): boolean {
  return hasSolution && (attempts.solved || attempts.wrongRuns >= SOLUTION_AFTER_WRONG_RUNS);
}

/** Quantas execuções erradas ainda faltam para a solução aparecer (0 quando já aparece). */
export function runsUntilSolution(attempts: Attempts): number {
  return attempts.solved ? 0 : Math.max(0, SOLUTION_AFTER_WRONG_RUNS - attempts.wrongRuns);
}

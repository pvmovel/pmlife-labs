// O rascunho do aluno: o código que ele escreveu fica só no aparelho (decisão do Pablo, 2026-12-17; nenhum código do
// aluno sai daqui). O que vem do armazenamento passa por aqui e é descartado se não se lê mais.
import { MAX_CODE_LENGTH, type Exercise } from './Exercise';
import { NO_ATTEMPTS, type Attempts } from './Attempts';

export interface Draft {
  code: string;
  attempts: Attempts;
}

export function draftFrom(stored: unknown, exercise: Exercise): Draft {
  const fresh: Draft = { code: exercise.starterCode, attempts: NO_ATTEMPTS };
  if (typeof stored !== 'object' || stored === null) return fresh;
  const { code, attempts } = stored as Record<string, unknown>;
  if (typeof code !== 'string' || code.length > MAX_CODE_LENGTH) return fresh;
  const a = attempts as Record<string, unknown> | null | undefined;
  const wrongRuns = typeof a?.wrongRuns === 'number' && Number.isInteger(a.wrongRuns) && a.wrongRuns >= 0 ? a.wrongRuns : 0;
  return { code, attempts: { wrongRuns, solved: a?.solved === true } };
}

/** "Recomeçar": o código volta ao inicial; as tentativas continuam (a solução não some de quem já a liberou). */
export function restart(draft: Draft, exercise: Exercise): Draft {
  return { ...draft, code: exercise.starterCode };
}

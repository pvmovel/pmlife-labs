import type { ResultSet } from './Exercise';

/** O que um runner devolve. `timedOut` e `error` excluem a conferência: a execução não chegou ao fim. */
export interface RunResult {
  stdout: string;
  /** SQL: o resultado do último comando que devolveu linhas. */
  result?: ResultSet;
  error?: string;
  timedOut: boolean;
  /** A saída passou do teto e foi cortada. */
  truncated?: boolean;
  /** O tempo da execução em si, em ms. */
  ms: number;
}

/** O teto da saída guardada: um `console.log` num laço não pode encher a memória. */
export const MAX_OUTPUT_CHARS = 64 * 1024;

// A porta dos runners (OCP): uma estratégia por linguagem. Uma linguagem nova é um runner novo, sem mexer no editor nem no
// caso de uso. O limite de tempo vale só para a execução: o carregamento do runner (o WASM do SQLite, o Pyodide) não conta.
import type { Language } from '../../Domain/Exercise';
import type { RunResult } from '../../Domain/RunResult';

export interface RunRequest {
  code: string;
  /** SQL: os comandos de preparo do exercício, rodados antes num banco novo. */
  setup?: string;
  timeoutMs: number;
}

export type RunnerState = 'idle' | 'loading' | 'ready';

export interface CodeRunnerPort {
  readonly language: Language;
  /** Carrega o runner (sem rodar nada). Devolve o tempo do carregamento em ms (0 se já estava pronto). */
  load(): Promise<number>;
  run(request: RunRequest): Promise<RunResult>;
  state(): RunnerState;
  /** Libera o worker e a memória. */
  dispose(): void;
}

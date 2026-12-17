// O exercício de código como o autor o poria no documento do curso (o tipo `code` do registro de ferramentas, US57).
// É treino: a saída é conferida no navegador do aluno (dá para burlar), por isso não dá XP; quem dá XP é o quiz da missão.

export const LANGUAGES = ['javascript', 'sql', 'python'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Um valor de uma célula do resultado de SQL, já convertido para algo que o JSON e a tela entendem. */
export type Cell = string | number | null;

/** O resultado de uma consulta: os nomes das colunas e as linhas. */
export interface ResultSet {
  columns: string[];
  rows: Cell[][];
}

/** A saída esperada: o texto impresso (JS e Python) ou a tabela devolvida (SQL). */
export type Expected =
  | { kind: 'stdout'; text: string }
  | { kind: 'rows'; result: ResultSet; ordered?: boolean };

export interface Exercise {
  id: string;
  language: Language;
  /** O código com que o editor abre (e o "Recomeçar" volta). */
  starterCode: string;
  /** SQL: os comandos que criam e enchem as tabelas de exemplo, rodados num banco novo a cada execução. */
  setup?: string;
  expected: Expected;
  /** A solução do autor: aparece depois de 3 execuções erradas (decisão do Pablo, 2026-12-17). */
  solution?: string;
  /** O limite de tempo da execução, sem contar o carregamento do runner. */
  timeoutMs?: number;
}

/** Os limites padrão: o Python é mais lento para começar cada execução. */
export const DEFAULT_TIMEOUT_MS: Record<Language, number> = { javascript: 3000, sql: 3000, python: 5000 };
export const MAX_TIMEOUT_MS = 10000;
export const MAX_CODE_LENGTH = 20000;

export function timeoutOf(exercise: Exercise): number {
  const value = exercise.timeoutMs ?? DEFAULT_TIMEOUT_MS[exercise.language];
  return Math.min(Math.max(value, 500), MAX_TIMEOUT_MS);
}

export type ExerciseProblem = 'LANGUAGE' | 'STARTER_TOO_LONG' | 'SETUP_NOT_SQL' | 'EXPECTED_KIND' | 'TIMEOUT_RANGE' | 'SOLUTION_TOO_LONG';

/** O que o validador do documento (TS e PHP, na Etapa 2) recusaria. */
export function problemsOf(exercise: Exercise): ExerciseProblem[] {
  const problems: ExerciseProblem[] = [];
  if (!LANGUAGES.includes(exercise.language)) problems.push('LANGUAGE');
  if (exercise.starterCode.length > MAX_CODE_LENGTH) problems.push('STARTER_TOO_LONG');
  if (exercise.setup !== undefined && exercise.language !== 'sql') problems.push('SETUP_NOT_SQL');
  if ((exercise.language === 'sql') !== (exercise.expected.kind === 'rows')) problems.push('EXPECTED_KIND');
  if (exercise.timeoutMs !== undefined && (exercise.timeoutMs < 500 || exercise.timeoutMs > MAX_TIMEOUT_MS)) problems.push('TIMEOUT_RANGE');
  if ((exercise.solution?.length ?? 0) > MAX_CODE_LENGTH) problems.push('SOLUTION_TOO_LONG');
  return problems;
}

// A conferência da saída. É o que define "certo" para o aluno, então é tolerante ao que não importa: o fim de linha
// do Windows, os espaços no fim das linhas e as linhas em branco no fim. No SQL, os nomes das colunas não diferenciam
// maiúsculas, os números valem pelo valor (1 e 1.0) e a ordem das linhas só conta se o autor pedir (`ordered`).
import type { Cell, Exercise, ResultSet } from './Exercise';
import type { RunResult } from './RunResult';

export type Verdict = 'pass' | 'fail' | 'error' | 'timeout';

export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '');
}

function cellKey(cell: Cell): string {
  if (cell === null) return 'null';
  if (typeof cell === 'number') return `n:${cell}`;
  const asNumber = Number(cell);
  return cell.trim() !== '' && Number.isFinite(asNumber) ? `n:${asNumber}` : `s:${cell}`;
}

const rowKey = (row: Cell[]) => JSON.stringify(row.map(cellKey));

export function sameResult(actual: ResultSet, expected: ResultSet, ordered = false): boolean {
  if (actual.columns.length !== expected.columns.length) return false;
  if (actual.columns.some((c, i) => c.toLowerCase() !== expected.columns[i].toLowerCase())) return false;
  if (actual.rows.length !== expected.rows.length) return false;
  const a = actual.rows.map(rowKey);
  const e = expected.rows.map(rowKey);
  if (!ordered) {
    a.sort();
    e.sort();
  }
  return a.every((key, i) => key === e[i]);
}

export function verdictOf(exercise: Exercise, run: RunResult): Verdict {
  if (run.timedOut) return 'timeout';
  if (run.error !== undefined) return 'error';
  const { expected } = exercise;
  if (expected.kind === 'stdout') return normalizeText(run.stdout) === normalizeText(expected.text) ? 'pass' : 'fail';
  return run.result && sameResult(run.result, expected.result, expected.ordered) ? 'pass' : 'fail';
}

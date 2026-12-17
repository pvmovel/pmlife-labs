import { describe, expect, it } from 'vitest';
import type { Exercise } from '../Domain/Exercise';
import { normalizeText, sameResult, verdictOf } from '../Domain/OutputCheck';

const js: Exercise = { id: 'a', language: 'javascript', starterCode: '', expected: { kind: 'stdout', text: 'Olá\n42' } };
const sqlEx = (ordered?: boolean): Exercise => ({
  id: 'b',
  language: 'sql',
  starterCode: '',
  expected: { kind: 'rows', ordered, result: { columns: ['numero', 'valor'], rows: [['A', 1], ['B', 2.5]] } },
});
const ok = { stdout: '', timedOut: false, ms: 1 };

describe('conferência da saída', () => {
  it('ignora o fim de linha do Windows, os espaços no fim das linhas e as linhas em branco no fim', () => {
    expect(normalizeText('Olá  \r\n42\t\n\n')).toBe('Olá\n42');
    expect(verdictOf(js, { ...ok, stdout: 'Olá \r\n42\n' })).toBe('pass');
  });
  it('não ignora espaço no começo nem diferença de conteúdo', () => {
    expect(verdictOf(js, { ...ok, stdout: ' Olá\n42' })).toBe('fail');
    expect(verdictOf(js, { ...ok, stdout: 'Olá\n43' })).toBe('fail');
  });
  it('erro e limite de tempo vêm antes da conferência', () => {
    expect(verdictOf(js, { ...ok, stdout: 'Olá\n42', error: 'TypeError: x' })).toBe('error');
    expect(verdictOf(js, { ...ok, stdout: 'Olá\n42', timedOut: true })).toBe('timeout');
  });
  it('SQL: as colunas sem diferenciar maiúsculas e os números pelo valor', () => {
    expect(verdictOf(sqlEx(), { ...ok, result: { columns: ['NUMERO', 'Valor'], rows: [['A', '1.0'], ['B', 2.5]] } })).toBe('pass');
  });
  it('SQL: a ordem das linhas só conta quando o autor pede', () => {
    const swapped = { ...ok, result: { columns: ['numero', 'valor'], rows: [['B', 2.5], ['A', 1]] } };
    expect(verdictOf(sqlEx(), swapped)).toBe('pass');
    expect(verdictOf(sqlEx(true), swapped)).toBe('fail');
  });
  it('SQL: coluna a mais, linha a menos ou nenhum resultado não passam', () => {
    expect(verdictOf(sqlEx(), { ...ok, result: { columns: ['numero', 'valor', 'x'], rows: [['A', 1, 0], ['B', 2.5, 0]] } })).toBe('fail');
    expect(verdictOf(sqlEx(), { ...ok, result: { columns: ['numero', 'valor'], rows: [['A', 1]] } })).toBe('fail');
    expect(verdictOf(sqlEx(), ok)).toBe('fail');
  });
  it('SQL: NULL não é o texto "null" nem zero', () => {
    expect(sameResult({ columns: ['a'], rows: [[null]] }, { columns: ['a'], rows: [['null']] })).toBe(false);
    expect(sameResult({ columns: ['a'], rows: [[null]] }, { columns: ['a'], rows: [[0]] })).toBe(false);
  });
});

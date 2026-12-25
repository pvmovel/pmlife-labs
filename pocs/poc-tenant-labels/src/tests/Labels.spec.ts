// O domínio dos nomes (US97): os casos do validador (os mesmos que a Etapa 2 roda no TypeScript e no PHP), os nomes
// resolvidos com o padrão e a troca dos marcadores com a concordância.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyLabels, labelProblems, resolveLabels, tokenProblems, type DocumentTexts, type LabelProblem, type ResolvedLabels } from '../Domain/Labels';

const CASES = join(__dirname, '../../cases');
const sorted = (ps: readonly LabelProblem[]) => [...ps].sort((a, b) => (a.path + a.code).localeCompare(b.path + b.code));

describe('os casos do validador', () => {
  const files = readdirSync(CASES).filter((f) => f.endsWith('.json'));
  it('há casos para todos os códigos', () => {
    const codes = new Set(files.flatMap((f) => (JSON.parse(readFileSync(join(CASES, f), 'utf8')).problems as LabelProblem[]).map((p) => p.code)));
    expect([...codes].sort()).toEqual(['FIELD_NOT_ALLOWED', 'FIELD_REQUIRED', 'FIELD_TYPE', 'LABEL_GENDER_INVALID', 'LABEL_ROLE_UNKNOWN', 'LABEL_TOO_LONG', 'TEXT_KEY_MISSING']);
  });
  for (const file of files) {
    const c = JSON.parse(readFileSync(join(CASES, file), 'utf8')) as { name: string; labels?: unknown; texts: DocumentTexts; problems: LabelProblem[] };
    it(`${file}: ${c.name}`, () => expect(sorted(labelProblems(c.labels, c.texts))).toEqual(sorted(c.problems)));
  }
});

const PT: ResolvedLabels = { course: { one: 'curso', other: 'cursos', gender: 'm' }, phase: { one: 'fase', other: 'fases', gender: 'f' } };
const UNI: ResolvedLabels = { course: { one: 'disciplina', other: 'disciplinas', gender: 'f' }, phase: { one: 'aula', other: 'aulas', gender: 'f' } };
const PREP: ResolvedLabels = { course: { one: 'matéria', other: 'matérias', gender: 'f' }, phase: { one: 'bloco', other: 'blocos', gender: 'm' } };

describe('resolveLabels', () => {
  const texts = { a: 'disciplina', b: 'disciplinas' };
  it('usa os nomes da sede e, no nível que ela não define, o padrão', () => {
    expect(resolveLabels({ course: { oneKey: 'a', otherKey: 'b', gender: 'f' } }, texts, PT)).toEqual({ course: { one: 'disciplina', other: 'disciplinas', gender: 'f' }, phase: PT.phase });
  });
  it('sem o campo, ou com um nome que falta, cai no padrão: a tela nunca mostra uma chave', () => {
    expect(resolveLabels(undefined, texts, PT)).toEqual(PT);
    expect(resolveLabels({ course: { oneKey: 'a', otherKey: 'falta', gender: 'f' } }, texts, PT)).toEqual(PT);
  });
});

describe('applyLabels', () => {
  it('o singular e o plural, como a instituição escreveu, e com a primeira letra maiúscula', () => {
    expect(applyLabels('{@course} · {@courses} · {@Course} · {@Courses}', UNI)).toBe('disciplina · disciplinas · Disciplina · Disciplinas');
    expect(applyLabels('{@Phases}: {count}', PREP)).toBe('Blocos: {count}');
  });
  it('a concordância pelo gênero do nome: a 1ª forma para o masculino, a 2ª para o feminino', () => {
    const text = 'Portal d{@courses:os|as} {@courses} · Metas d{@phase:o|a} {@phase} · {@Phase} {@phase:concluído|concluída}';
    expect(applyLabels(text, PT)).toBe('Portal dos cursos · Metas da fase · Fase concluída');
    expect(applyLabels(text, UNI)).toBe('Portal das disciplinas · Metas da aula · Aula concluída');
    expect(applyLabels(text, PREP)).toBe('Portal das matérias · Metas do bloco · Bloco concluído');
  });
  it('uma forma vazia vale (a contração "num" e "numa", ou nada)', () => {
    expect(applyLabels('Matricule-se n{@course:um|uma} {@course}', PREP)).toBe('Matricule-se numa matéria');
    expect(applyLabels('[{@course:|x}]', PT)).toBe('[]');
  });
  it('os parâmetros comuns ({count}) e os marcadores desconhecidos ou malformados ficam como estão', () => {
    expect(applyLabels('{count} {@area} {@course:o} {@course', PT)).toBe('{count} {@area} {@course:o} {@course');
  });
});

describe('tokenProblems', () => {
  it('aponta o nome desconhecido, a escolha sem o "|" e a chave aberta, e aceita os marcadores certos', () => {
    expect(tokenProblems('Portal d{@courses:os|as} {@Courses} {count}')).toEqual([]);
    expect(tokenProblems('{@area}')).toEqual(['{@area}']);
    expect(tokenProblems('x {@course:o} y')).toHaveLength(1);
    expect(tokenProblems('x {@course')).toHaveLength(1);
  });
});

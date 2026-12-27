import { describe, expect, it } from 'vitest';
import { programStatus, validateProgram, type ProgramDocument } from '../Domain/Program';
import { CASES, docOf, project, SCHOOL } from './cases';

describe('os casos de cases/ (os mesmos do PHP)', () => {
  it('são 26', () => expect(CASES).toHaveLength(26));
  for (const [file, c] of CASES) {
    it(`${file}: ${c.description}`, () => {
      if (c.kind === 'validate') expect(validateProgram(docOf(c))).toEqual(c.expect);
      else {
        const doc = docOf(c);
        expect(validateProgram(doc)).toEqual([]);
        expect(project(programStatus(doc as ProgramDocument, c.completed, c.enrolled))).toEqual(c.expect);
      }
    });
  }
});

describe('o documento', () => {
  it('a entrada que não é objeto, de qualquer tipo', () => {
    for (const input of [null, 'texto', 3, [1]]) expect(validateProgram(input)).toEqual([{ code: 'NOT_AN_OBJECT', at: '' }]);
  });
  it('sem pré-requisitos (ausente, {} ou a lista vazia que o PHP lê de {}) é válido', () => {
    for (const prerequisites of [undefined, {}, []]) expect(validateProgram({ ...SCHOOL, prerequisites })).toEqual([]);
  });
  it('a lista de pré-requisitos no lugar do objeto é recusada', () => {
    expect(validateProgram({ ...SCHOOL, prerequisites: ['logica'] })).toEqual([{ code: 'INVALID_PREREQUISITES', at: 'prerequisites' }]);
  });
  it('o status lista as disciplinas na ordem da cidade: por período, as obrigatórias e depois as optativas', () => {
    const s = programStatus(SCHOOL, [], true);
    expect(s.disciplines.map((d) => `${d.periodId}:${d.kind[0]}:${d.courseId}`)).toEqual([
      'p1:r:logica', 'p1:r:git', 'p1:e:ingles', 'p1:e:design', 'p2:r:javascript', 'p2:r:banco', 'p2:e:acessibilidade', 'p2:e:testes', 'p3:r:projeto',
    ]);
  });
});

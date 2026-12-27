import { describe, expect, it } from 'vitest';
import { cityLayout, heightOf, moveSelection } from '../Domain/City';
import type { ProgramDocument } from '../Domain/Program';
import { SCHOOL } from './cases';

describe('a cidade gerada do documento', () => {
  const city = cityLayout(SCHOOL);

  it('um bairro por período, em sequência ao longo da avenida, sem se sobrepor', () => {
    expect(city.neighborhoods.map((n) => n.periodId)).toEqual(['p1', 'p2', 'p3']);
    const xs = city.neighborhoods.map((n) => n.center[0]);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    for (let i = 1; i < city.neighborhoods.length; i++) {
      const a = city.neighborhoods[i - 1];
      const b = city.neighborhoods[i];
      expect(b.center[0] - b.size[0] / 2).toBeGreaterThan(a.center[0] + a.size[0] / 2);
    }
  });

  it('um prédio por disciplina, dentro do bairro do período dela, sem dois no mesmo lugar', () => {
    expect(city.buildings).toHaveLength(9);
    const spots = new Set(city.buildings.map((b) => b.position.join(',')));
    expect(spots.size).toBe(9);
    for (const b of city.buildings) {
      const n = city.neighborhoods.find((h) => h.periodId === b.periodId)!;
      expect(Math.abs(b.position[0] - n.center[0]) + b.size[0] / 2).toBeLessThanOrEqual(n.size[0] / 2);
      expect(Math.abs(b.position[1] - n.center[1]) + b.size[2] / 2).toBeLessThanOrEqual(n.size[1] / 2);
    }
  });

  it('a obrigatória e a optativa à vista: a optativa é menor e fica atrás, e a altura cresce com as horas', () => {
    const logica = city.buildings.find((b) => b.courseId === 'logica')!;
    const ingles = city.buildings.find((b) => b.courseId === 'ingles')!;
    const projeto = city.buildings.find((b) => b.courseId === 'projeto')!;
    expect(logica.kind).toBe('required');
    expect(ingles.kind).toBe('elective');
    expect(ingles.size[0]).toBeLessThan(logica.size[0]);
    expect(ingles.position[1]).toBeLessThan(logica.position[1]);
    expect(projeto.size[1]).toBeGreaterThan(logica.size[1]);
    expect([heightOf(0), heightOf(20), heightOf(40), heightOf(500)]).toEqual([2, 3, 4, 7]);
  });

  it('determinística: o mesmo documento dá a mesma cidade, e o período a mais vira mais um bairro', () => {
    expect(cityLayout(structuredClone(SCHOOL))).toEqual(city);
    const more: ProgramDocument = { ...SCHOOL, periods: [...SCHOOL.periods, { id: 'p4', title: { 'pt-BR': '4º', 'en-US': '4th' }, required: [], electives: ['extra'], minElectives: 0 }] };
    expect(cityLayout(more).neighborhoods).toHaveLength(4);
  });

  it('as setas andam pelos prédios, e para cima e para baixo trocam de bairro', () => {
    expect(moveSelection(city, null, 'ArrowRight')).toBe('logica');
    expect(moveSelection(city, 'logica', 'ArrowRight')).toBe('git');
    expect(moveSelection(city, 'logica', 'ArrowLeft')).toBe('logica');
    expect(moveSelection(city, 'design', 'ArrowDown')).toBe('javascript');
    expect(moveSelection(city, 'javascript', 'ArrowDown')).toBe('projeto');
    expect(moveSelection(city, 'projeto', 'ArrowDown')).toBe('projeto');
    expect(moveSelection(city, 'testes', 'ArrowUp')).toBe('logica');
    expect(moveSelection(city, 'git', 'End')).toBe('projeto');
    expect(moveSelection(city, 'projeto', 'Home')).toBe('logica');
  });
});

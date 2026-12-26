import { describe, expect, it } from 'vitest';
import { engagementCsv, forViewer, isActive, percent, report, visibility } from '../Domain/Engagement';
import { CASES, courseOf, learnersOf } from './cases';

describe('as regras do painel, pelos casos de cases/ (os mesmos do PHP)', () => {
  it('são 19 casos, numerados em sequência', () => {
    expect(CASES.map(([f]) => f.slice(0, 3))).toEqual(Array.from({ length: 19 }, (_, i) => String(i + 1).padStart(3, '0')));
  });

  for (const [file, c] of CASES) {
    it(`${file}: ${c.description}`, () => {
      if (c.kind === 'report') {
        const r = report(courseOf(c.course), c.cohorts, learnersOf(c.learners), c.now, c.cohortId ?? null);
        expect(r.summary).toEqual(c.expect.summary);
        expect(r.funnel.map((f) => [f.completed, f.percent])).toEqual(c.expect.funnel);
        expect(r.stop).toEqual(c.expect.stop);
        expect(r.cohorts).toEqual(c.expect.cohorts);
        if (c.expect.learners) expect(r.learners.map((l) => [l.name, l.phase, l.lastActivity])).toEqual(c.expect.learners);
      } else if (c.kind === 'percent') {
        for (const [part, whole, want] of c.pairs) expect(percent(part, whole), `${part}/${whole}`).toBe(want);
      } else if (c.kind === 'visibility') {
        for (const [viewer, course, want] of c.checks) expect(visibility(viewer, course), course).toBe(want);
      } else {
        expect(engagementCsv(c.rows)).toBe(c.expect);
      }
    });
  }
});

describe('o que cada papel recebe', () => {
  const [, first] = CASES[0];
  if (first.kind !== 'report') throw new Error('o caso 001 é um relatório');
  const r = report(courseOf(first.course), first.cohorts, learnersOf(first.learners), first.now);

  it('o autor recebe os números sem a lista por aluno, e quem não vê recebe nada', () => {
    expect(r.learners).toHaveLength(20);
    expect(forViewer(r, 'learners')).toBe(r);
    expect(forViewer(r, 'aggregate')).toEqual({ ...r, learners: [] });
    expect(forViewer(r, 'none')).toBeNull();
  });

  it('o momento fora do formato não conta como ação', () => {
    expect(isActive('2026-12-25T12:00:00Z', '2026-12-25 12:00:00', 7)).toBe(false);
    expect(isActive('2026-12-25 12:00:00', 'ontem', 7)).toBe(false);
  });
});

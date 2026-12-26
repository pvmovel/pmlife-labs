// Os casos de cases/ contra as regras do Domain (o PHP roda os mesmos em scripts/verify.php).
import { describe, expect, it } from 'vitest';
import { examConfig, grade, signalsOf, startAttempt, type AttemptState } from '../Domain/Exam';
import { cases, runCase } from './cases';

describe('os casos do simulado (os mesmos do PHP)', () => {
  it('há casos de cada tipo', () => {
    const kinds = cases.map(([, c]) => c.kind);
    expect(kinds.filter((k) => k === 'run').length).toBeGreaterThanOrEqual(20);
    expect(kinds).toContain('grade');
    expect(kinds).toContain('signals');
    expect(kinds).toContain('config');
  });

  for (const [name, c] of cases) {
    it(`${name}: ${c.description}`, () => {
      switch (c.kind) {
        case 'run':
          expect(runCase(c).problems).toEqual([]);
          return;
        case 'grade': {
          const slots = c.answers.map((answer, i) => ({ id: c.keys[i].id, spent: 0, answer, answeredAt: null, flagged: false, closedBy: null }));
          const g = grade(c.keys, slots, c.passPercent);
          expect({ correct: g.correct, total: g.total, score: g.score, passed: g.passed, rooms: g.rooms }).toEqual(c.expect);
          return;
        }
        case 'signals': {
          const state: AttemptState = { ...startAttempt(['q1'], 'A', null, 0), ...c.state };
          expect(signalsOf(state)).toEqual(c.expect);
          return;
        }
        case 'config':
          expect(examConfig(c.raw)).toEqual(c.expect);
      }
    });
  }
});

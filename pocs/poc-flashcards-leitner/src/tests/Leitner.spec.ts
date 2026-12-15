import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, isDay, localDay } from '../Domain/Calendar';
import { DEFAULT_INTERVALS, leitnerScheduler, type Box, type CardState } from '../Domain/Leitner';

const leitner = leitnerScheduler();
const TODAY = '2026-12-15';
const inBox = (box: Box, over: Partial<CardState> = {}): CardState => ({
  cardId: 'git-init',
  box,
  due: TODAY,
  introduced: '2026-12-01',
  reviewedAt: 1,
  reviews: 3,
  lapses: 0,
  ...over,
});

describe('Calendar', () => {
  it('soma dias pela data, atravessando mês, ano e o ano bissexto', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-15', '2027-01-04')).toBe(20);
  });

  it('o dia é a data local do aparelho', () => {
    expect(localDay(new Date(2026, 11, 15, 23, 59))).toBe('2026-12-15');
    expect(localDay(new Date(2026, 11, 16, 0, 0))).toBe('2026-12-16');
  });

  it('só aceita dias que existem', () => {
    expect(isDay('2026-12-15')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('2026-12-15T00:00')).toBe(false);
    expect(isDay(20261215)).toBe(false);
  });
});

describe('Leitner (cenários da US60)', () => {
  it('Cenário: acerto sobe de caixa (da 2 para a 3, voltando na data da caixa 3)', () => {
    const after = leitner.review(inBox(2), { cardId: 'git-init', correct: true, day: TODAY, at: 10 });
    expect(after.box).toBe(3);
    expect(after.due).toBe(addDays(TODAY, DEFAULT_INTERVALS[2]));
    expect(after.due).toBe('2026-12-19');
  });

  it('Cenário: erro volta à primeira caixa (da 4 para a 1, amanhã)', () => {
    const after = leitner.review(inBox(4), { cardId: 'git-init', correct: false, day: TODAY, at: 10 });
    expect(after.box).toBe(1);
    expect(after.due).toBe('2026-12-16');
    expect(after.lapses).toBe(1);
  });
});

describe('Leitner (regras)', () => {
  it('cada caixa tem o seu intervalo: 1, 2, 4, 8 e 16 dias', () => {
    const dues = ([1, 2, 3, 4] as Box[]).map((b) => daysBetween(TODAY, leitner.review(inBox(b), { cardId: 'git-init', correct: true, day: TODAY, at: 1 }).due));
    expect(dues).toEqual([2, 4, 8, 16]);
  });

  it('o cartão novo entra na caixa 1: o acerto o leva à 2; o erro o deixa na 1', () => {
    const right = leitner.review(undefined, { cardId: 'git-add', correct: true, day: TODAY, at: 5 });
    expect(right).toEqual({ cardId: 'git-add', box: 2, due: '2026-12-17', introduced: TODAY, reviewedAt: 5, reviews: 1, lapses: 0 });
    const wrong = leitner.review(undefined, { cardId: 'git-add', correct: false, day: TODAY, at: 5 });
    expect(wrong).toMatchObject({ box: 1, due: '2026-12-16', lapses: 1 });
  });

  it('na caixa 5, o acerto mantém o cartão nela (dominado) e o devolve em 16 dias', () => {
    const after = leitner.review(inBox(5), { cardId: 'git-init', correct: true, day: TODAY, at: 10 });
    expect(after.box).toBe(5);
    expect(after.due).toBe('2026-12-31');
    expect(leitner.isMastered(after)).toBe(true);
    expect(leitner.isMastered(inBox(4))).toBe(false);
  });

  it('a revisão guarda o dia da primeira vez, conta as revisões e não muda o estado de antes', () => {
    const before = inBox(3);
    const after = leitner.review(before, { cardId: 'git-init', correct: true, day: TODAY, at: 99 });
    expect(after).toMatchObject({ introduced: '2026-12-01', reviews: 4, reviewedAt: 99 });
    expect(before.box).toBe(3);
  });

  it('vence no dia e depois dele, não antes', () => {
    expect(leitner.isDue(inBox(2, { due: TODAY }), TODAY)).toBe(true);
    expect(leitner.isDue(inBox(2, { due: '2026-12-10' }), TODAY)).toBe(true);
    expect(leitner.isDue(inBox(2, { due: '2026-12-16' }), TODAY)).toBe(false);
  });

  it('os intervalos são trocáveis (5 inteiros maiores que zero)', () => {
    const fast = leitnerScheduler([1, 3, 7, 14, 30]);
    expect(fast.review(inBox(4), { cardId: 'git-init', correct: true, day: TODAY, at: 1 }).due).toBe('2027-01-14');
    expect(() => leitnerScheduler([1, 2, 4])).toThrow();
    expect(() => leitnerScheduler([0, 2, 4, 8, 16])).toThrow();
    expect(() => leitnerScheduler([1, 2.5, 4, 8, 16])).toThrow();
  });
});

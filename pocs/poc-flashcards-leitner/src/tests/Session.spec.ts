import { describe, expect, it } from 'vitest';
import { leitnerScheduler, type Box, type CardState } from '../Domain/Leitner';
import { answer, boxCounts, dailySession, forecast, readProgress, type Progress } from '../Domain/Session';

const leitner = leitnerScheduler();
const TODAY = '2026-12-15';
const IDS = Array.from({ length: 30 }, (_, i) => `c${String(i).padStart(2, '0')}`);
const state = (cardId: string, box: Box, due: string, introduced = '2026-12-01'): CardState => ({ cardId, box, due, introduced, reviewedAt: 1, reviews: 1, lapses: 0 });

describe('a sessão do dia', () => {
  it('baralho novo: só os 10 primeiros novos, na ordem do baralho', () => {
    const s = dailySession(IDS, {}, TODAY, leitner);
    expect(s.due).toEqual([]);
    expect(s.fresh).toEqual(IDS.slice(0, 10));
  });

  it('os vencidos vêm primeiro, da caixa mais baixa e do mais atrasado; os do futuro ficam fora', () => {
    const p: Progress = {
      c00: state('c00', 3, '2026-12-14'),
      c01: state('c01', 1, '2026-12-15'),
      c02: state('c02', 3, '2026-12-10'),
      c03: state('c03', 2, '2026-12-16'),
      c04: state('c04', 1, '2026-12-12'),
    };
    expect(dailySession(IDS, p, TODAY, leitner).due).toEqual(['c04', 'c01', 'c02', 'c00']);
  });

  it('o limite de novos conta os que já entraram hoje', () => {
    const p: Progress = Object.fromEntries(IDS.slice(0, 4).map((id) => [id, state(id, 2, '2026-12-17', TODAY)]));
    const s = dailySession(IDS, p, TODAY, leitner);
    expect(s.fresh).toEqual(IDS.slice(4, 10));
    expect(dailySession(IDS, p, TODAY, leitner, { newPerDay: 3 }).fresh).toEqual([]);
    expect(dailySession(IDS, p, '2026-12-16', leitner).fresh).toHaveLength(10);
  });

  it('o limite vai de 0 a 50', () => {
    expect(dailySession(IDS, {}, TODAY, leitner, { newPerDay: 0 }).fresh).toEqual([]);
    expect(() => dailySession(IDS, {}, TODAY, leitner, { newPerDay: 51 })).toThrow();
    expect(() => dailySession(IDS, {}, TODAY, leitner, { newPerDay: -1 })).toThrow();
  });

  it('o cartão que saiu do baralho não entra na sessão', () => {
    const p: Progress = { gone: state('gone', 1, '2026-12-01') };
    expect(dailySession(IDS, p, TODAY, leitner).due).toEqual([]);
  });

  it('um dia inteiro de estudo: os novos entram, e quem errou volta amanhã, quem acertou depois de amanhã', () => {
    let p: Progress = {};
    const s = dailySession(IDS, p, TODAY, leitner);
    s.fresh.forEach((id, i) => (p = answer(p, leitner, { cardId: id, correct: i % 2 === 0, day: TODAY, at: i })));
    expect(dailySession(IDS, p, TODAY, leitner)).toEqual({ due: [], fresh: [] });
    const tomorrow = dailySession(IDS, p, '2026-12-16', leitner);
    expect(tomorrow.due).toEqual(['c01', 'c03', 'c05', 'c07', 'c09']);
    expect(tomorrow.fresh).toEqual(IDS.slice(10, 20));
    expect(dailySession(IDS, p, '2026-12-17', leitner).due).toHaveLength(10);
  });
});

describe('as caixas e a previsão', () => {
  it('conta os novos e os de cada caixa', () => {
    const p: Progress = { c00: state('c00', 1, TODAY), c01: state('c01', 5, TODAY), c02: state('c02', 5, TODAY) };
    expect(boxCounts(IDS, p)).toEqual({ fresh: 27, boxes: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 2 } });
  });

  it('a previsão junta os atrasados no primeiro dia e ignora o que vence depois do último', () => {
    const p: Progress = {
      c00: state('c00', 1, '2026-12-10'),
      c01: state('c01', 1, TODAY),
      c02: state('c02', 2, '2026-12-17'),
      c03: state('c03', 5, '2027-01-30'),
    };
    const f = forecast(IDS, p, TODAY, 5);
    expect(f.map((d) => d.day)).toEqual(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']);
    expect(f.map((d) => d.count)).toEqual([2, 0, 1, 0, 0]);
  });
});

describe('o progresso lido do aparelho', () => {
  it('fica a linha válida e sai a que está fora do formato', () => {
    const good = state('c00', 2, TODAY);
    const raw = {
      c00: good,
      c01: { ...state('c01', 2, TODAY), box: 6 },
      c02: { ...state('c02', 2, TODAY), due: '2026-02-30' },
      c03: { ...state('c03', 2, TODAY), cardId: 'outro' },
      c04: { ...state('c04', 2, TODAY), reviews: -1 },
      c05: 'lixo',
    };
    expect(readProgress(raw)).toEqual({ c00: good });
    expect(readProgress(null)).toEqual({});
    expect(readProgress([good])).toEqual({});
  });
});

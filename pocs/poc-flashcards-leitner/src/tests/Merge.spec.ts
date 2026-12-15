// A junção do progresso entre aparelhos: as propriedades (comutativa, associativa, idempotente) e 300 histórias
// aleatórias com 3 aparelhos, revisões sem rede, sincronizações em qualquer ordem, respostas perdidas e repetidas e
// relógios empatados. No fim, todos chegam ao mesmo estado: em cada cartão, a revisão mais recente.
import { describe, expect, it } from 'vitest';
import { addDays } from '../Domain/Calendar';
import { leitnerScheduler, type CardState } from '../Domain/Leitner';
import { mergeProgress, newer } from '../Domain/Merge';
import { answer, type Progress } from '../Domain/Session';

const leitner = leitnerScheduler();
const CARDS = ['a', 'b', 'c', 'd', 'e', 'f'];

/** Gerador com semente (mulberry32): a história que falhar pode ser repetida pela semente. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomProgress(rand: () => number): Progress {
  let p: Progress = {};
  for (let i = 0; i < 12; i++) {
    const cardId = CARDS[Math.floor(rand() * CARDS.length)];
    p = answer(p, leitner, { cardId, correct: rand() < 0.6, day: addDays('2026-12-01', Math.floor(rand() * 10)), at: Math.floor(rand() * 20) });
  }
  return p;
}

describe('mergeProgress', () => {
  it('vale a revisão mais recente de cada cartão, e o cartão de um lado só entra como está', () => {
    const old: CardState = { cardId: 'a', box: 4, due: '2026-12-20', introduced: '2026-12-01', reviewedAt: 100, reviews: 5, lapses: 0 };
    const recent: CardState = { ...old, box: 1, due: '2026-12-16', reviewedAt: 200, reviews: 6, lapses: 1 };
    const onlyB: CardState = { ...old, cardId: 'b' };
    expect(mergeProgress({ a: old }, { a: recent, b: onlyB })).toEqual({ a: recent, b: onlyB });
    expect(mergeProgress({ a: recent }, { a: old })).toEqual({ a: recent });
  });

  it('no empate de relógio, os dois lados escolhem o mesmo', () => {
    const x: CardState = { cardId: 'a', box: 2, due: '2026-12-17', introduced: '2026-12-15', reviewedAt: 50, reviews: 1, lapses: 0 };
    const y: CardState = { ...x, box: 1, due: '2026-12-16', lapses: 1 };
    expect(newer(x, y)).toBe(newer(y, x));
  });

  it('é comutativa, associativa e idempotente (200 trios aleatórios)', () => {
    const rand = rng(7);
    for (let i = 0; i < 200; i++) {
      const [a, b, c] = [randomProgress(rand), randomProgress(rand), randomProgress(rand)];
      expect(mergeProgress(a, b)).toEqual(mergeProgress(b, a));
      expect(mergeProgress(mergeProgress(a, b), c)).toEqual(mergeProgress(a, mergeProgress(b, c)));
      expect(mergeProgress(a, a)).toEqual(a);
      expect(mergeProgress(mergeProgress(a, b), b)).toEqual(mergeProgress(a, b));
    }
  });

  it('300 histórias com 3 aparelhos sem rede, sincronização fora de ordem e respostas perdidas convergem', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rand = rng(seed);
      const devices: Progress[] = [{}, {}, {}];
      let server: Progress = {};
      const written: CardState[] = [];
      let clock = 0;
      for (let step = 0; step < 60; step++) {
        const d = Math.floor(rand() * devices.length);
        const roll = rand();
        if (roll < 0.6) {
          // Revisão sem rede; às vezes o relógio empata com a revisão anterior (outro aparelho, mesmo milissegundo).
          if (rand() < 0.85) clock += 1 + Math.floor(rand() * 3);
          const cardId = CARDS[Math.floor(rand() * CARDS.length)];
          devices[d] = answer(devices[d], leitner, { cardId, correct: rand() < 0.65, day: addDays('2026-12-01', Math.floor(clock / 10)), at: clock });
          written.push(devices[d][cardId]);
        } else if (roll < 0.8) {
          // Envio que chega ao servidor, mas a resposta se perde: o aparelho não recebe nada.
          server = mergeProgress(server, devices[d]);
        } else {
          // Sincronização completa, às vezes repetida.
          server = mergeProgress(server, devices[d]);
          devices[d] = mergeProgress(devices[d], server);
          if (rand() < 0.3) devices[d] = mergeProgress(devices[d], server);
        }
      }
      // Rede de volta: duas rodadas de sincronização de todos.
      for (let round = 0; round < 2; round++) {
        for (let d = 0; d < devices.length; d++) {
          server = mergeProgress(server, devices[d]);
          devices[d] = mergeProgress(devices[d], server);
        }
      }
      const expected: Record<string, CardState> = {};
      for (const s of written) expected[s.cardId] = expected[s.cardId] ? newer(expected[s.cardId], s) : s;
      for (const device of devices) expect(device, `semente ${seed}`).toEqual(expected);
      expect(server, `semente ${seed}`).toEqual(expected);
    }
  });
});

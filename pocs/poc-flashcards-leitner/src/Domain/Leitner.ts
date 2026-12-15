// O método Leitner (Sebastian Leitner, 1972) em TypeScript puro, atrás de uma porta (`SchedulerPort`): o produto pode
// trocar o agendador pelo FSRS (`ts-fsrs`, MIT) sem mexer na sessão, na junção nem na tela (Open/Closed).
//
// A regra: 5 caixas. O cartão novo entra na caixa 1. Acertou, sobe uma caixa; errou, volta para a 1. Cada caixa tem o
// seu intervalo, e o cartão volta no dia de hoje mais o intervalo da caixa em que ficou. Na caixa 5, o acerto mantém o
// cartão nela ("dominado") e o devolve no intervalo dela. Só existem duas respostas (acertei e errei): os botões
// fácil/médio/difícil são do SM-2 e do FSRS, não do Leitner.
import { addDays, type Day } from './Calendar';

/** As caixas do Leitner. */
export const BOXES = [1, 2, 3, 4, 5] as const;
export type Box = (typeof BOXES)[number];

/** O intervalo, em dias, de cada caixa (a posição 0 é a caixa 1). O padrão dobra a cada caixa. */
export const DEFAULT_INTERVALS: readonly number[] = [1, 2, 4, 8, 16];

/** O estado de um cartão para um aluno. É uma linha por cartão: o que o aparelho guarda e o que sincroniza. */
export interface CardState {
  cardId: string;
  box: Box;
  /** O dia em que o cartão volta. */
  due: Day;
  /** O dia da primeira revisão (conta o limite de cartões novos por dia). */
  introduced: Day;
  /** O instante da última revisão, em ms desde 1970 (decide a junção entre aparelhos). */
  reviewedAt: number;
  /** Quantas revisões no total. */
  reviews: number;
  /** Quantas vezes o cartão voltou para a caixa 1 por erro. */
  lapses: number;
}

/** Uma resposta do aluno a um cartão. */
export interface Answer {
  cardId: string;
  correct: boolean;
  /** O dia do aluno. */
  day: Day;
  /** O instante da resposta, em ms. */
  at: number;
}

/** A porta do agendador: o Leitner hoje, o FSRS amanhã. */
export interface SchedulerPort {
  /** O estado depois da resposta; sem estado, o cartão é novo. */
  review(state: CardState | undefined, answer: Answer): CardState;
  /** Se o cartão já venceu no dia dado. */
  isDue(state: CardState, day: Day): boolean;
  /** Se o cartão é dado como dominado. */
  isMastered(state: CardState): boolean;
}

/** O agendador Leitner, com os intervalos de cada caixa (5 números inteiros maiores que zero). */
export function leitnerScheduler(intervals: readonly number[] = DEFAULT_INTERVALS): SchedulerPort {
  if (intervals.length !== BOXES.length || intervals.some((n) => !Number.isInteger(n) || n < 1)) {
    throw new Error('o Leitner precisa de 5 intervalos inteiros maiores que zero');
  }
  const last = BOXES[BOXES.length - 1];
  return {
    review(state, { cardId, correct, day, at }) {
      const from: Box = state?.box ?? 1;
      // O cartão novo é visto pela primeira vez na caixa 1: o acerto já o leva para a 2.
      const box: Box = correct ? (Math.min(from + 1, last) as Box) : 1;
      return {
        cardId,
        box,
        due: addDays(day, intervals[box - 1]),
        introduced: state?.introduced ?? day,
        reviewedAt: at,
        reviews: (state?.reviews ?? 0) + 1,
        lapses: (state?.lapses ?? 0) + (correct ? 0 : 1),
      };
    },
    isDue: (state, day) => state.due <= day,
    isMastered: (state) => state.box === last,
  };
}

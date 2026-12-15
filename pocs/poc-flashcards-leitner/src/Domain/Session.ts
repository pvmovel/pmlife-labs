// A sessão do dia: os cartões vencidos primeiro (da caixa mais baixa, a do que o aluno sabe menos, e o vencido há mais
// tempo antes), depois os novos, até o limite de novos por dia. O limite segura a pilha: cada cartão novo volta várias
// vezes nas semanas seguintes, e 10 por dia já dão ~50 revisões diárias quando o baralho anda.
import { addDays, isDay, type Day } from './Calendar';
import { BOXES, type Answer, type Box, type CardState, type SchedulerPort } from './Leitner';

/** Os novos por dia no padrão. */
export const DEFAULT_NEW_PER_DAY = 10;

/** O estado de todos os cartões de um aluno, pelo id do cartão. */
export type Progress = Readonly<Record<string, CardState>>;

export interface SessionOptions {
  /** Quantos cartões novos por dia (0 a 50). */
  newPerDay?: number;
}

/** Os cartões da sessão de hoje, na ordem em que aparecem. */
export interface DailySession {
  due: string[];
  fresh: string[];
}

/** Monta a sessão do dia a partir dos ids do baralho, na ordem do baralho. */
export function dailySession(
  cardIds: readonly string[],
  progress: Progress,
  day: Day,
  scheduler: SchedulerPort,
  { newPerDay = DEFAULT_NEW_PER_DAY }: SessionOptions = {},
): DailySession {
  if (!Number.isInteger(newPerDay) || newPerDay < 0 || newPerDay > 50) throw new Error('newPerDay vai de 0 a 50');
  const inDeck = new Set(cardIds);
  const states = Object.values(progress).filter((s) => inDeck.has(s.cardId));
  const due = states
    .filter((s) => scheduler.isDue(s, day))
    .sort((a, b) => a.box - b.box || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || cardIds.indexOf(a.cardId) - cardIds.indexOf(b.cardId))
    .map((s) => s.cardId);
  const introducedToday = states.filter((s) => s.introduced === day).length;
  const room = Math.max(0, newPerDay - introducedToday);
  const fresh = cardIds.filter((id) => !progress[id]).slice(0, room);
  return { due, fresh };
}

/**
 * Lê o progresso guardado no aparelho (ou vindo do servidor) sem confiar nele: a linha com campo fora do formato é
 * descartada (o cartão volta a ser novo), e o resto fica.
 */
export function readProgress(raw: unknown): Progress {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, CardState> = {};
  for (const [id, s] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof s !== 'object' || s === null) continue;
    const v = s as Record<string, unknown>;
    const count = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
    if (
      v.cardId === id &&
      BOXES.includes(v.box as Box) &&
      isDay(v.due) &&
      isDay(v.introduced) &&
      Number.isFinite(v.reviewedAt) &&
      count(v.reviews) &&
      count(v.lapses)
    ) {
      out[id] = { cardId: id, box: v.box as Box, due: v.due, introduced: v.introduced, reviewedAt: v.reviewedAt as number, reviews: v.reviews as number, lapses: v.lapses as number };
    }
  }
  return out;
}

/** Aplica uma resposta ao progresso, sem mudar o original. */
export function answer(progress: Progress, scheduler: SchedulerPort, a: Answer): Progress {
  return { ...progress, [a.cardId]: scheduler.review(progress[a.cardId], a) };
}

/** Quantos cartões em cada caixa, e quantos ainda novos. */
export function boxCounts(cardIds: readonly string[], progress: Progress): { fresh: number; boxes: Record<Box, number> } {
  const boxes = Object.fromEntries(BOXES.map((b) => [b, 0])) as Record<Box, number>;
  let fresh = 0;
  for (const id of cardIds) {
    const s = progress[id];
    if (s) boxes[s.box] += 1;
    else fresh += 1;
  }
  return { fresh, boxes };
}

/** Quantos cartões vencem em cada um dos próximos `days` dias; o primeiro dia junta os já vencidos. */
export function forecast(cardIds: readonly string[], progress: Progress, day: Day, days: number): { day: Day; count: number }[] {
  const out = Array.from({ length: days }, (_, i) => ({ day: addDays(day, i), count: 0 }));
  const last = out[out.length - 1]?.day;
  for (const id of cardIds) {
    const s = progress[id];
    if (!s || !last || s.due > last) continue;
    const at = s.due <= day ? 0 : out.findIndex((d) => d.day === s.due);
    out[at].count += 1;
  }
  return out;
}

// A junção do progresso de dois aparelhos (o celular e o computador do mesmo aluno, cada um revisando sem rede).
//
// Vale, em cada cartão, a revisão mais recente (um registro "o último que escreve ganha", por cartão). A junção é
// comutativa, associativa e idempotente, então os aparelhos e o servidor chegam ao mesmo estado em qualquer ordem de
// sincronização, com ou sem respostas perdidas ou repetidas (o mesmo critério do ADR-008 para as missões).
//
// Por que não refazer o histórico de respostas? Duas revisões do mesmo cartão em aparelhos diferentes partem do mesmo
// estado, sem uma saber da outra: refazer as duas em ordem subiria o cartão duas caixas por um acerto só de cada lado.
// A mais recente é a melhor leitura do que o aluno sabe agora, e cabe numa linha por cartão no banco
// (`INSERT … ON DUPLICATE KEY UPDATE` com a mesma comparação, no MySQL 5.7).
import type { CardState } from './Leitner';
import type { Progress } from './Session';

/** Diz qual dos dois estados do mesmo cartão vence: o mais recente; no empate, uma ordem fixa sobre os campos. */
export function newer(a: CardState, b: CardState): CardState {
  if (a.reviewedAt !== b.reviewedAt) return a.reviewedAt > b.reviewedAt ? a : b;
  // Empate de relógio (raro): a ordem fixa garante a mesma escolha nos dois lados.
  const key = (s: CardState) => [s.reviews, s.box, s.due, s.introduced, s.lapses].join('|');
  return key(a) >= key(b) ? a : b;
}

/** Junta dois progressos: os cartões de um e de outro, com a revisão mais recente de cada. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  const out: Record<string, CardState> = { ...a };
  for (const [id, state] of Object.entries(b)) out[id] = out[id] ? newer(out[id], state) : state;
  return out;
}

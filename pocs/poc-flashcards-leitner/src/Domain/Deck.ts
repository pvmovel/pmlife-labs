// O baralho como documento: o que o autor escreve no editor e o produto guarda no curso (a entrada `flashcards` do
// registro de ferramentas da US57). Cada cartão tem frente e verso nos dois idiomas. O validador devolve todos os
// problemas de uma vez, cada um com o código e o caminho (JSON Pointer), para o editor levar ao campo.

export const LANGUAGES = ['pt-BR', 'en-US'] as const;
export type Language = (typeof LANGUAGES)[number];
export type Texts = Record<Language, string>;

export interface Card {
  id: string;
  front: Texts;
  back: Texts;
}

export interface Deck {
  id: string;
  title: Texts;
  cards: Card[];
}

/** Os limites do baralho. */
export const MAX_CARDS = 200;
export const MAX_TEXT = 280;
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

export type ProblemCode =
  | 'DECK_INVALID'
  | 'DECK_ID_INVALID'
  | 'DECK_EMPTY'
  | 'DECK_TOO_LARGE'
  | 'CARD_ID_INVALID'
  | 'CARD_ID_DUPLICATE'
  | 'TEXT_MISSING'
  | 'TEXT_TOO_LONG';

export interface Problem {
  code: ProblemCode;
  path: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function checkTexts(value: unknown, path: string, problems: Problem[]): void {
  for (const lang of LANGUAGES) {
    const text = isObject(value) ? value[lang] : undefined;
    if (typeof text !== 'string' || text.trim() === '') problems.push({ code: 'TEXT_MISSING', path: `${path}/${lang}` });
    else if ([...text].length > MAX_TEXT) problems.push({ code: 'TEXT_TOO_LONG', path: `${path}/${lang}` });
  }
}

/** Confere um baralho vindo de fora (JSON). Sem problemas, ele é um `Deck`. */
export function validateDeck(doc: unknown): Problem[] {
  if (!isObject(doc)) return [{ code: 'DECK_INVALID', path: '' }];
  const problems: Problem[] = [];
  if (typeof doc.id !== 'string' || !ID.test(doc.id)) problems.push({ code: 'DECK_ID_INVALID', path: '/id' });
  checkTexts(doc.title, '/title', problems);
  if (!Array.isArray(doc.cards)) return [...problems, { code: 'DECK_INVALID', path: '/cards' }];
  if (doc.cards.length === 0) problems.push({ code: 'DECK_EMPTY', path: '/cards' });
  if (doc.cards.length > MAX_CARDS) problems.push({ code: 'DECK_TOO_LARGE', path: '/cards' });
  const seen = new Set<string>();
  doc.cards.forEach((card: unknown, i: number) => {
    const at = `/cards/${i}`;
    if (!isObject(card)) {
      problems.push({ code: 'DECK_INVALID', path: at });
      return;
    }
    if (typeof card.id !== 'string' || !ID.test(card.id)) problems.push({ code: 'CARD_ID_INVALID', path: `${at}/id` });
    else if (seen.has(card.id)) problems.push({ code: 'CARD_ID_DUPLICATE', path: `${at}/id` });
    else seen.add(card.id);
    checkTexts(card.front, `${at}/front`, problems);
    checkTexts(card.back, `${at}/back`, problems);
  });
  return problems;
}

/** Lê o baralho ou falha com os problemas. */
export function parseDeck(doc: unknown): Deck {
  const problems = validateDeck(doc);
  if (problems.length > 0) throw new Error(`baralho inválido: ${problems.map((p) => `${p.code} ${p.path}`).join(', ')}`);
  return doc as Deck;
}

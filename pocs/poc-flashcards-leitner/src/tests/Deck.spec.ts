import { describe, expect, it } from 'vitest';
import deck from '../Content/decks/git-terminal.json';
import { MAX_CARDS, MAX_TEXT, parseDeck, validateDeck } from '../Domain/Deck';

const texts = (s: string) => ({ 'pt-BR': s, 'en-US': s });
const card = (id: string) => ({ id, front: texts('frente'), back: texts('verso') });
const doc = (over: Record<string, unknown> = {}) => ({ id: 'baralho', title: texts('Baralho'), cards: [card('um'), card('dois')], ...over });

describe('o baralho', () => {
  it('o baralho da demo é válido: 20 cartões nos dois idiomas', () => {
    expect(validateDeck(deck)).toEqual([]);
    expect(parseDeck(deck).cards).toHaveLength(20);
  });

  it('o baralho certo não tem problemas', () => {
    expect(validateDeck(doc())).toEqual([]);
  });

  it('aponta o campo de cada problema, todos de uma vez', () => {
    const bad = doc({
      id: 'Com Espaço',
      cards: [card('um'), card('um'), { id: 'tres', front: { 'pt-BR': 'só em português' }, back: texts(' ') }, { front: texts('a'), back: texts('b') }, 'lixo'],
    });
    expect(validateDeck(bad)).toEqual([
      { code: 'DECK_ID_INVALID', path: '/id' },
      { code: 'CARD_ID_DUPLICATE', path: '/cards/1/id' },
      { code: 'TEXT_MISSING', path: '/cards/2/front/en-US' },
      { code: 'TEXT_MISSING', path: '/cards/2/back/pt-BR' },
      { code: 'TEXT_MISSING', path: '/cards/2/back/en-US' },
      { code: 'CARD_ID_INVALID', path: '/cards/3/id' },
      { code: 'DECK_INVALID', path: '/cards/4' },
    ]);
  });

  it('baralho vazio, grande demais e texto longo demais', () => {
    expect(validateDeck(doc({ cards: [] }))).toEqual([{ code: 'DECK_EMPTY', path: '/cards' }]);
    const many = Array.from({ length: MAX_CARDS + 1 }, (_, i) => card(`c${i}`));
    expect(validateDeck(doc({ cards: many }))).toEqual([{ code: 'DECK_TOO_LARGE', path: '/cards' }]);
    const long = { id: 'um', front: texts('x'.repeat(MAX_TEXT + 1)), back: texts('ok') };
    expect(validateDeck(doc({ cards: [long] }))).toEqual([
      { code: 'TEXT_TOO_LONG', path: '/cards/0/front/pt-BR' },
      { code: 'TEXT_TOO_LONG', path: '/cards/0/front/en-US' },
    ]);
    // O limite é em caracteres, não em bytes: o acento e o emoji contam um.
    expect(validateDeck(doc({ cards: [{ ...long, front: texts('é'.repeat(MAX_TEXT)) }] }))).toEqual([]);
  });

  it('o que não é baralho é recusado inteiro', () => {
    expect(validateDeck(null)).toEqual([{ code: 'DECK_INVALID', path: '' }]);
    expect(validateDeck(doc({ cards: 'x' }))).toEqual([{ code: 'DECK_INVALID', path: '/cards' }]);
    expect(validateDeck(doc({ title: { 'pt-BR': 'só pt' } }))).toEqual([{ code: 'TEXT_MISSING', path: '/title/en-US' }]);
    expect(() => parseDeck(doc({ cards: [] }))).toThrow(/DECK_EMPTY/);
  });
});

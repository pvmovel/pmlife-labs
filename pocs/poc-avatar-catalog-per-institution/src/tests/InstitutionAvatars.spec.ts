import { describe, expect, it } from 'vitest';
import { lookProblems, resolveLook, type AvatarCatalog } from '../Domain/AvatarLook';
import {
  affectedBy,
  availableModels,
  chooseDefault,
  defaultModelOf,
  normalizeSettings,
  notice,
  packState,
  settingsOrAll,
  settingsProblems,
  toggleModel,
  togglePack,
  type AvatarSettings,
} from '../Domain/InstitutionAvatars';

const model = (id: string) => ({ id, pack: id.split(':')[0], file: `${id}.glb`, map: null, height: 1, minY: 0, clips: ['idle', 'walk', 'run'], parts: ['skin', 'top', 'bottom'] as const });
const CATALOG: AvatarCatalog = {
  packs: [
    { id: 'a', author: 'A', title: 'A', license: 'CC0-1.0', filter: 'nearest' },
    { id: 'b', author: 'B', title: 'B', license: 'CC0-1.0', filter: 'linear' },
  ],
  models: ['a:one', 'a:two', 'a:three', 'b:one', 'b:two'].map(model),
  defaultModel: 'a:one',
  palettes: { skin: ['#111', '#222'], clothes: ['#333', '#444', '#555'] },
};
const ONLY_B: AvatarSettings = { enabled: ['b:one', 'b:two'], defaultModel: 'b:two' };

describe('a lista da instituição (US91)', () => {
  it('sem nada salvo vale o catálogo inteiro e o padrão da plataforma', () => {
    expect(availableModels(CATALOG, null)).toHaveLength(5);
    expect(defaultModelOf(CATALOG, null)).toBe('a:one');
    expect(settingsOrAll(CATALOG, null)).toEqual({ enabled: ['a:one', 'a:two', 'a:three', 'b:one', 'b:two'], defaultModel: 'a:one' });
  });

  it('com a lista salva, só os liberados e o padrão da instituição (o da plataforma pode ficar de fora)', () => {
    expect(availableModels(CATALOG, ONLY_B).map((m) => m.id)).toEqual(['b:one', 'b:two']);
    expect(defaultModelOf(CATALOG, ONLY_B)).toBe('b:two');
  });

  it('recusa a lista vazia, o personagem que não existe e o padrão fora da lista', () => {
    expect(settingsProblems(CATALOG, ONLY_B)).toEqual([]);
    expect(settingsProblems(CATALOG, { enabled: [], defaultModel: 'a:one' })).toEqual(['LIST_EMPTY', 'DEFAULT_NOT_ENABLED']);
    expect(settingsProblems(CATALOG, { enabled: ['a:one', 'z:nope'], defaultModel: 'a:one' })).toEqual(['MODEL_UNKNOWN']);
    expect(settingsProblems(CATALOG, { enabled: ['a:one'], defaultModel: 'z:nope' })).toEqual(['MODEL_UNKNOWN']);
    expect(settingsProblems(CATALOG, { enabled: ['a:two'], defaultModel: 'a:one' })).toEqual(['DEFAULT_NOT_ENABLED']);
  });

  it('grava sem repetidos e na ordem do catálogo', () => {
    expect(normalizeSettings(CATALOG, { enabled: ['b:two', 'a:one', 'b:two'], defaultModel: 'a:one' }).enabled).toEqual(['a:one', 'b:two']);
  });

  it('o padrão não sai da lista: para tirá-lo, outro padrão antes', () => {
    expect(toggleModel(ONLY_B, 'b:two')).toBe(ONLY_B);
    expect(toggleModel(ONLY_B, 'b:one').enabled).toEqual(['b:two']);
    expect(toggleModel(ONLY_B, 'a:one').enabled).toEqual(['b:one', 'b:two', 'a:one']);
    expect(chooseDefault(ONLY_B, 'a:one')).toBe(ONLY_B); // fora da lista: não muda
    expect(chooseDefault(ONLY_B, 'b:one').defaultModel).toBe('b:one');
  });

  it('o atalho do pacote: marca todos, e com todos marcados desmarca todos menos o padrão', () => {
    expect(packState(CATALOG, ONLY_B.enabled, 'a')).toBe('none');
    expect(packState(CATALOG, ['a:one'], 'a')).toBe('some');
    const withA = togglePack(CATALOG, ONLY_B, 'a');
    expect(packState(CATALOG, withA.enabled, 'a')).toBe('all');
    expect(togglePack(CATALOG, withA, 'a').enabled).toEqual(['b:one', 'b:two']);
    expect(togglePack(CATALOG, ONLY_B, 'b').enabled).toEqual(['b:two']); // o padrão fica
    expect(togglePack(CATALOG, { enabled: ['a:one', 'b:one'], defaultModel: 'a:one' }, 'b').enabled).toEqual(['a:one', 'b:one', 'b:two']);
  });

  it('o desliberado vira o padrão da instituição com as mesmas cores; a escolha quebrada vira o padrão sem cores', () => {
    expect(resolveLook(CATALOG, 'a:two|1|2|0', ONLY_B)).toEqual({ model: 'b:two', skin: 1, top: 2, bottom: 0 });
    expect(resolveLook(CATALOG, 'b:one||1|', ONLY_B)).toEqual({ model: 'b:one', skin: null, top: 1, bottom: null });
    expect(resolveLook(CATALOG, 'lixo', ONLY_B)).toEqual({ model: 'b:two', skin: null, top: null, bottom: null });
    expect(resolveLook(CATALOG, null, null).model).toBe('a:one');
  });

  it('o aluno não salva um personagem fora da lista (MODEL_NOT_ENABLED)', () => {
    expect(lookProblems(CATALOG, 'a:two|||', ONLY_B)).toEqual(['MODEL_NOT_ENABLED']);
    expect(lookProblems(CATALOG, 'b:one|||', ONLY_B)).toEqual([]);
    expect(lookProblems(CATALOG, 'a:two|||', null)).toEqual([]);
  });

  it('conta os alunos que a lista nova tira do personagem deles', () => {
    const looks = [
      { person: 'Ana', look: 'a:two|1||' },
      { person: 'Bia', look: 'b:one|||' },
      { person: 'Caio', look: 'quebrado' },
      { person: 'Duda', look: 'z:nope|||' },
    ];
    expect(affectedBy(CATALOG, null, ONLY_B, looks).map((s) => s.person)).toEqual(['Ana']);
    expect(affectedBy(CATALOG, ONLY_B, { enabled: ['b:two'], defaultModel: 'b:two' }, looks).map((s) => s.person)).toEqual(['Bia']);
    // Quem já estava fora da lista antes não conta de novo.
    expect(affectedBy(CATALOG, ONLY_B, ONLY_B, looks)).toEqual([]);
  });

  it('o aviso ao entrar: só para quem perdeu um personagem que existe; some quando a escolha volta a valer', () => {
    expect(notice(CATALOG, 'a:two|1||', ONLY_B)).toEqual({ lost: 'a:two', now: 'b:two' });
    expect(notice(CATALOG, 'b:one|||', ONLY_B)).toBeNull();
    expect(notice(CATALOG, null, ONLY_B)).toBeNull();
    expect(notice(CATALOG, 'quebrado', ONLY_B)).toBeNull();
    expect(notice(CATALOG, 'a:two|1||', null)).toBeNull();
  });
});

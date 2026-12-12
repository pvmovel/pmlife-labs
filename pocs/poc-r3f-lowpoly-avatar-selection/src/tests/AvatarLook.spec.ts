// A escolha do avatar (US65), no domínio: o texto curto que viaja, as regras do catálogo, a lista liberada pela
// instituição (o gancho da US91), o retorno ao padrão com as mesmas cores e a animação pelo movimento.
import { describe, expect, it } from 'vitest';
import {
  availableModels,
  cycleColor,
  cycleModel,
  decodeLook,
  defaultLook,
  encodeLook,
  fitLook,
  LOOK_MAX,
  lookProblems,
  motionFor,
  resolveLook,
  toCatalog,
  type AvatarCatalog,
  type AvatarModel,
} from '../Domain/AvatarLook';

const model = (id: string, parts: AvatarModel['parts'] = ['skin', 'top', 'bottom']): AvatarModel => ({
  id,
  pack: id.split(':')[0],
  file: `${id.replace(':', '-')}.glb`,
  map: null,
  height: 1,
  minY: 0,
  clips: ['idle', 'walk', 'run'],
  parts,
  meanLuma: { skin: 0.5, top: 0.5, bottom: 0.5 },
  draws: 1,
  triangles: 100,
});
const pack = (id: string) => ({ id, author: id, title: id, url: `https://example.test/${id}`, license: 'CC0-1.0', filter: 'nearest' as const });
const CATALOG: AvatarCatalog = toCatalog(
  { packs: [pack('kenney'), pack('kaykit')], models: [model('kenney:female-b'), model('kenney:robot', ['top', 'bottom']), model('kaykit:mage'), model('kaykit:knight')] },
  { defaultModel: 'kenney:female-b', palettes: { skin: ['#111111', '#222222'], clothes: ['#aa0000', '#00aa00', '#0000aa'] } },
);

describe('o catálogo', () => {
  it('confere o padrão, os ids e os clipes ao abrir', () => {
    expect(() => toCatalog({ packs: [pack('kenney')], models: [model('kenney:a')] }, { defaultModel: 'kenney:b', palettes: CATALOG.palettes })).toThrow(/padrão/);
    expect(() => toCatalog({ packs: [pack('kenney')], models: [model('kenney:a'), model('kenney:a')] }, { defaultModel: 'kenney:a', palettes: CATALOG.palettes })).toThrow(/repetido/);
    expect(() => toCatalog({ packs: [pack('kenney')], models: [{ ...model('kenney:a'), clips: ['idle', 'walk'] }] }, { defaultModel: 'kenney:a', palettes: CATALOG.palettes })).toThrow(/run/);
    expect(() => toCatalog({ packs: [pack('kenney')], models: [model('outro:a')] }, { defaultModel: 'outro:a', palettes: CATALOG.palettes })).toThrow(/pacote/);
  });
});

describe('a lista liberada pela instituição (gancho da US91)', () => {
  it('sem lista, todos os personagens estão liberados', () => {
    expect(availableModels(CATALOG).map((m) => m.id)).toEqual(['kenney:female-b', 'kenney:robot', 'kaykit:mage', 'kaykit:knight']);
  });
  it('a lista aceita pacotes inteiros e personagens soltos', () => {
    expect(availableModels(CATALOG, ['kaykit']).map((m) => m.id)).toEqual(['kenney:female-b', 'kaykit:mage', 'kaykit:knight']);
    expect(availableModels(CATALOG, ['kaykit:mage']).map((m) => m.id)).toEqual(['kenney:female-b', 'kaykit:mage']);
  });
  it('o padrão da plataforma fica sempre liberado, mesmo com uma lista vazia', () => {
    expect(availableModels(CATALOG, []).map((m) => m.id)).toEqual(['kenney:female-b']);
  });
});

describe('o texto da escolha', () => {
  it('vai e volta sem perder nada, com o campo vazio para a cor original', () => {
    const look = { model: 'kaykit:mage', skin: 1, top: null, bottom: 2 };
    expect(encodeLook(look)).toBe('kaykit:mage|1||2');
    expect(decodeLook(encodeLook(look))).toEqual(look);
    expect(encodeLook(defaultLook(CATALOG))).toBe('kenney:female-b|||');
  });
  it('recusa o que não tem o formato (e o que passa de 60 caracteres)', () => {
    for (const bad of [null, 42, '', 'kenney', 'kenney:a|1|2', 'Kenney:A|||', 'kenney:a|x||', 'kenney:a|123||', `kenney:${'a'.repeat(LOOK_MAX)}|||`]) expect(decodeLook(bad)).toBeNull();
  });
});

describe('as regras ao salvar (o que o servidor responderia)', () => {
  it('uma escolha certa não tem problema', () => {
    expect(lookProblems(CATALOG, { model: 'kaykit:mage', skin: 0, top: 2, bottom: null })).toEqual([]);
  });
  it('aponta o personagem desconhecido, o fora da lista, a cor fora da paleta e a parte que o personagem não tem', () => {
    expect(lookProblems(CATALOG, { model: 'quaternius:hero', skin: null, top: null, bottom: null })).toEqual(['MODEL_UNKNOWN']);
    expect(lookProblems(CATALOG, { model: 'kaykit:mage', skin: null, top: null, bottom: null }, ['kenney'])).toEqual(['MODEL_NOT_ENABLED']);
    expect(lookProblems(CATALOG, { model: 'kaykit:mage', skin: 2, top: null, bottom: null })).toEqual(['COLOR_OUT_OF_PALETTE']);
    expect(lookProblems(CATALOG, { model: 'kenney:robot', skin: 0, top: null, bottom: null })).toEqual(['PART_NOT_COLORABLE']);
  });
});

describe('a escolha que a cena desenha (nunca falha)', () => {
  it('Gherkin: escolha fora do catálogo volta ao padrão, com as mesmas cores', () => {
    expect(resolveLook(CATALOG, 'kaykit:mage|1|0|2', ['kenney'])).toEqual({ model: 'kenney:female-b', skin: 1, top: 0, bottom: 2 });
    expect(resolveLook(CATALOG, 'pacote-x:nada|1|0|2')).toEqual({ model: 'kenney:female-b', skin: 1, top: 0, bottom: 2 });
  });
  it('texto quebrado vira o padrão; cor fora da paleta, ou de uma parte que o personagem não tem, volta à original', () => {
    expect(resolveLook(CATALOG, 'lixo')).toEqual(defaultLook(CATALOG));
    expect(resolveLook(CATALOG, null)).toEqual(defaultLook(CATALOG));
    expect(resolveLook(CATALOG, 'kaykit:mage|99|1|')).toEqual({ model: 'kaykit:mage', skin: null, top: 1, bottom: null });
    expect(resolveLook(CATALOG, 'kenney:robot|1|1|1')).toEqual({ model: 'kenney:robot', skin: null, top: 1, bottom: 1 });
  });
});

describe('a janela "Meu avatar"', () => {
  it('as setas passam pelos personagens liberados, dando a volta, e guardam as cores', () => {
    const start = { model: 'kenney:female-b', skin: 1, top: 2, bottom: null };
    expect(cycleModel(CATALOG, start, 1).model).toBe('kenney:robot');
    expect(cycleModel(CATALOG, start, -1)).toEqual({ ...start, model: 'kaykit:knight' });
    expect(cycleModel(CATALOG, start, 1, ['kaykit']).model).toBe('kaykit:mage');
  });
  it('a cor passa pela original e por cada cor da paleta', () => {
    let look = defaultLook(CATALOG);
    const seen: (number | null)[] = [];
    for (let i = 0; i < 4; i++) {
      look = cycleColor(CATALOG, look, 'top', 1);
      seen.push(look.top);
    }
    expect(seen).toEqual([0, 1, 2, null]);
    expect(cycleColor(CATALOG, defaultLook(CATALOG), 'skin', -1).skin).toBe(1);
  });
  it('ao salvar, a cor de uma parte que o personagem não tem sai da escolha', () => {
    expect(fitLook(CATALOG, { model: 'kenney:robot', skin: 1, top: 2, bottom: 0 })).toEqual({ model: 'kenney:robot', skin: null, top: 2, bottom: 0 });
  });
});

describe('a animação pelo movimento', () => {
  it('parado, andando ou correndo, pela velocidade', () => {
    expect(motionFor(0)).toBe('idle');
    expect(motionFor(0.1)).toBe('idle');
    expect(motionFor(1.6)).toBe('walk');
    expect(motionFor(4.2)).toBe('run');
    expect(motionFor(2, 1.5)).toBe('run');
  });
});

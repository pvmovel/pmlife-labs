// Os cenários do Gherkin da US90 no domínio: a cidade de antes ganha o padrão, a escolha da cidade, da quadra e do
// prédio, a textura fora do catálogo recusada, a cor lisa por escolha, e as malhas do chão (viradas para cima, com as
// coordenadas em metros e uma malha por textura).
import { describe, expect, it } from 'vitest';
import { toCampus, type Campus } from '../Domain/Campus';
import { cycleBlockSurface, cycleBuildingSurface, cycleCitySurface, nearestBlock, publish, resetSurfaces, showcaseFacades, withUnknownSurface } from '../Domain/Editing';
import { blocksOf } from '../Domain/Streets';
import {
  blockAt,
  blocksByTexture,
  catalogProblems,
  defaultOf,
  filesInUse,
  optionsOf,
  planarUVs,
  rectVertices,
  resolveSurfaces,
  SURFACE_KINDS,
  surfaceProblems,
  toCatalog,
  type Surface,
} from '../Domain/Surfaces';
import none from '../Content/cities/none.json';
import grid3 from '../Content/cities/grid3.json';
import grid5 from '../Content/cities/grid5.json';
import radial from '../Content/cities/radial.json';
import surfaces from '../Content/surfaces.json';

const CATALOG = toCatalog(surfaces);
const CITIES = [none, grid3, grid5, radial].map(toCampus);
const GRID3 = CITIES[1];
const ids = (s: Surface) => s.id;
const codes = (c: Campus) => surfaceProblems(c, CATALOG).map((p) => `${p.code}@${p.path}`);

describe('o catálogo', () => {
  it('tem uma textura padrão por parte: grama, asfalto, calçada de concreto e fachada de concreto', () => {
    expect(catalogProblems(CATALOG)).toEqual([]);
    expect(SURFACE_KINDS.map((k) => defaultOf(CATALOG, k).id)).toEqual(['grama', 'asfalto', 'calcada-de-concreto', 'concreto']);
  });
  it('toda parte tem outras escolhas, e a cor lisa de antes é uma delas', () => {
    for (const k of SURFACE_KINDS) {
      const options = optionsOf(CATALOG, k);
      expect(options.length).toBeGreaterThan(2);
      expect(options.some((s) => !s.file)).toBe(true);
    }
  });
  it('as fachadas: as 4 primeiras continuam, mais 10 modernas, e a lisa por último', () => {
    const facades = optionsOf(CATALOG, 'facade').map(ids);
    expect(facades).toHaveLength(15);
    expect(facades.slice(0, 4)).toEqual(['concreto', 'tijolo', 'vidro', 'reboco']);
    expect(facades.at(-1)).toBe('fachada-lisa');
  });
  it('as fachadas com janelas só levam um toque da cor do prédio (tint: false); tijolo e chapas levam a cor inteira', () => {
    const untinted = CATALOG.filter((s) => s.tint === false).map(ids);
    expect(untinted).toEqual(['vidro', 'vidro-com-brises', 'vidro-escuro', 'vidro-espelhado', 'escritorio-aceso', 'escritorio-com-janelas', 'placas-escuras']);
    expect(CATALOG.filter((s) => s.tint === false).every((s) => s.kind === 'facade' && s.file)).toBe(true);
    // Só o `false` vale: qualquer outro valor é como não ter o campo (a cor inteira).
    const withTrue = toCatalog(surfaces.map((s) => (s.id === 'concreto' ? { ...s, tint: true } : s)));
    expect(withTrue.find((s) => s.id === 'concreto')?.tint).toBeUndefined();
  });
  it('toda textura com arquivo tem as duas resoluções na pasta (512 e 256 px), e a pasta não tem arquivo sobrando', () => {
    const files = new Set(Object.keys(import.meta.glob('../Content/surfaces/*.webp')).map((p) => p.split('/').pop()));
    const expected = new Set([...new Set(CATALOG.flatMap((s) => (s.file ? [s.file] : [])))].flatMap((f) => [`${f}-512.webp`, `${f}-256.webp`]));
    expect(files).toEqual(expected);
  });
  it('um catálogo com dois padrões, sem padrão ou com id repetido é recusado', () => {
    const broken: Surface[] = [...CATALOG, { id: 'grama', kind: 'ground', default: true, tile: 1 }];
    expect(catalogProblems(broken)).toEqual(['id repetido: grama', 'ground: 2 texturas padrão (precisa de 1)']);
    expect(() => toCatalog(CATALOG.filter((s) => s.kind !== 'facade' || !s.default))).toThrow(/facade: 0 texturas padrão/);
  });
});

describe('Gherkin: cidade de antes ganha o padrão', () => {
  it('as 4 cidades, publicadas sem nenhum campo de textura, saem inteiras no padrão, sem problema nenhum', () => {
    for (const c of CITIES) {
      expect(c.surfaces).toBeUndefined();
      expect(codes(c)).toEqual([]);
      const r = resolveSurfaces(c, CATALOG);
      expect([r.ground, r.streets, r.sidewalks].map(ids)).toEqual(['grama', 'asfalto', 'calcada-de-concreto']);
      expect(new Set(Object.values(r.facades).map(ids))).toEqual(new Set(['concreto']));
      expect(r.blocks).toEqual([]);
    }
  });
  it('a cidade sem ruas baixa só 2 arquivos (grama e concreto); a grade, 4', () => {
    expect(filesInUse(resolveSurfaces(CITIES[0], CATALOG), false)).toEqual(['Concrete046', 'Grass004']);
    expect(filesInUse(resolveSurfaces(GRID3, CATALOG), true)).toEqual(['Asphalt033', 'Concrete046', 'Concrete048', 'Grass004']);
  });
});

describe('Gherkin: quadra com textura e prédio com fachada própria', () => {
  it('a prioridade: o prédio ou a quadra, depois a cidade, depois o padrão', () => {
    const block = blocksOf(GRID3)[5];
    const at: [number, number] = [(block.minX + block.maxX) / 2, (block.minZ + block.maxZ) / 2];
    const c: Campus = {
      ...GRID3,
      surfaces: { ground: 'terra', buildings: 'reboco' },
      blocks: [{ at, surface: 'areia' }],
      buildings: GRID3.buildings.map((b, i) => (i === 2 ? { ...b, surface: 'tijolo' } : b)),
    };
    expect(codes(c)).toEqual([]);
    const r = resolveSurfaces(c, CATALOG);
    expect(r.ground.id).toBe('terra');
    expect(r.streets.id).toBe('asfalto'); // não escolhida: o padrão
    expect(r.blocks.map((b) => [b.rect, b.surface.id])).toEqual([[block, 'areia']]);
    expect(r.facades[GRID3.buildings[2].id].id).toBe('tijolo');
    expect(r.facades[GRID3.buildings[0].id].id).toBe('reboco');
  });
  it('a quadra é achada pelo ponto: mexer nas ruas sem tirar o ponto da quadra mantém a escolha', () => {
    const c: Campus = { ...GRID3, blocks: [{ at: [-11, -11], surface: 'areia' }] };
    expect(resolveSurfaces(c, CATALOG).blocks).toHaveLength(1);
    const moved: Campus = { ...c, streets: { layout: 'grid', width: 3, x: [-6, 0, 7.5], z: [-7.5, 0, 7.5] } };
    expect(resolveSurfaces(moved, CATALOG).blocks[0].rect.maxX).toBeCloseTo(-7.5);
  });
});

describe('Gherkin: textura desconhecida recusada', () => {
  it('apontando o campo, na cidade, na quadra e no prédio', () => {
    const c: Campus = {
      ...GRID3,
      surfaces: { ground: 'marmore', streets: 'grama' },
      blocks: [
        { at: [-11, -11], surface: 'asfalto' },
        { at: [0, 0], surface: 'areia' },
        { at: [-12, -12], surface: 'terra' },
      ],
      buildings: GRID3.buildings.map((b, i) => (i === 3 ? { ...b, surface: 'grama' } : b)),
    };
    expect(codes(c)).toEqual([
      'SURFACE_UNKNOWN@/surfaces/ground',
      'SURFACE_WRONG_KIND@/surfaces/streets',
      'SURFACE_WRONG_KIND@/blocks/0/surface',
      'BLOCK_POINT_OUTSIDE@/blocks/1/at',
      'BLOCK_DUPLICATE@/blocks/2/at',
      'SURFACE_WRONG_KIND@/buildings/3/surface',
    ]);
  });
  it('a cidade sem grade não tem quadra: qualquer ponto é recusado', () => {
    expect(codes({ ...CITIES[3], blocks: [{ at: [0, 0], surface: 'areia' }] })).toEqual(['BLOCK_POINT_OUTSIDE@/blocks/0/at']);
  });
  it('a publicação recusa e nada muda', () => {
    const result = publish(withUnknownSurface(GRID3), CATALOG);
    expect(!result.ok && result.problems).toEqual([{ code: 'SURFACE_UNKNOWN', path: '/buildings/0/surface' }]);
    expect(GRID3.buildings[0].surface).toBeUndefined();
  });
  it('o formato errado falha ao ler o documento', () => {
    expect(() => toCampus({ ...grid3, surfaces: { telhado: 'x' } })).toThrow(/surfaces.telhado/);
    expect(() => toCampus({ ...grid3, blocks: [{ at: [1], surface: 'areia' }] })).toThrow(/blocks\/0/);
  });
});

describe('o editor: trocar, voltar ao padrão e a cor lisa por escolha', () => {
  it('G percorre todas as texturas de chão e volta à primeira, até a lisa', () => {
    let c = GRID3;
    const seen: string[] = [];
    for (let i = 0; i < optionsOf(CATALOG, 'ground').length; i++) {
      c = cycleCitySurface(c, CATALOG, 'ground');
      seen.push(c.surfaces!.ground!);
    }
    expect(seen).toEqual(['terra', 'areia', 'piso-de-pedra', 'chao-liso', 'grama']);
  });
  it('a quadra: a mais perto do avatar; "como o chão" ➔ cada textura ➔ "como o chão"', () => {
    expect(nearestBlock(GRID3, 1, 12.5)).toBe(blockAt(GRID3, 2, 12.5)); // na rua: a quadra mais perto
    let c = GRID3;
    const seen: (string | undefined)[] = [];
    for (let i = 0; i <= optionsOf(CATALOG, 'ground').length; i++) {
      c = cycleBlockSurface(c, CATALOG, -11, -11)!.campus;
      seen.push(c.blocks?.[0]?.surface);
    }
    expect(seen).toEqual(['grama', 'terra', 'areia', 'piso-de-pedra', 'chao-liso', undefined]);
    expect(cycleBlockSurface(CITIES[0], CATALOG, 0, 0)).toBeNull();
  });
  it('o prédio: "como a cidade" ➔ cada fachada ➔ "como a cidade"', () => {
    const id = GRID3.buildings[0].id;
    let c = GRID3;
    const seen: (string | undefined)[] = [];
    for (let i = 0; i <= optionsOf(CATALOG, 'facade').length; i++) {
      c = cycleBuildingSurface(c, CATALOG, id);
      seen.push(c.buildings[0].surface);
    }
    expect(seen).toEqual([...optionsOf(CATALOG, 'facade').map(ids), undefined]);
    expect(seen.slice(0, 4)).toEqual(['concreto', 'tijolo', 'vidro', 'reboco']);
  });
  it('o mostruário: cada prédio com uma fachada diferente; de novo, as próximas, até voltar ao começo', () => {
    const textured = optionsOf(CATALOG, 'facade').filter((s) => s.file).map(ids);
    const first = showcaseFacades(GRID3, CATALOG);
    expect(first.buildings.map((b) => b.surface)).toEqual(textured.slice(0, GRID3.buildings.length));
    expect(codes(first)).toEqual([]);
    const second = showcaseFacades(first, CATALOG);
    expect(second.buildings[0].surface).toBe(textured[GRID3.buildings.length]);
    const seen = new Set([...first.buildings, ...second.buildings].map((b) => b.surface));
    expect(seen).toEqual(new Set(textured)); // 8 prédios, 14 fachadas: duas vezes mostram todas
    expect(resetSurfaces(second)).toEqual(GRID3);
  });
  it('o padrão da plataforma tira toda escolha: a cidade volta a ser a publicada antes da US90', () => {
    const edited = cycleBuildingSurface(cycleBlockSurface(cycleCitySurface(GRID3, CATALOG, 'street'), CATALOG, -11, -11)!.campus, CATALOG, 'biblioteca');
    expect(resetSurfaces(edited)).toEqual(GRID3);
  });
  it('a cor lisa por escolha: o chão sem arquivo, na cor de antes', () => {
    const r = resolveSurfaces({ ...GRID3, surfaces: { ground: 'chao-liso' } }, CATALOG);
    expect(r.ground.file).toBeUndefined();
    expect(r.ground.color).toBe('#3b4a63');
  });
});

describe('as malhas do chão', () => {
  it('cada retângulo vira 2 triângulos virados para cima', () => {
    const v = rectVertices(blocksOf(GRID3), 0.005);
    expect(v.length).toBe(16 * 6 * 3);
    for (let i = 0; i < v.length; i += 9) {
      const [ax, , az, bx, , bz, cx, , cz] = v.slice(i, i + 9);
      expect((bz - az) * (cx - ax) - (bx - ax) * (cz - az)).toBeGreaterThan(0);
    }
  });
  it('as coordenadas de textura são em metros (u = x, v = z)', () => {
    expect(planarUVs([1, 0, 2, -3, 0.5, 4])).toEqual([1, 2, -3, 4]);
  });
  it('as quadras com a mesma textura viram uma malha só; a igual ao chão não vira nenhuma', () => {
    let c = GRID3;
    for (const [x, z] of [
      [-11, -11],
      [11, 11],
      [-11, 11],
    ]) {
      c = cycleBlockSurface(c, CATALOG, x, z)!.campus; // grama: a mesma do chão
      c = cycleBlockSurface(c, CATALOG, x, z)!.campus; // terra
    }
    c = cycleBlockSurface(c, CATALOG, 11, -11)!.campus; // grama
    const groups = blocksByTexture(resolveSurfaces(c, CATALOG));
    expect([...groups].map(([s, rects]) => [s.id, rects.length])).toEqual([['terra', 3]]);
  });
});

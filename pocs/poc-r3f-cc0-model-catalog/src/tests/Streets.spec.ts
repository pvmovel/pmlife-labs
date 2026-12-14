// Os cenários do Gherkin da US79 no domínio: a grade com quadras, o prédio sobre a rua recusado, o campus radial e a
// cidade de antes, sem o campo streets. Também os limites do traçado e a malha única das ruas.
import { describe, expect, it } from 'vitest';
import { footprint, toCampus, type Campus } from '../Domain/Campus';
import { publish } from '../Domain/Editing';
import { toCatalog } from '../Domain/Surfaces';
import { toModelCatalog } from '../Domain/Models';
import models from '../Content/models.generated.json';
import surfaces from '../Content/surfaces.json';
import { blockOf, blocksOf, onStreet, segmentRectDistance, streetProblems, streetSegments, streetVertices, type Segment } from '../Domain/Streets';
import none from '../Content/cities/none.json';
import grid3 from '../Content/cities/grid3.json';
import grid5 from '../Content/cities/grid5.json';
import radial from '../Content/cities/radial.json';

const GRID5 = toCampus(grid5);
const RADIAL = toCampus(radial);
const codes = (c: Campus) => streetProblems(c).map((p) => `${p.code}@${p.path}`);
const withStreets = (c: Campus, streets: unknown) => toCampus({ ...c, streets });
const CATALOG = toCatalog(surfaces);
const MODELS = toModelCatalog(models);
/** O segundo prédio levado para o ponto (x, z): o rascunho do Gherkin "prédio sobre a rua". */
const moveSecond = (c: Campus, x: number, z: number): Campus => ({ ...c, buildings: c.buildings.map((b, i) => (i === 1 ? { ...b, position: [x, z] as const } : b)) });

describe('geometria: o eixo da rua e um retângulo', () => {
  const seg: Segment = { ax: 0, az: -10, bx: 0, bz: 10, width: 2 };
  it('cruzando, a distância é 0', () => {
    expect(segmentRectDistance(seg, { minX: -1, maxX: 1, minZ: 0, maxZ: 2 })).toBe(0);
  });
  it('ao lado, a distância até a parede mais perto', () => {
    expect(segmentRectDistance(seg, { minX: 3, maxX: 5, minZ: 0, maxZ: 2 })).toBeCloseTo(3);
  });
  it('na diagonal, o canto do retângulo até o eixo', () => {
    const diag: Segment = { ax: 0, az: 0, bx: 10, bz: 10, width: 2 };
    expect(segmentRectDistance(diag, { minX: 6, maxX: 8, minZ: 2, maxZ: 4 })).toBeCloseTo(Math.SQRT2) // o canto (6, 4) até a reta x = z: |6 − 4| ÷ √2;
  });
  it('encostar na borda da rua não é estar sobre ela', () => {
    expect(onStreet(seg, { minX: 1, maxX: 3, minZ: 0, maxZ: 2 })).toBe(false);
    expect(onStreet(seg, { minX: 0.99, maxX: 3, minZ: 0, maxZ: 2 })).toBe(true);
  });
});

describe('Gherkin: cidade em grade com quadras', () => {
  it('5 ruas em cada eixo, de borda a borda, sem problemas', () => {
    expect(streetSegments(GRID5)).toHaveLength(10);
    expect(codes(GRID5)).toEqual([]);
  });
  it('36 quadras, e cada prédio fica inteiro dentro de uma, com as ruas livres em volta', () => {
    expect(blocksOf(GRID5)).toHaveLength(36);
    for (const b of GRID5.buildings) expect(blockOf(GRID5, footprint(b)), b.id).toBeGreaterThanOrEqual(0);
  });
  it('o mesmo mapa recebe o dobro de prédios da cidade sem ruas', () => {
    expect(GRID5.buildings.length).toBe(2 * toCampus(none).buildings.length);
    expect(GRID5.halfSize).toBe(toCampus(none).halfSize);
  });
  it('a grade 3×3 também vale, com 16 quadras', () => {
    const g = toCampus(grid3);
    expect(codes(g)).toEqual([]);
    expect(blocksOf(g)).toHaveLength(16);
  });
});

describe('Gherkin: prédio sobre a rua recusado', () => {
  it('na grade, a publicação é recusada apontando o prédio, e nada muda', () => {
    const result = publish(moveSecond(GRID5, 0, GRID5.buildings[1].position[1]), CATALOG, MODELS, 0.3);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problems).toEqual([{ code: 'BUILDING_ON_STREET', path: '/buildings/1' }]);
    expect(GRID5.buildings[1].position).toEqual([-7.5, -13]);
  });
  it('no radial, o prédio no caminho da rua de outro é recusado', () => {
    const center = RADIAL.buildings.find((b) => b.id === 'reitoria')!;
    const target = RADIAL.buildings.find((b, i) => b !== center && i !== 1)!;
    const draft = moveSecond(RADIAL, (center.position[0] + target.position[0]) / 2, (center.position[1] + target.position[1]) / 2);
    const result = publish(draft, CATALOG, MODELS, 0.3);
    expect(!result.ok && result.problems).toEqual([{ code: 'BUILDING_ON_STREET', path: '/buildings/1' }]);
  });
  it('a cidade válida é publicada', () => {
    expect(publish(GRID5, CATALOG, MODELS, 0.3)).toEqual({ ok: true, campus: GRID5 });
  });
});

describe('Gherkin: campus radial', () => {
  it('uma rua sai do centro do prédio central até cada prédio ao redor', () => {
    const center = RADIAL.buildings.find((b) => b.id === 'reitoria')!;
    const segs = streetSegments(RADIAL);
    expect(segs).toHaveLength(RADIAL.buildings.length - 1);
    for (const s of segs) expect([s.ax, s.az]).toEqual([...center.position]);
    expect(segs.map((s) => `${s.bx},${s.bz}`).sort()).toEqual(RADIAL.buildings.filter((b) => b !== center).map((b) => b.position.join(',')).sort());
    expect(codes(RADIAL)).toEqual([]);
  });
  it('o radial não tem quadras', () => {
    expect(blocksOf(RADIAL)).toEqual([]);
  });
  it('o centro que não existe é recusado', () => {
    expect(codes(withStreets(RADIAL, { layout: 'radial', width: 3, center: 'praca' }))).toEqual(['RADIAL_CENTER_UNKNOWN@/streets/center']);
  });
});

describe('Gherkin: cidade de antes continua igual', () => {
  it('sem o campo streets, nenhuma rua, nenhuma quadra e nenhum problema', () => {
    const c = toCampus(none);
    expect(c.streets).toBeUndefined();
    expect(streetSegments(c)).toEqual([]);
    expect(blocksOf(c)).toEqual([]);
    expect(codes(c)).toEqual([]);
    expect(streetVertices(c)).toEqual([]);
  });
});

describe('os limites do traçado', () => {
  it('mais de 5 ruas num eixo', () => {
    expect(codes(withStreets(GRID5, { layout: 'grid', width: 1, x: [-12, -6, -3, 0, 6, 12], z: [] }))).toContain('STREETS_TOO_MANY@/streets/x');
  });
  it('largura fora de 2 a 6 m', () => {
    expect(codes(withStreets(toCampus(none), { layout: 'grid', width: 7, x: [], z: [] }))).toEqual(['STREET_WIDTH_RANGE@/streets/width']);
    expect(codes(withStreets(toCampus(none), { layout: 'grid', width: 1.5, x: [], z: [] }))).toEqual(['STREET_WIDTH_RANGE@/streets/width']);
  });
  it('a rua que passa da borda do mapa', () => {
    expect(codes(withStreets(toCampus(none), { layout: 'grid', width: 2, x: [14.5], z: [] }))).toEqual(['STREET_OUT_OF_MAP@/streets/x/0']);
  });
  it('duas ruas paralelas que se sobrepõem', () => {
    expect(codes(withStreets(toCampus(none), { layout: 'grid', width: 3, x: [12], z: [12, 13] }))).toEqual(['STREETS_OVERLAP@/streets/z/1']);
  });
  it('o formato errado falha ao ler o documento', () => {
    expect(() => toCampus({ ...grid5, streets: { layout: 'ring', width: 2 } })).toThrow(/layout/);
    expect(() => toCampus({ ...grid5, streets: { layout: 'grid', width: 2, x: ['a'], z: [] } })).toThrow(/streets.x/);
  });
});

describe('a malha única das ruas', () => {
  it('2 triângulos (6 vértices) por trecho, todos na altura pedida', () => {
    const v = streetVertices(GRID5, 0, 0.02);
    expect(v.length).toBe(10 * 6 * 3);
    for (let i = 1; i < v.length; i += 3) expect(v[i]).toBe(0.02);
  });
  it('todo triângulo olha para cima (a face da frente para +y; virada, a rua saía quase preta na US79)', () => {
    for (const c of [GRID5, RADIAL]) {
      for (const extra of [0, 0.6]) {
        const v = streetVertices(c, extra);
        for (let i = 0; i < v.length; i += 9) {
          const [ax, , az, bx, , bz, cx, , cz] = v.slice(i, i + 9);
          // A componente y da normal (b − a) × (c − a): positiva quando o triângulo gira no sentido anti-horário visto de cima.
          expect((bz - az) * (cx - ax) - (bx - ax) * (cz - az)).toBeGreaterThan(0);
        }
      }
    }
  });
  it('na grade, a calçada não passa da borda do mapa', () => {
    const v = streetVertices(GRID5, 0.6);
    for (let i = 0; i < v.length; i += 3) {
      expect(Math.abs(v[i])).toBeLessThanOrEqual(GRID5.halfSize + 1e-9);
      expect(Math.abs(v[i + 2])).toBeLessThanOrEqual(GRID5.halfSize + 1e-9);
    }
  });
});

// O catálogo de modelos no domínio (US68): os dois cenários Gherkin da issue (a cidade antiga continua igual e 50 árvores
// numa malha só), o encaixe do modelo na caixa do prédio, a tinta, as regras da decoração, a colisão e as edições.
import { describe, expect, it } from 'vitest';
import { footprint, toCampus, type Campus } from '../Domain/Campus';
import { cycleBuildingModel, placeProp, publish, removeNearestProp, resetModels, rotateBuildingModel, scatterProps, withBuildingModels, withUnknownModel } from '../Domain/Editing';
import { boxBuildings, buildingScale, instancesByModel, MAX_PROPS, modelOf, modelProblems, modelsOfKind, propObstacles, propScale, tintOf, toModelCatalog, trianglesOf, type CatalogModel, type Prop } from '../Domain/Models';
import { step } from '../Domain/Movement';
import { AVATAR_SCALE, movementAt } from '../Domain/Scale';
import { toCatalog } from '../Domain/Surfaces';
import grid3 from '../Content/cities/grid3.json';
import grid5 from '../Content/cities/grid5.json';
import models from '../Content/models.generated.json';
import surfaces from '../Content/surfaces.json';

const CATALOG = toModelCatalog(models);
const SURFACES = toCatalog(surfaces);
const MOVE = movementAt(AVATAR_SCALE);
const R = MOVE.radius;
const GRID3 = toCampus(grid3);
const TREE = 'kenney-nature:arvore';
const codes = (c: Campus) => modelProblems(c, CATALOG, R).map((p) => `${p.code} ${p.path}`);
const withProps = (c: Campus, props: Prop[]): Campus => ({ ...c, props });
/** Um ponto livre da grade 3×3: dentro de uma quadra, longe dos prédios e das ruas. */
const FREE: [number, number] = [-3.75, -3.75];

describe('o catálogo', () => {
  it('tem prédios e decoração dos 4 pacotes, ids únicos e tamanhos positivos', () => {
    expect(CATALOG.packs.map((p) => p.id)).toEqual(['kenney-commercial', 'kenney-suburban', 'kaykit-city', 'kenney-nature']);
    expect(modelsOfKind(CATALOG, 'building').length).toBeGreaterThanOrEqual(10);
    expect(modelsOfKind(CATALOG, 'prop').length).toBeGreaterThanOrEqual(12);
    expect(new Set(CATALOG.packs.flatMap((p) => CATALOG.models.filter((m) => m.pack === p.id).map((m) => m.kind))).size).toBe(2);
    for (const m of modelsOfKind(CATALOG, 'prop')) expect(m.height).toBeGreaterThan(0);
  });
  it('recusa um catálogo com pacote desconhecido, id repetido ou decoração sem altura', () => {
    const m = CATALOG.models[0];
    expect(() => toModelCatalog({ packs: CATALOG.packs, models: [{ ...m, pack: 'x', id: 'x:y' }] })).toThrow('pacote desconhecido');
    expect(() => toModelCatalog({ packs: CATALOG.packs, models: [m, m] })).toThrow('repetido');
    const prop = modelsOfKind(CATALOG, 'prop')[0];
    expect(() => toModelCatalog({ packs: CATALOG.packs, models: [{ ...prop, height: undefined }] })).toThrow('altura');
  });
});

describe('Gherkin: cidade antiga continua igual', () => {
  it('a cidade publicada só com caixas não tem nenhum modelo: todo prédio continua caixa, e nada muda nas regras', () => {
    expect(GRID3.buildings.some((b) => 'model' in b)).toBe(false);
    expect(GRID3.props).toBeUndefined();
    expect(instancesByModel(GRID3, CATALOG, 'stretch', 0.35).size).toBe(0);
    expect(boxBuildings(GRID3, CATALOG)).toEqual(GRID3.buildings);
    expect(codes(GRID3)).toEqual([]);
    expect(publish(GRID3, SURFACES, CATALOG, R)).toEqual({ ok: true, campus: GRID3 });
  });
  it('um modelo que sumiu do catálogo não apaga o prédio: ele volta a ser a caixa', () => {
    const c = withUnknownModel(GRID3);
    expect(boxBuildings(c, CATALOG).map((b) => b.id)).toContain(GRID3.buildings[0].id);
    expect(instancesByModel(c, CATALOG, 'stretch', 0.35).size).toBe(0);
  });
});

describe('Gherkin: modelo repetido em um draw call', () => {
  it('50 árvores do mesmo modelo viram um grupo só, com 50 cópias (uma malha instanciada)', () => {
    const c = scatterProps(GRID3, CATALOG, [TREE], 50, 11, R);
    expect(c.props).toHaveLength(50);
    expect(codes(c)).toEqual([]);
    const groups = instancesByModel(c, CATALOG, 'stretch', 0.35);
    expect([...groups.keys()]).toEqual([TREE]);
    expect(groups.get(TREE)).toHaveLength(50);
    expect(trianglesOf(groups, CATALOG)).toBe(50 * modelOf(CATALOG, TREE)!.triangles);
  });
  it('a cidade cheia: 300 objetos de todos os modelos de decoração, um grupo por modelo', () => {
    const c = scatterProps(withBuildingModels(toCampus(grid5), CATALOG, 4), CATALOG, modelsOfKind(CATALOG, 'prop').map((m) => m.id), 300, 23, R);
    expect(c.props).toHaveLength(300);
    expect(codes(c)).toEqual([]);
    const groups = instancesByModel(c, CATALOG, 'stretch', 0.35);
    expect(groups.size).toBe(modelsOfKind(CATALOG, 'prop').length + new Set(c.buildings.map((b) => b.model)).size);
  });
  it('a mesma semente dá a mesma cidade', () => {
    expect(scatterProps(GRID3, CATALOG, [TREE], 20, 5, R)).toEqual(scatterProps(GRID3, CATALOG, [TREE], 20, 5, R));
  });
});

describe('o prédio com modelo cabe na caixa dele', () => {
  const model: CatalogModel = { id: 'p:m', pack: 'p', kind: 'building', file: 'm.glb', size: [2, 4, 1], triangles: 10 };
  it('esticado: cada eixo vai até a parede da caixa', () => {
    expect(buildingScale(model, [4, 8, 3], 0, 'stretch')).toEqual([2, 2, 3]);
  });
  it('girado 90°, a largura e a profundidade do modelo trocam de lugar', () => {
    // A caixa tem 4 de largura e 3 de profundidade; o modelo girado ocupa 1 em x e 2 em z.
    expect(buildingScale(model, [4, 8, 3], 90, 'stretch')).toEqual([1.5, 2, 4]);
  });
  it('na proporção: o maior tamanho que cabe inteiro', () => {
    expect(buildingScale(model, [4, 8, 3], 0, 'keep')).toEqual([2, 2, 2]);
  });
  it('as cópias usam a posição do prédio e a tinta da cor dele; a caixa (o size) não muda', () => {
    const c = withBuildingModels(GRID3, CATALOG);
    const b = c.buildings[0];
    const [copy] = instancesByModel(c, CATALOG, 'stretch', 0.35).get(b.model!)!.filter((i) => i.source === `buildings/${b.id}`);
    expect([copy.x, copy.z]).toEqual(b.position);
    expect(copy.tint).toBe(tintOf(b.color, 0.35));
    expect(c.buildings.map(footprint)).toEqual(GRID3.buildings.map(footprint));
    const m = modelOf(CATALOG, b.model!)!;
    const turned = b.modelRotation === 90 || b.modelRotation === 270;
    const drawn = turned ? [m.size[2] * copy.scale[2], m.size[0] * copy.scale[0]] : [m.size[0] * copy.scale[0], m.size[2] * copy.scale[2]];
    expect(drawn[0]).toBeCloseTo(b.size[0]);
    expect(drawn[1]).toBeCloseTo(b.size[2]);
  });
  it('a tinta mistura o branco com a cor do prédio', () => {
    expect(tintOf('#ff0000', 0)).toBe('#ffffff');
    expect(tintOf('#ff0000', 1)).toBe('#ff0000');
    expect(tintOf('#000000', 0.5)).toBe('#808080');
    expect(tintOf('vermelho', 0.5)).toBe('#ffffff');
  });
});

describe('as regras dos modelos no documento', () => {
  const prop = (p: Partial<Prop> = {}): Prop => ({ model: TREE, at: FREE, ...p });
  it('o objeto num lugar livre passa', () => {
    expect(codes(withProps(GRID3, [prop()]))).toEqual([]);
  });
  it('modelo desconhecido ou do tipo errado, no prédio e na decoração', () => {
    const building = modelsOfKind(CATALOG, 'building')[0].id;
    const c: Campus = { ...withProps(GRID3, [prop({ model: 'x:y' }), prop({ model: building })]), buildings: GRID3.buildings.map((b, i) => (i === 0 ? { ...b, model: TREE } : i === 1 ? { ...b, model: 'x:y' } : b)) };
    expect(codes(c)).toEqual(['MODEL_WRONG_KIND /buildings/0/model', 'MODEL_UNKNOWN /buildings/1/model', 'MODEL_UNKNOWN /props/0/model', 'MODEL_WRONG_KIND /props/1/model']);
  });
  it('a rotação do prédio só de 90 em 90; o tamanho e a rotação da decoração nas faixas', () => {
    const c: Campus = { ...withProps(GRID3, [prop({ scale: 3 }), prop({ at: [-3.75, -2], rotation: 360 })]), buildings: GRID3.buildings.map((b, i) => (i === 0 ? { ...b, model: modelsOfKind(CATALOG, 'building')[0].id, modelRotation: 45 } : b)) };
    expect(codes(c)).toEqual(['MODEL_ROTATION_INVALID /buildings/0/modelRotation', 'PROP_SCALE_RANGE /props/0/scale', 'PROP_ROTATION_RANGE /props/1/rotation']);
  });
  it('fora do mapa, dentro de um prédio, em cima do asfalto e em cima do ponto de chegada', () => {
    const b = GRID3.buildings[0];
    // O ponto de chegada da grade 3×3 fica na rua: aqui ele vai para dentro de uma quadra.
    const inBlock: Campus = { ...GRID3, start: { x: -3.75, z: -5.2, heading: 0 } };
    const c = withProps(inBlock, [prop({ at: [14.9, 0] }), prop({ at: b.position }), prop({ at: [0, -3.75] }), prop({ at: [-3.75, -5.2] })]);
    expect(codes(c)).toEqual(['PROP_OUT_OF_MAP /props/0/at', 'PROP_INSIDE_BUILDING /props/1/at', 'PROP_ON_STREET /props/2/at', 'PROP_BLOCKS_START /props/3/at']);
  });
  it('a calçada pode (a borda da rua não é asfalto), e um objeto sem colisão pode ficar no ponto de chegada', () => {
    const c = withProps({ ...GRID3, start: { x: -3.75, z: -5.2, heading: 0 } }, [prop({ at: [1.8, -3.75] }), prop({ model: 'kenney-nature:flores', at: [-3.75, -5.2] })]);
    expect(codes(c)).toEqual([]);
  });
  it(`mais de ${MAX_PROPS} objetos é recusado`, () => {
    expect(codes(withProps(GRID3, Array.from({ length: MAX_PROPS + 1 }, () => prop())))).toContain('PROPS_TOO_MANY /props');
  });
});

describe('a colisão com a decoração', () => {
  it('o avatar para no tronco da árvore e passa por cima das flores', () => {
    const tree = withProps(GRID3, [prop()]);
    const flowers = withProps(GRID3, [{ model: 'kenney-nature:flores', at: FREE }]);
    const start = { x: FREE[0], z: FREE[1] - 2, heading: 0 };
    const walk = (c: Campus) => {
      let s = start;
      for (let i = 0; i < 60; i++) s = step(s, { forward: true, backward: false, left: false, right: false }, 1 / 30, c, MOVE, propObstacles(c, CATALOG));
      return s;
    };
    const r = modelOf(CATALOG, TREE)!.radius!;
    expect(walk(tree).z).toBeCloseTo(FREE[1] - r - R);
    expect(walk(flowers).z).toBeGreaterThan(FREE[1]);
  });
  it('a escala do objeto aumenta a altura e o raio da colisão', () => {
    const m = modelOf(CATALOG, TREE)!;
    expect(propScale(m, prop({ scale: 2 })) * m.size[1]).toBeCloseTo(m.height! * 2);
    const [f] = propObstacles(withProps(GRID3, [prop({ scale: 2 })]), CATALOG);
    expect(f.maxX - f.minX).toBeCloseTo(m.radius! * 4);
  });
  function prop(p: Partial<Prop> = {}): Prop {
    return { model: TREE, at: FREE, ...p };
  }
});

describe('as edições', () => {
  const near = GRID3.buildings[0].id;
  it('M troca o modelo do prédio pelo próximo do catálogo e, depois do último, volta à caixa', () => {
    const list = modelsOfKind(CATALOG, 'building');
    let c = GRID3;
    for (const m of list) {
      c = cycleBuildingModel(c, CATALOG, near);
      expect(c.buildings[0].model).toBe(m.id);
    }
    c = cycleBuildingModel(c, CATALOG, near);
    expect('model' in c.buildings[0]).toBe(false);
  });
  it('R gira o modelo de 90 em 90 e volta a 0 sem o campo; na caixa, não faz nada', () => {
    expect(rotateBuildingModel(GRID3, near)).toEqual(GRID3);
    let c = cycleBuildingModel(GRID3, CATALOG, near);
    const seen: (number | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      c = rotateBuildingModel(c, near);
      seen.push(c.buildings[0].modelRotation);
    }
    expect(seen).toEqual([90, 180, 270, undefined]);
  });
  it('T põe o objeto 1,5 m à frente do avatar, virado para o mesmo lado; X tira o mais perto', () => {
    const c = placeProp(GRID3, TREE, { x: FREE[0], z: FREE[1], heading: Math.PI / 2 });
    expect(c.props).toEqual([{ model: TREE, at: [FREE[0] + 1.5, FREE[1]], rotation: 90 }]);
    const r = removeNearestProp(c, FREE[0], FREE[1]);
    expect(r.removed?.model).toBe(TREE);
    expect(r.campus.props).toBeUndefined();
    expect(removeNearestProp(GRID3, 0, 0).removed).toBeNull();
  });
  it('0 volta às caixas: sem modelos e sem decoração', () => {
    const c = resetModels(scatterProps(withBuildingModels(GRID3, CATALOG), CATALOG, [TREE], 5, 1, R));
    expect(c).toEqual(GRID3);
  });
  it('P: o modelo fora do catálogo é recusado ao publicar, apontando o campo', () => {
    const r = publish(withUnknownModel(GRID3), SURFACES, CATALOG, R);
    expect(!r.ok && r.problems).toEqual([{ code: 'MODEL_UNKNOWN', path: '/buildings/0/model' }]);
  });
});

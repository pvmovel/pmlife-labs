// Domain: o catálogo de modelos 3D da cidade (US68). TypeScript puro: o catálogo, o encaixe do modelo na caixa do prédio,
// as regras da decoração (a lista `props` da cidade) e as instâncias que o 3D desenha, agrupadas por modelo.
//
// Os dois campos são opcionais (OCP): a cidade sem `model` nos prédios e sem `props` continua desenhada só com caixas,
// exatamente como antes. O prédio com modelo continua com o mesmo `size`, que segue valendo para a colisão, o alcance do E
// e o validador: o modelo é que se ajusta à caixa.
import { footprint, type Campus, type Footprint } from './Campus';
import { streetSegments } from './Streets';

/** O que um modelo pode ser: o corpo de um prédio ou um objeto de decoração. */
export type ModelKind = 'building' | 'prop';

/** Um modelo do catálogo (gerado por `scripts/prepare-models.mjs`). */
export interface CatalogModel {
  /** `pacote:modelo`, estável: é o que o documento guarda. */
  readonly id: string;
  readonly pack: string;
  readonly kind: ModelKind;
  /** O GLB, em `src/Content/models/glb/`. */
  readonly file: string;
  /** A caixa do modelo como ele vem: largura (x), altura (y) e profundidade (z), com a origem no centro do chão. */
  readonly size: readonly [number, number, number];
  readonly triangles: number;
  /** Decoração: a altura na escala 1, em metros da cidade. */
  readonly height?: number;
  /** Decoração: o raio da colisão na escala 1; sem ele, o avatar passa por cima. */
  readonly radius?: number;
}

/** Um pacote de onde os modelos vêm, com a licença conferida. */
export interface ModelPack {
  readonly id: string;
  readonly author: string;
  readonly title: string;
  readonly url: string;
  readonly license: string;
}

export interface ModelCatalog {
  readonly packs: readonly ModelPack[];
  readonly models: readonly CatalogModel[];
}

/** Um objeto de decoração no documento da cidade. */
export interface Prop {
  /** O id do modelo no catálogo (só modelos de decoração). */
  readonly model: string;
  /** Onde ele fica no chão (x, z). */
  readonly at: readonly [number, number];
  /** Para onde ele olha, em graus (0 a 359). Padrão: 0. */
  readonly rotation?: number;
  /** O tamanho, de 0,5 a 2. Padrão: 1. */
  readonly scale?: number;
}

/** Como o modelo do prédio entra na caixa: esticado nos três eixos ou na proporção dele, cabendo inteiro. */
export type FitMode = 'stretch' | 'keep';

/** As rotações do modelo do prédio: de 90 em 90 graus, para a caixa continuar alinhada às ruas. */
export const BUILDING_ROTATIONS = [0, 90, 180, 270] as const;
export type BuildingRotation = (typeof BUILDING_ROTATIONS)[number];

/** Mais objetos de decoração por cidade: o pior caso medido cabe no orçamento do celular. */
export const MAX_PROPS = 400;
export const PROP_SCALE_MIN = 0.5;
export const PROP_SCALE_MAX = 2;

/** Um problema do documento, com o caminho do campo (como os validadores do produto). */
export interface ModelProblem {
  readonly code:
    | 'MODEL_UNKNOWN'
    | 'MODEL_WRONG_KIND'
    | 'MODEL_ROTATION_INVALID'
    | 'PROPS_TOO_MANY'
    | 'PROP_OUT_OF_MAP'
    | 'PROP_INSIDE_BUILDING'
    | 'PROP_ON_STREET'
    | 'PROP_SCALE_RANGE'
    | 'PROP_ROTATION_RANGE'
    | 'PROP_BLOCKS_START';
  readonly path: string;
}

const EPS = 1e-9;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Confere o catálogo gerado (ids únicos, pacotes conhecidos, tamanhos positivos) e o devolve tipado. */
export function toModelCatalog(raw: unknown): ModelCatalog {
  const c = raw as { packs?: unknown; models?: unknown };
  if (!Array.isArray(c?.packs) || !Array.isArray(c?.models)) throw new Error('catálogo: packs e models precisam ser listas');
  const packs = c.packs as ModelPack[];
  const ids = new Set(packs.map((p) => p.id));
  const seen = new Set<string>();
  for (const m of c.models as CatalogModel[]) {
    if (!ids.has(m.pack) || !m.id.startsWith(`${m.pack}:`)) throw new Error(`${m.id}: pacote desconhecido`);
    if (seen.has(m.id)) throw new Error(`${m.id}: repetido`);
    seen.add(m.id);
    if (m.kind !== 'building' && m.kind !== 'prop') throw new Error(`${m.id}: tipo desconhecido`);
    if (!Array.isArray(m.size) || m.size.length !== 3 || !m.size.every((n) => isNum(n) && n > 0)) throw new Error(`${m.id}: tamanho inválido`);
    if (m.kind === 'prop' && !(isNum(m.height) && m.height > 0)) throw new Error(`${m.id}: a decoração precisa da altura`);
  }
  return { packs, models: c.models as CatalogModel[] };
}

export const modelOf = (catalog: ModelCatalog, id: string): CatalogModel | undefined => catalog.models.find((m) => m.id === id);
export const modelsOfKind = (catalog: ModelCatalog, kind: ModelKind): CatalogModel[] => catalog.models.filter((m) => m.kind === kind);

/**
 * A escala do modelo para caber na caixa do prédio.
 *
 * @remarks
 * Com `stretch`, cada eixo vai exatamente até a parede da caixa: o que se vê é o que colide. Com `keep`, o modelo fica na
 * proporção dele, do maior tamanho que cabe inteiro na caixa (pode sobrar espaço num dos lados). Girado em 90 ou 270
 * graus, a largura e a profundidade do modelo trocam de lugar.
 */
export function buildingScale(model: CatalogModel, box: readonly [number, number, number], rotation: BuildingRotation, mode: FitMode): [number, number, number] {
  const turned = rotation === 90 || rotation === 270;
  const [mw, mh, md] = turned ? [model.size[2], model.size[1], model.size[0]] : model.size;
  const s = [box[0] / mw, box[1] / mh, box[2] / md];
  // A escala vale no eixo do modelo: girado, a da largura da caixa vai para a profundidade do modelo.
  const local: [number, number, number] = turned ? [s[2], s[1], s[0]] : [s[0], s[1], s[2]];
  if (mode === 'stretch') return local;
  const u = Math.min(...s);
  return [u, u, u];
}

/** A escala da decoração: a altura do catálogo vezes o tamanho escolhido no documento, igual nos três eixos. */
export function propScale(model: CatalogModel, prop: Prop): number {
  return ((model.height ?? model.size[1]) / model.size[1]) * (prop.scale ?? 1);
}

/** O raio da colisão da decoração no documento, ou 0 (o avatar passa por cima). */
export function propRadius(model: CatalogModel, prop: Prop): number {
  return (model.radius ?? 0) * (prop.scale ?? 1);
}

/** Os obstáculos da decoração: um quadrado de lado 2 × raio para cada objeto sólido (a colisão usa caixas, como os prédios). */
export function propObstacles(c: Campus, catalog: ModelCatalog): Footprint[] {
  const out: Footprint[] = [];
  for (const p of c.props ?? []) {
    const m = modelOf(catalog, p.model);
    const r = m ? propRadius(m, p) : 0;
    if (r > 0) out.push({ minX: p.at[0] - r, maxX: p.at[0] + r, minZ: p.at[1] - r, maxZ: p.at[1] + r });
  }
  return out;
}

const inside = (x: number, z: number, f: Footprint, pad: number) => x > f.minX - pad && x < f.maxX + pad && z > f.minZ - pad && z < f.maxZ + pad;

/** Distância do ponto ao eixo de um trecho de rua. */
function toSegment(px: number, pz: number, s: { ax: number; az: number; bx: number; bz: number }): number {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / len2));
  return Math.hypot(px - (s.ax + t * dx), pz - (s.az + t * dz));
}

/**
 * Os problemas dos modelos no documento, com o caminho de cada campo.
 *
 * @remarks
 * - `MODEL_UNKNOWN`: o modelo não está no catálogo (no prédio ou na decoração);
 * - `MODEL_WRONG_KIND`: um modelo de decoração no prédio, ou de prédio na decoração;
 * - `MODEL_ROTATION_INVALID`: a rotação do modelo do prédio fora de 0, 90, 180 e 270;
 * - `PROPS_TOO_MANY`: mais de 400 objetos;
 * - `PROP_OUT_OF_MAP`: o objeto (com o raio dele) passa da borda do mapa;
 * - `PROP_INSIDE_BUILDING`: o centro do objeto dentro de um prédio, ou o raio dele entrando na parede;
 * - `PROP_ON_STREET`: o centro do objeto em cima do asfalto (a calçada pode: é onde ficam o poste e a árvore);
 * - `PROP_SCALE_RANGE` e `PROP_ROTATION_RANGE`: o tamanho fora de 0,5 a 2 e a rotação fora de 0 a 359;
 * - `PROP_BLOCKS_START`: um objeto sólido em cima do ponto de chegada do avatar.
 */
export function modelProblems(c: Campus, catalog: ModelCatalog, avatarRadius: number): ModelProblem[] {
  const out: ModelProblem[] = [];
  c.buildings.forEach((b, i) => {
    if (b.model === undefined) return;
    const m = modelOf(catalog, b.model);
    if (!m) out.push({ code: 'MODEL_UNKNOWN', path: `/buildings/${i}/model` });
    else if (m.kind !== 'building') out.push({ code: 'MODEL_WRONG_KIND', path: `/buildings/${i}/model` });
    if (b.modelRotation !== undefined && !(BUILDING_ROTATIONS as readonly number[]).includes(b.modelRotation)) out.push({ code: 'MODEL_ROTATION_INVALID', path: `/buildings/${i}/modelRotation` });
  });
  const props = c.props ?? [];
  if (props.length > MAX_PROPS) out.push({ code: 'PROPS_TOO_MANY', path: '/props' });
  const boxes = c.buildings.map(footprint);
  const segments = streetSegments(c);
  props.forEach((p, i) => {
    const path = `/props/${i}`;
    const m = modelOf(catalog, p.model);
    if (!m) return out.push({ code: 'MODEL_UNKNOWN', path: `${path}/model` });
    if (m.kind !== 'prop') return out.push({ code: 'MODEL_WRONG_KIND', path: `${path}/model` });
    if (p.scale !== undefined && !(p.scale >= PROP_SCALE_MIN && p.scale <= PROP_SCALE_MAX)) out.push({ code: 'PROP_SCALE_RANGE', path: `${path}/scale` });
    if (p.rotation !== undefined && !(p.rotation >= 0 && p.rotation < 360)) out.push({ code: 'PROP_ROTATION_RANGE', path: `${path}/rotation` });
    const [x, z] = p.at;
    const r = propRadius(m, p);
    if (Math.abs(x) + r > c.halfSize + EPS || Math.abs(z) + r > c.halfSize + EPS) out.push({ code: 'PROP_OUT_OF_MAP', path: `${path}/at` });
    else if (boxes.some((f) => inside(x, z, f, r))) out.push({ code: 'PROP_INSIDE_BUILDING', path: `${path}/at` });
    else if (segments.some((s) => toSegment(x, z, s) < s.width / 2 - EPS)) out.push({ code: 'PROP_ON_STREET', path: `${path}/at` });
    else if (r > 0 && Math.abs(c.start.x - x) < r + avatarRadius && Math.abs(c.start.z - z) < r + avatarRadius) out.push({ code: 'PROP_BLOCKS_START', path: `${path}/at` });
  });
  return out;
}

/** Uma cópia de um modelo na cena: a posição no chão, o giro (radianos), a escala em cada eixo e a cor que tinge. */
export interface Instance {
  readonly x: number;
  readonly z: number;
  readonly rotationY: number;
  readonly scale: readonly [number, number, number];
  /** `#rrggbb`: o atlas é multiplicado por ela (branco não muda nada). */
  readonly tint: string;
  /** O prédio ou o objeto de onde a cópia veio (`buildings/<id>` ou `props/<i>`), para o e2e e a seleção. */
  readonly source: string;
}

/** Mistura o branco com a cor do prédio: o modelo ganha um toque da cor sem perder o desenho dele. */
export function tintOf(color: string, amount: number): string {
  const v = /^#([0-9a-f]{6})$/i.exec(color);
  if (!v) return '#ffffff';
  const n = parseInt(v[1], 16);
  const mix = (c: number) => Math.round(255 + (c - 255) * amount);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((c) => mix(c).toString(16).padStart(2, '0')).join('');
}

/**
 * As cópias de cada modelo na cidade, agrupadas pelo id do modelo: o 3D desenha cada grupo com uma malha instanciada,
 * então 50 árvores iguais são 1 draw call. Um prédio sem modelo (ou com um modelo que não está no catálogo) fica de
 * fora: ele é desenhado como a caixa de antes.
 *
 * @param tint - Quanto da cor do prédio tinge o modelo (0 a 1).
 */
export function instancesByModel(c: Campus, catalog: ModelCatalog, mode: FitMode, tint: number): Map<string, Instance[]> {
  const out = new Map<string, Instance[]>();
  const add = (id: string, i: Instance) => out.set(id, [...(out.get(id) ?? []), i]);
  for (const b of c.buildings) {
    const m = b.model ? modelOf(catalog, b.model) : undefined;
    if (!m || m.kind !== 'building') continue;
    const rotation = (b.modelRotation ?? 0) as BuildingRotation;
    add(m.id, { x: b.position[0], z: b.position[1], rotationY: (rotation * Math.PI) / 180, scale: buildingScale(m, b.size, rotation, mode), tint: tintOf(b.color, tint), source: `buildings/${b.id}` });
  }
  (c.props ?? []).forEach((p, i) => {
    const m = modelOf(catalog, p.model);
    if (!m || m.kind !== 'prop') return;
    const s = propScale(m, p);
    add(m.id, { x: p.at[0], z: p.at[1], rotationY: ((p.rotation ?? 0) * Math.PI) / 180, scale: [s, s, s], tint: '#ffffff', source: `props/${i}` });
  });
  return out;
}

/** Os prédios que continuam caixa: sem modelo, ou com um modelo que não está no catálogo (nunca some um prédio). */
export const boxBuildings = (c: Campus, catalog: ModelCatalog) => c.buildings.filter((b) => !b.model || modelOf(catalog, b.model)?.kind !== 'building');

/** Os triângulos desenhados pelos modelos (o orçamento da US56 também olha a geometria). */
export function trianglesOf(groups: Map<string, Instance[]>, catalog: ModelCatalog): number {
  let n = 0;
  for (const [id, list] of groups) n += (modelOf(catalog, id)?.triangles ?? 0) * list.length;
  return n;
}

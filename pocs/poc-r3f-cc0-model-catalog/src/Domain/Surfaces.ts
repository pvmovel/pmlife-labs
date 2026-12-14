// Domain: as texturas da cidade (US90). TypeScript puro: o catálogo, a escolha que vale para cada parte da cidade (o
// padrão quando o documento não escolhe), as regras que recusam uma textura desconhecida e as malhas do chão.
//
// A decisão central: uma cidade SEM o campo `surfaces` usa o padrão do catálogo. Assim, toda cidade que já existe ganha a
// textura no deploy, sem migration e sem versão nova do documento; o autor que quiser outra escolhe e publica.
import { type Campus, type Footprint } from './Campus';
import { blocksOf } from './Streets';

/** As partes da cidade que recebem textura. */
export type SurfaceKind = 'ground' | 'street' | 'sidewalk' | 'facade';
export const SURFACE_KINDS: readonly SurfaceKind[] = ['ground', 'street', 'sidewalk', 'facade'];

/** Uma textura do catálogo. Sem `file`, é a cor lisa (o visual de antes da US90). */
export interface Surface {
  readonly id: string;
  readonly kind: SurfaceKind;
  /** A escolhida quando o documento não diz nada (uma por parte). */
  readonly default?: boolean;
  /** Nome-base do arquivo em `Content/surfaces/` (`<file>-512.webp` e `<file>-256.webp`). */
  readonly file?: string;
  /** Quantos metros a textura cobre antes de se repetir (o mosaico). */
  readonly tile: number;
  /** A cor lisa, quando não há arquivo (nas fachadas, a cor é a do próprio prédio). */
  readonly color?: string;
  /**
   * `false` nas fachadas com janelas (vidro, escritório): a cor do prédio só tinge de leve, senão o vidro sairia vermelho
   * ou verde. Sem o campo, a textura é multiplicada pela cor inteira do prédio (tijolo, concreto, reboco, chapas).
   */
  readonly tint?: false;
}

/** As escolhas da cidade inteira; o que faltar usa o padrão do catálogo. */
export interface CitySurfaces {
  readonly ground?: string;
  readonly streets?: string;
  readonly sidewalks?: string;
  readonly buildings?: string;
}

/** A textura de uma quadra: a quadra é a que contém o ponto `at` (assim a escolha sobrevive quando as ruas mudam). */
export interface BlockSurface {
  readonly at: readonly [number, number];
  readonly surface: string;
}

/** Um problema das texturas, com o caminho do campo no documento (como os validadores do produto). */
export interface SurfaceProblem {
  readonly code: 'SURFACE_UNKNOWN' | 'SURFACE_WRONG_KIND' | 'BLOCK_POINT_OUTSIDE' | 'BLOCK_DUPLICATE';
  readonly path: string;
}

/** O que vale em cada parte da cidade, já resolvido (prédio ou quadra ➔ cidade ➔ padrão). */
export interface ResolvedSurfaces {
  readonly ground: Surface;
  readonly streets: Surface;
  readonly sidewalks: Surface;
  /** A fachada de cada prédio, pelo id. */
  readonly facades: Readonly<Record<string, Surface>>;
  /** As quadras com textura própria, já com o retângulo. */
  readonly blocks: readonly { readonly rect: Footprint; readonly surface: Surface }[];
}

const CITY_FIELDS: readonly [keyof CitySurfaces, SurfaceKind][] = [
  ['ground', 'ground'],
  ['streets', 'street'],
  ['sidewalks', 'sidewalk'],
  ['buildings', 'facade'],
];

/** As texturas de uma parte, na ordem do catálogo. */
export const optionsOf = (catalog: readonly Surface[], kind: SurfaceKind): Surface[] => catalog.filter((s) => s.kind === kind);

/** O padrão de uma parte. O catálogo válido tem exatamente um (`catalogProblems`). */
export function defaultOf(catalog: readonly Surface[], kind: SurfaceKind): Surface {
  const found = catalog.find((s) => s.kind === kind && s.default);
  if (!found) throw new Error(`catálogo sem textura padrão para ${kind}`);
  return found;
}

/** Os erros do próprio catálogo: id repetido, parte sem padrão ou com dois, mosaico não positivo. */
export function catalogProblems(catalog: readonly Surface[]): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const s of catalog) {
    if (ids.has(s.id)) out.push(`id repetido: ${s.id}`);
    ids.add(s.id);
    if (!(s.tile > 0)) out.push(`mosaico inválido: ${s.id}`);
  }
  for (const kind of SURFACE_KINDS) {
    const n = catalog.filter((s) => s.kind === kind && s.default).length;
    if (n !== 1) out.push(`${kind}: ${n} texturas padrão (precisa de 1)`);
  }
  return out;
}

/** A textura do id, se ela existe e é daquela parte; senão, o padrão (o validador recusa antes de publicar). */
function pick(catalog: readonly Surface[], kind: SurfaceKind, id: string | undefined, fallback: Surface): Surface {
  const s = id === undefined ? undefined : catalog.find((x) => x.id === id && x.kind === kind);
  return s ?? fallback;
}

const contains = (r: Footprint, x: number, z: number) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

/** A quadra que contém o ponto, ou -1 (a rua e as cidades sem grade não têm quadra). */
export function blockAt(c: Campus, x: number, z: number): number {
  return blocksOf(c).findIndex((r) => contains(r, x, z));
}

/**
 * O que vale em cada parte: o prédio ou a quadra, senão a cidade, senão o padrão do catálogo.
 *
 * @remarks
 * Uma cidade sem nenhum campo de textura sai inteira no padrão: é assim que toda cidade publicada antes da US90 ganha a
 * textura sem migration.
 */
export function resolveSurfaces(c: Campus, catalog: readonly Surface[]): ResolvedSurfaces {
  const s = c.surfaces ?? {};
  const ground = pick(catalog, 'ground', s.ground, defaultOf(catalog, 'ground'));
  const facade = pick(catalog, 'facade', s.buildings, defaultOf(catalog, 'facade'));
  const rects = blocksOf(c);
  const seen = new Set<number>();
  const blocks: { rect: Footprint; surface: Surface }[] = [];
  for (const b of c.blocks ?? []) {
    const i = rects.findIndex((r) => contains(r, b.at[0], b.at[1]));
    if (i < 0 || seen.has(i)) continue;
    seen.add(i);
    blocks.push({ rect: rects[i], surface: pick(catalog, 'ground', b.surface, ground) });
  }
  return {
    ground,
    streets: pick(catalog, 'street', s.streets, defaultOf(catalog, 'street')),
    sidewalks: pick(catalog, 'sidewalk', s.sidewalks, defaultOf(catalog, 'sidewalk')),
    facades: Object.fromEntries(c.buildings.map((b) => [b.id, pick(catalog, 'facade', b.surface, facade)])),
    blocks,
  };
}

/** Confere um id contra o catálogo e a parte esperada. */
function check(catalog: readonly Surface[], kind: SurfaceKind, id: string, path: string, out: SurfaceProblem[]): void {
  const s = catalog.find((x) => x.id === id);
  if (!s) out.push({ code: 'SURFACE_UNKNOWN', path });
  else if (s.kind !== kind) out.push({ code: 'SURFACE_WRONG_KIND', path });
}

/**
 * Os problemas das texturas do documento (a publicação só passa sem nenhum).
 *
 * @remarks
 * Id fora do catálogo (`SURFACE_UNKNOWN`), textura de outra parte, como asfalto na fachada (`SURFACE_WRONG_KIND`), ponto
 * de quadra fora de toda quadra, na rua ou numa cidade sem grade (`BLOCK_POINT_OUTSIDE`), e duas escolhas para a mesma
 * quadra (`BLOCK_DUPLICATE`). Uma cidade sem os campos não tem problema nenhum.
 */
export function surfaceProblems(c: Campus, catalog: readonly Surface[]): SurfaceProblem[] {
  const out: SurfaceProblem[] = [];
  for (const [field, kind] of CITY_FIELDS) {
    const id = c.surfaces?.[field];
    if (id !== undefined) check(catalog, kind, id, `/surfaces/${field}`, out);
  }
  const seen = new Set<number>();
  (c.blocks ?? []).forEach((b, i) => {
    check(catalog, 'ground', b.surface, `/blocks/${i}/surface`, out);
    const at = blockAt(c, b.at[0], b.at[1]);
    if (at < 0) out.push({ code: 'BLOCK_POINT_OUTSIDE', path: `/blocks/${i}/at` });
    else if (seen.has(at)) out.push({ code: 'BLOCK_DUPLICATE', path: `/blocks/${i}/at` });
    seen.add(at);
  });
  c.buildings.forEach((b, i) => {
    if (b.surface !== undefined) check(catalog, 'facade', b.surface, `/buildings/${i}/surface`, out);
  });
  return out;
}

/**
 * Os vértices de retângulos horizontais numa malha só (2 triângulos cada, `x, y, z` por vértice), virados para cima.
 *
 * @remarks
 * A ordem dos vértices faz cada triângulo girar no sentido anti-horário visto de cima, para a face da frente olhar para
 * +y: o material desenha só a frente, e a luz cai do lado certo (a lição da US79, em que a rua saía quase preta).
 */
export function rectVertices(rects: readonly Footprint[], y: number): number[] {
  const out: number[] = [];
  for (const r of rects) {
    const a = [r.minX, y, r.minZ];
    const b = [r.minX, y, r.maxZ];
    const c = [r.maxX, y, r.maxZ];
    const d = [r.maxX, y, r.minZ];
    out.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  return out;
}

/**
 * As coordenadas de textura em metros (u = x, v = z) para os vértices de uma malha horizontal.
 *
 * @remarks
 * Com a coordenada em metros, a malha não depende da textura: o mosaico de cada uma é só a repetição do material
 * (`1 / tile`). As quadras vizinhas e as ruas que se cruzam continuam o desenho sem emenda.
 */
export function planarUVs(vertices: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < vertices.length; i += 3) out.push(vertices[i], vertices[i + 2]);
  return out;
}

/** Os retângulos com textura própria agrupados por textura: cada grupo é uma malha (um draw call), com 1 ou 30 quadras. */
export function blocksByTexture(resolved: ResolvedSurfaces): Map<Surface, Footprint[]> {
  const groups = new Map<Surface, Footprint[]>();
  for (const b of resolved.blocks) {
    if (b.surface === resolved.ground) continue; // a mesma do chão: o chão já desenha
    groups.set(b.surface, [...(groups.get(b.surface) ?? []), b.rect]);
  }
  return groups;
}

/** Os arquivos de textura que a cidade usa (o 3D só baixa estes): a cidade sem ruas não baixa o asfalto nem a calçada. */
export function filesInUse(resolved: ResolvedSurfaces, hasStreets: boolean): string[] {
  const streets = hasStreets ? [resolved.streets, resolved.sidewalks] : [];
  const all = [resolved.ground, ...streets, ...Object.values(resolved.facades), ...resolved.blocks.map((b) => b.surface)];
  return [...new Set(all.map((s) => s.file).filter((f): f is string => !!f))].sort();
}

/** Converte e confere o catálogo vindo do JSON. */
export function toCatalog(raw: unknown): Surface[] {
  if (!Array.isArray(raw)) throw new Error('surfaces: o catálogo precisa ser uma lista');
  const list = raw.map((r: Record<string, unknown>, i): Surface => {
    if (typeof r.id !== 'string' || !SURFACE_KINDS.includes(r.kind as SurfaceKind) || typeof r.tile !== 'number') {
      throw new Error(`surfaces: entrada ${i} sem id, kind ou tile`);
    }
    return {
      id: r.id,
      kind: r.kind as SurfaceKind,
      tile: r.tile,
      ...(r.default === true ? { default: true } : {}),
      ...(typeof r.file === 'string' ? { file: r.file } : {}),
      ...(typeof r.color === 'string' ? { color: r.color } : {}),
      ...(r.tint === false ? { tint: false as const } : {}),
    };
  });
  const problems = catalogProblems(list);
  if (problems.length) throw new Error(`surfaces: ${problems.join('; ')}`);
  return list;
}

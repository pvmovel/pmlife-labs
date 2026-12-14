// Domain: as ruas da cidade (US79). TypeScript puro: a geometria das ruas, as quadras, as regras que recusam um prédio
// sobre a rua e os vértices da malha única que o 3D desenha.
//
// As ruas são área livre: nenhum prédio pode ficar sobre uma. Elas não prendem o avatar, que continua andando pelas
// quadras e pela rua; servem para a cidade parecer uma cidade e para orientar o aluno até cada prédio.
import { footprint, type Campus, type Footprint } from './Campus';

/** Mais ruas por eixo na grade (decisão do Pablo, 2026-11-14). */
export const MAX_STREETS_PER_AXIS = 5;
/** Largura mínima e máxima de uma rua, em metros. */
export const STREET_WIDTH_MIN = 2;
export const STREET_WIDTH_MAX = 6;

/** Um trecho de rua: o eixo do meio, de `a` até `b`, e a largura. */
export interface Segment {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly width: number;
}

/** Um problema do traçado, com o caminho do campo no documento (como os validadores do produto). */
export interface StreetProblem {
  readonly code: 'STREETS_TOO_MANY' | 'STREET_WIDTH_RANGE' | 'STREET_OUT_OF_MAP' | 'STREETS_OVERLAP' | 'RADIAL_CENTER_UNKNOWN' | 'BUILDING_ON_STREET';
  readonly path: string;
}

const EPS = 1e-9;

/**
 * Os trechos de rua da cidade.
 *
 * @remarks
 * Na grade, cada rua vai de uma borda do mapa à outra. No radial, cada rua vai do centro do prédio central até o
 * centro de um prédio ao redor (as pontas ficam escondidas dentro dos dois prédios). Sem `streets`, nenhum trecho.
 */
export function streetSegments(c: Campus): Segment[] {
  const s = c.streets;
  if (!s) return [];
  const h = c.halfSize;
  if (s.layout === 'grid') {
    return [
      ...s.x.map((x) => ({ ax: x, az: -h, bx: x, bz: h, width: s.width })),
      ...s.z.map((z) => ({ ax: -h, az: z, bx: h, bz: z, width: s.width })),
    ];
  }
  const center = c.buildings.find((b) => b.id === s.center);
  if (!center) return [];
  return c.buildings
    .filter((b) => b !== center)
    .map((b) => ({ ax: center.position[0], az: center.position[1], bx: b.position[0], bz: b.position[1], width: s.width }));
}

/** Distância de um ponto até o segmento. */
function pointSegment(px: number, pz: number, s: Segment): number {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / len2));
  return Math.hypot(px - (s.ax + t * dx), pz - (s.az + t * dz));
}

/** O segmento cruza o retângulo (Liang–Barsky)? */
function segmentHitsRect(s: Segment, f: Footprint): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const edges: [number, number][] = [
    [-dx, s.ax - f.minX],
    [dx, f.maxX - s.ax],
    [-dz, s.az - f.minZ],
    [dz, f.maxZ - s.az],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/**
 * Menor distância entre o eixo de um trecho de rua e um retângulo do chão.
 *
 * @returns 0 se o eixo cruza o retângulo; senão, a menor distância entre as pontas do eixo e o retângulo, ou entre os
 *   cantos do retângulo e o eixo (exata para um segmento e um retângulo, que são convexos).
 */
export function segmentRectDistance(s: Segment, f: Footprint): number {
  if (segmentHitsRect(s, f)) return 0;
  const toRect = (x: number, z: number) => Math.hypot(Math.max(f.minX - x, 0, x - f.maxX), Math.max(f.minZ - z, 0, z - f.maxZ));
  return Math.min(
    toRect(s.ax, s.az),
    toRect(s.bx, s.bz),
    pointSegment(f.minX, f.minZ, s),
    pointSegment(f.minX, f.maxZ, s),
    pointSegment(f.maxX, f.minZ, s),
    pointSegment(f.maxX, f.maxZ, s),
  );
}

/** O retângulo invade a rua? Encostar na borda da rua não conta (como entre dois prédios). */
export function onStreet(s: Segment, f: Footprint): boolean {
  return segmentRectDistance(s, f) < s.width / 2 - EPS;
}

/**
 * Os problemas do traçado das ruas, com o caminho de cada campo.
 *
 * @remarks
 * - `STREETS_TOO_MANY`: mais de 5 ruas num eixo da grade;
 * - `STREET_WIDTH_RANGE`: largura fora de 2 a 6 m;
 * - `STREET_OUT_OF_MAP`: uma rua da grade que passa da borda do mapa;
 * - `STREETS_OVERLAP`: duas ruas paralelas que se sobrepõem;
 * - `RADIAL_CENTER_UNKNOWN`: o prédio central não existe;
 * - `BUILDING_ON_STREET`: um prédio sobre a rua, apontando o prédio. No radial, as pontas de cada rua ficam dentro do
 *   prédio central e do prédio de destino, que por isso não contam; um terceiro prédio no caminho, sim.
 */
export function streetProblems(c: Campus): StreetProblem[] {
  const s = c.streets;
  if (!s) return [];
  const out: StreetProblem[] = [];
  if (!(s.width >= STREET_WIDTH_MIN && s.width <= STREET_WIDTH_MAX)) out.push({ code: 'STREET_WIDTH_RANGE', path: '/streets/width' });
  const boxes = c.buildings.map(footprint);
  if (s.layout === 'grid') {
    for (const axis of ['x', 'z'] as const) {
      const list = s[axis];
      if (list.length > MAX_STREETS_PER_AXIS) out.push({ code: 'STREETS_TOO_MANY', path: `/streets/${axis}` });
      list.forEach((v, i) => {
        if (Math.abs(v) + s.width / 2 > c.halfSize + EPS) out.push({ code: 'STREET_OUT_OF_MAP', path: `/streets/${axis}/${i}` });
        if (list.slice(0, i).some((w) => Math.abs(w - v) < s.width - EPS)) out.push({ code: 'STREETS_OVERLAP', path: `/streets/${axis}/${i}` });
      });
    }
    const segments = streetSegments(c);
    boxes.forEach((f, i) => {
      if (segments.some((seg) => onStreet(seg, f))) out.push({ code: 'BUILDING_ON_STREET', path: `/buildings/${i}` });
    });
    return out;
  }
  const centerIndex = c.buildings.findIndex((b) => b.id === s.center);
  if (centerIndex < 0) {
    out.push({ code: 'RADIAL_CENTER_UNKNOWN', path: '/streets/center' });
    return out;
  }
  const center = c.buildings[centerIndex];
  const flagged = new Set<number>();
  c.buildings.forEach((target, ti) => {
    if (ti === centerIndex) return;
    const seg: Segment = { ax: center.position[0], az: center.position[1], bx: target.position[0], bz: target.position[1], width: s.width };
    boxes.forEach((f, i) => {
      if (i !== centerIndex && i !== ti && onStreet(seg, f)) flagged.add(i);
    });
  });
  [...flagged].sort((a, b) => a - b).forEach((i) => out.push({ code: 'BUILDING_ON_STREET', path: `/buildings/${i}` }));
  return out;
}

/** Os intervalos livres de um eixo da grade: o mapa menos as ruas. */
function gaps(centers: readonly number[], width: number, h: number): [number, number][] {
  const sorted = [...centers].sort((a, b) => a - b);
  const out: [number, number][] = [];
  let from = -h;
  for (const c of sorted) {
    if (c - width / 2 > from + EPS) out.push([from, c - width / 2]);
    from = c + width / 2;
  }
  if (h > from + EPS) out.push([from, h]);
  return out;
}

/** As quadras da grade: os retângulos entre as ruas (e entre as ruas e a borda do mapa). Fora da grade, nenhuma. */
export function blocksOf(c: Campus): Footprint[] {
  const s = c.streets;
  if (!s || s.layout !== 'grid') return [];
  const xs = gaps(s.x, s.width, c.halfSize);
  const zs = gaps(s.z, s.width, c.halfSize);
  return xs.flatMap(([minX, maxX]) => zs.map(([minZ, maxZ]) => ({ minX, maxX, minZ, maxZ })));
}

/** Índice da quadra que contém o prédio inteiro, ou -1. */
export function blockOf(c: Campus, f: Footprint): number {
  return blocksOf(c).findIndex((b) => f.minX >= b.minX - EPS && f.maxX <= b.maxX + EPS && f.minZ >= b.minZ - EPS && f.maxZ <= b.maxZ + EPS);
}

/**
 * Os vértices de todos os trechos numa malha só (2 triângulos por trecho, `x, y, z` por vértice).
 *
 * @remarks
 * Uma malha para todas as ruas é um draw call, com 1 ou com 10 ruas: o orçamento da US56 (100 no celular) não muda com
 * o traçado. `extra` alarga cada lado (a calçada é a mesma conta, 0,6 m mais larga, um pouco abaixo da rua). No radial,
 * o trecho também cresce `extra` nas pontas; na grade, não, para não passar da borda do mapa.
 *
 * @param y - Altura dos vértices (a rua fica 1 a 2 cm acima do chão, para não brigar com ele no z-buffer).
 */
export function streetVertices(c: Campus, extra = 0, y = 0.02): number[] {
  const out: number[] = [];
  // Na grade, a rua vai de borda a borda: a calçada não passa do mapa.
  const ends = c.streets?.layout === 'radial' ? extra : 0;
  for (const s of streetSegments(c)) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len === 0) continue;
    const ux = (s.bx - s.ax) / len;
    const uz = (s.bz - s.az) / len;
    const half = s.width / 2 + extra;
    const nx = -uz * half;
    const nz = ux * half;
    const ax = s.ax - ux * ends;
    const az = s.az - uz * ends;
    const bx = s.bx + ux * ends;
    const bz = s.bz + uz * ends;
    const p1 = [ax + nx, y, az + nz];
    const p2 = [ax - nx, y, az - nz];
    const p3 = [bx - nx, y, bz - nz];
    const p4 = [bx + nx, y, bz + nz];
    // Anti-horário visto de cima: a face da frente olha para +y (com a ordem invertida, a rua saía quase preta, US79).
    out.push(...p1, ...p3, ...p2, ...p1, ...p4, ...p3);
  }
  return out;
}

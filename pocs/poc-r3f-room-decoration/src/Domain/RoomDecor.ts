// Domain: a decoração da sala (US110). As regras de cada objeto (com o código e o caminho do campo, como na cidade da
// US68), o caminho livre até cada estação, a decoração automática e as cópias que a cena desenha. TypeScript puro.
import { modelOf, type FurnitureCatalog, type FurnitureModel } from './Furniture';
import {
  WALLS,
  WALL_ITEM_TOP,
  WALL_PROP_HEIGHT,
  WALL_THICKNESS,
  ITEM_RADIUS,
  STATION_RADIUS,
  distanceTo,
  doorZone,
  elevatorZone,
  floorItemFootprint,
  isFloorProp,
  overlaps,
  spawnOf,
  stationFootprint,
  wallAnchor,
  wallHeightOf,
  wallItemFootprint,
  wallSpans,
  type FloorProp,
  type Footprint,
  type Room,
  type RoomProp,
  type Wall,
  type WallProp,
} from './Room';

/** O máximo de objetos numa sala: o orçamento de desempenho do celular (US56) com folga. */
export const MAX_ROOM_PROPS = 60;
export const PROP_SCALE_MIN = 0.5;
export const PROP_SCALE_MAX = 1.5;
/** A meia largura do avatar (a mesma do movimento). */
export const AVATAR_RADIUS = 0.5;
/** O passo da grade do caminho livre, em metros. */
export const GRID_STEP = 0.25;
/** Um móvel a até esta distância da parede encosta nela (e pode cobrir um quadro de aula). */
const AGAINST_WALL = 0.6;

export type DecorProblemCode =
  | 'MODEL_UNKNOWN'
  | 'MODEL_WRONG_KIND'
  | 'PROPS_TOO_MANY'
  | 'PROP_SCALE_RANGE'
  | 'PROP_ROTATION_RANGE'
  | 'PROP_OUT_OF_ROOM'
  | 'PROP_ON_STATION'
  | 'PROP_ON_FLOOR_ITEM'
  | 'PROP_OVERLAPS'
  | 'PROP_COVERS_WALL_ITEM'
  | 'PROP_BLOCKS_DOOR'
  | 'PROP_BLOCKS_ELEVATOR'
  | 'PROP_BLOCKS_ACCESS'
  | 'WALL_DECOR_RANGE'
  | 'WALL_DECOR_OVERLAPS';

/** Um problema da decoração: o código e o caminho do campo no documento da sala (JSON Pointer). */
export interface DecorProblem {
  readonly code: DecorProblemCode;
  readonly path: string;
}

/** O que um móvel ocupa no chão: a caixa do modelo girada, na escala dele (a caixa alinhada aos eixos que a contém). */
export function propFootprint(m: FurnitureModel, p: FloorProp): Footprint {
  const s = p.scale ?? 1;
  const w = m.size[0] * s;
  const d = m.size[2] * s;
  const t = ((p.rotation ?? 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(t));
  const n = Math.abs(Math.sin(t));
  const ex = (c * w + n * d) / 2;
  const ez = (n * w + c * d) / 2;
  return { minX: p.at[0] - ex, maxX: p.at[0] + ex, minZ: p.at[1] - ez, maxZ: p.at[1] + ez };
}

/** Um trecho ocupado de uma parede: ao longo dela e na altura. */
interface WallOccupant {
  readonly from: number;
  readonly to: number;
  readonly bottom: number;
  readonly top: number;
}

/** O trecho de parede de um quadro: a largura dele, em volta do centro, e a altura. */
function wallPropOccupant(m: FurnitureModel, p: WallProp): WallOccupant {
  const h = p.height ?? WALL_PROP_HEIGHT;
  return { from: p.offset - m.size[0] / 2, to: p.offset + m.size[0] / 2, bottom: h - m.size[1] / 2, top: h + m.size[1] / 2 };
}

/** A parede em que um móvel encosta (se encosta) e o trecho que ele cobre nela, do chão até a altura dele. */
function furnitureOnWalls(halfSize: number, m: FurnitureModel, p: FloorProp, f: Footprint): { wall: Wall; occ: WallOccupant }[] {
  const inner = halfSize - WALL_THICKNESS / 2;
  const top = m.size[1] * (p.scale ?? 1);
  const out: { wall: Wall; occ: WallOccupant }[] = [];
  if (f.minZ < -inner + AGAINST_WALL) out.push({ wall: 'north', occ: { from: f.minX, to: f.maxX, bottom: 0, top } });
  if (f.maxZ > inner - AGAINST_WALL) out.push({ wall: 'south', occ: { from: f.minX, to: f.maxX, bottom: 0, top } });
  if (f.maxX > inner - AGAINST_WALL) out.push({ wall: 'east', occ: { from: f.minZ, to: f.maxZ, bottom: 0, top } });
  if (f.minX < -inner + AGAINST_WALL) out.push({ wall: 'west', occ: { from: f.minZ, to: f.maxZ, bottom: 0, top } });
  return out;
}

const hits = (a: WallOccupant, b: WallOccupant, gap = 0.1) => a.from < b.to + gap && a.to > b.from - gap && a.bottom < b.top && a.top > b.bottom;

/** Um ponto que o aluno precisa alcançar na sala: a estação, o objeto de aula ou o elevador, com o alcance da tecla E. */
interface Target {
  readonly id: string;
  readonly area: Footprint;
  readonly radius: number;
}

/** O que a sala já tem no chão, antes da decoração: as estações, os objetos no chão e os da parede. */
export function baseObstacles(room: Room): Footprint[] {
  return [...room.stations.map(stationFootprint), ...room.floorItems.map(floorItemFootprint), ...room.wallItems.map((i) => wallItemFootprint(room.halfSize, i))];
}

function targetsOf(room: Room): Target[] {
  const t: Target[] = [
    ...room.stations.map((s) => ({ id: `estacao:${s.id}`, area: stationFootprint(s), radius: STATION_RADIUS })),
    ...room.floorItems.map((i) => ({ id: `objeto:${i.id}`, area: floorItemFootprint(i), radius: ITEM_RADIUS })),
    ...room.wallItems.map((i) => ({ id: `objeto:${i.id}`, area: wallItemFootprint(room.halfSize, i), radius: ITEM_RADIUS })),
  ];
  if (room.elevator) t.push({ id: 'elevador', area: elevatorZone(room.halfSize, room.elevator), radius: 0.5 });
  return t;
}

/**
 * Os pontos que o avatar alcança andando a partir da entrada, numa grade de {@link GRID_STEP}: a mesma caixa do
 * movimento (lado 2 × {@link AVATAR_RADIUS}), dentro das paredes e fora dos obstáculos.
 *
 * @returns Os ids dos alvos alcançados (a estação, o objeto de aula ou o elevador, a menos de 0,1 m do alcance deles).
 */
export function reachedTargets(room: Room, obstacles: readonly Footprint[], wanted?: ReadonlySet<string>): Set<string> {
  const h = room.halfSize;
  const r = AVATAR_RADIUS;
  const limit = h - WALL_THICKNESS / 2 - r;
  const n = Math.floor((2 * limit) / GRID_STEP) + 1;
  const coord = (i: number) => -limit + i * GRID_STEP;
  // Os obstáculos viram uma grade uma vez só: a célula fica bloqueada se o avatar, parado nela, encosta em algum.
  const blocked = new Uint8Array(n * n);
  for (const f of obstacles) {
    const i0 = Math.max(0, Math.floor((f.minX - r + limit) / GRID_STEP));
    const i1 = Math.min(n - 1, Math.ceil((f.maxX + r + limit) / GRID_STEP));
    const j0 = Math.max(0, Math.floor((f.minZ - r + limit) / GRID_STEP));
    const j1 = Math.min(n - 1, Math.ceil((f.maxZ + r + limit) / GRID_STEP));
    for (let j = j0; j <= j1; j++) {
      const z = coord(j);
      if (!(z + r > f.minZ && z - r < f.maxZ)) continue;
      for (let i = i0; i <= i1; i++) {
        const x = coord(i);
        if (x + r > f.minX && x - r < f.maxX) blocked[j * n + i] = 1;
      }
    }
  }
  const start = spawnOf(room);
  const si = Math.round((start.x + limit) / GRID_STEP);
  const sj = Math.round((start.z + limit) / GRID_STEP);
  const targets = targetsOf(room).filter((t) => !wanted || wanted.has(t.id));
  const reached = new Set<string>();
  const seen = new Uint8Array(n * n);
  const queue: number[] = [];
  if (si >= 0 && sj >= 0 && si < n && sj < n && !blocked[sj * n + si]) {
    seen[sj * n + si] = 1;
    queue.push(sj * n + si);
  }
  for (let q = 0; q < queue.length && reached.size < targets.length; q++) {
    const i = queue[q] % n;
    const j = Math.floor(queue[q] / n);
    const x = coord(i);
    const z = coord(j);
    for (const t of targets) if (!reached.has(t.id) && distanceTo(t.area, x, z) <= t.radius - 0.1) reached.add(t.id);
    for (const [a, b] of [
      [i + 1, j],
      [i - 1, j],
      [i, j + 1],
      [i, j - 1],
    ]) {
      if (a < 0 || b < 0 || a >= n || b >= n || seen[b * n + a]) continue;
      seen[b * n + a] = 1;
      if (!blocked[b * n + a]) queue.push(b * n + a);
    }
  }
  return reached;
}

/**
 * A conferência de um objeto por vez, guardando os já aceitos: as regras dependem do que veio antes (dois móveis no
 * mesmo lugar, o caminho até as estações). A validação do documento e a decoração automática usam a mesma conferência,
 * então a automática nunca dá problema.
 */
export class DecorChecker {
  private readonly obstacles: Footprint[];
  private readonly solids: Footprint[] = [];
  private readonly wallOcc = new Map<Wall, WallOccupant[]>();
  private readonly needed: Set<string>;
  private readonly door: Footprint | null;
  private readonly elevator: Footprint | null;
  private readonly stations: Footprint[];
  private readonly items: Footprint[];

  constructor(
    private readonly room: Room,
    private readonly catalog: FurnitureCatalog,
  ) {
    this.obstacles = baseObstacles(room);
    this.stations = room.stations.map(stationFootprint);
    this.items = [...room.floorItems.map(floorItemFootprint)];
    // Só se cobra o caminho até o que já era alcançável sem a decoração (o erro do autor da sala não é da decoração).
    this.needed = reachedTargets(room, this.obstacles);
    this.door = doorZone(room);
    this.elevator = room.elevator ? elevatorZone(room.halfSize, room.elevator) : null;
    for (const w of WALLS) this.wallOcc.set(w, wallSpans(room, w).map((s) => ({ from: s.from, to: s.to, bottom: 0, top: WALL_ITEM_TOP })));
  }

  /** O problema do objeto, se houver, com o caminho `/props/<index>/...`. Não muda nada. */
  check(p: RoomProp, index: number): DecorProblem | null {
    const at = (field = '') => `/props/${index}${field}`;
    const m = modelOf(this.catalog, p.model);
    if (!m) return { code: 'MODEL_UNKNOWN', path: at('/model') };
    if (isFloorProp(p)) {
      if (m.kind !== 'furniture') return { code: 'MODEL_WRONG_KIND', path: at('/model') };
      return this.checkFloor(m, p, at);
    }
    if (m.kind !== 'wall-decor') return { code: 'MODEL_WRONG_KIND', path: at('/model') };
    return this.checkWall(m, p, at);
  }

  private checkFloor(m: FurnitureModel, p: FloorProp, at: (f?: string) => string): DecorProblem | null {
    const s = p.scale ?? 1;
    if (!(s >= PROP_SCALE_MIN && s <= PROP_SCALE_MAX)) return { code: 'PROP_SCALE_RANGE', path: at('/scale') };
    const r = p.rotation ?? 0;
    if (!Number.isInteger(r) || r < 0 || r > 359) return { code: 'PROP_ROTATION_RANGE', path: at('/rotation') };
    const f = propFootprint(m, p);
    const inner = this.room.halfSize - WALL_THICKNESS / 2;
    if (f.minX < -inner || f.maxX > inner || f.minZ < -inner || f.maxZ > inner) return { code: 'PROP_OUT_OF_ROOM', path: at('/at') };
    // O tapete é plano: passa por baixo das mesas e o avatar anda por cima. Só a borda da sala vale para ele.
    if (!m.solid) return null;
    if (this.stations.some((o) => overlaps(f, o, 0.1))) return { code: 'PROP_ON_STATION', path: at('/at') };
    if (this.items.some((o) => overlaps(f, o, 0.1))) return { code: 'PROP_ON_FLOOR_ITEM', path: at('/at') };
    if (this.solids.some((o) => overlaps(f, o))) return { code: 'PROP_OVERLAPS', path: at('/at') };
    if (this.door && overlaps(f, this.door)) return { code: 'PROP_BLOCKS_DOOR', path: at('/at') };
    if (this.elevator && overlaps(f, this.elevator)) return { code: 'PROP_BLOCKS_ELEVATOR', path: at('/at') };
    for (const { wall, occ } of furnitureOnWalls(this.room.halfSize, m, p, f)) if (this.wallOcc.get(wall)!.some((o) => hits(occ, o))) return { code: 'PROP_COVERS_WALL_ITEM', path: at('/at') };
    const reached = reachedTargets(this.room, [...this.obstacles, ...this.solids, f], this.needed);
    for (const id of this.needed) if (!reached.has(id)) return { code: 'PROP_BLOCKS_ACCESS', path: at('/at') };
    return null;
  }

  private checkWall(m: FurnitureModel, p: WallProp, at: (f?: string) => string): DecorProblem | null {
    const occ = wallPropOccupant(m, p);
    const half = this.room.halfSize - WALL_THICKNESS / 2 - 0.1;
    if (occ.from < -half || occ.to > half) return { code: 'WALL_DECOR_RANGE', path: at('/offset') };
    if (occ.bottom < 0.3 || occ.top > wallHeightOf(this.room) - 0.1) return { code: 'WALL_DECOR_RANGE', path: at('/height') };
    if (this.wallOcc.get(p.wall)!.some((o) => hits(occ, o, 0.15))) return { code: 'WALL_DECOR_OVERLAPS', path: at('/offset') };
    return null;
  }

  /** Aceita o objeto (depois de um `check` sem problema). */
  accept(p: RoomProp): void {
    const m = modelOf(this.catalog, p.model)!;
    if (isFloorProp(p)) {
      if (!m.solid) return;
      const f = propFootprint(m, p);
      this.solids.push(f);
      for (const { wall, occ } of furnitureOnWalls(this.room.halfSize, m, p, f)) this.wallOcc.get(wall)!.push(occ);
      return;
    }
    this.wallOcc.get(p.wall)!.push(wallPropOccupant(m, p));
  }
}

/**
 * Os problemas da decoração feita à mão, na ordem do documento. Sem o campo `props`, nada a conferir: a automática é
 * gerada dentro destas regras.
 *
 * @remarks
 * Um objeto recusado não conta para os seguintes (o problema aponta só o primeiro de dois móveis no mesmo lugar).
 */
export function roomDecorProblems(room: Room, catalog: FurnitureCatalog): DecorProblem[] {
  if (!room.props) return [];
  const problems: DecorProblem[] = [];
  if (room.props.length > MAX_ROOM_PROPS) problems.push({ code: 'PROPS_TOO_MANY', path: '/props' });
  const checker = new DecorChecker(room, catalog);
  room.props.forEach((p, i) => {
    const problem = checker.check(p, i);
    if (problem) problems.push(problem);
    else checker.accept(p);
  });
  return problems;
}

/** Um número estável a partir de um texto (a mesma sala dá sempre a mesma decoração). */
function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** O giro que vira a frente de um móvel (que olha para +z) para dentro da sala, encostado na parede. */
const FACE_IN: Record<Wall, number> = { north: 0, south: 180, east: 270, west: 90 };

/** O móvel encostado numa parede, no trecho `offset` dela, de frente para a sala. */
function againstWall(room: Room, m: FurnitureModel, wall: Wall, offset: number, gap = 0.05): FloorProp {
  const a = wallAnchor(room.halfSize, wall, offset, WALL_THICKNESS / 2 + m.size[2] / 2 + gap);
  return { model: m.id, at: [Math.round(a.x * 100) / 100, Math.round(a.z * 100) / 100], ...(FACE_IN[wall] ? { rotation: FACE_IN[wall] } : {}) };
}

/** Os modelos que a automática usa (todos do KayKit Furniture Bits). */
const AUTO = {
  sofa: 'kaykit-furniture:sofa',
  armchair: 'kaykit-furniture:poltrona',
  lowTable: 'kaykit-furniture:mesa-de-centro',
  lamp: 'kaykit-furniture:luminaria',
  cabinets: ['kaykit-furniture:armario', 'kaykit-furniture:armario-pequeno'],
  plants: ['kaykit-furniture:cacto', 'kaykit-furniture:cacto-b'],
  rugs: ['kaykit-furniture:tapete', 'kaykit-furniture:tapete-oval', 'kaykit-furniture:tapete-listrado'],
  wall: ['kaykit-furniture:quadro', 'kaykit-furniture:prateleira-livros', 'kaykit-furniture:quadro-medio', 'kaykit-furniture:quadro-largo'],
} as const;

/**
 * A decoração automática da sala: determinística (a mesma sala dá sempre a mesma) e dentro das regras de
 * {@link roomDecorProblems}, porque cada objeto passa pela mesma conferência antes de entrar.
 *
 * @remarks
 * Na ordem: um canto de leitura (o sofá encostado numa parede, a mesa de centro, a poltrona e a luminária), os armários
 * nas paredes livres, as plantas nos cantos, o tapete no meio e os quadros e as prateleiras nos trechos livres das
 * paredes (menos a da porta). O que não couber (uma estação no caminho, um quadro de aula na parede) fica de fora.
 */
export function autoRoomProps(room: Room, catalog: FurnitureCatalog): RoomProp[] {
  const props: RoomProp[] = [];
  const checker = new DecorChecker(room, catalog);
  const add = (p: RoomProp | null): boolean => {
    if (!p || props.length >= MAX_ROOM_PROPS || checker.check(p, props.length)) return false;
    checker.accept(p);
    props.push(p);
    return true;
  };
  const model = (id: string) => modelOf(catalog, id);
  const h = room.halfSize;
  const seed = hashOf(`${room.id}:${h}`);
  const walls: Wall[] = ['west', 'east', 'north', 'south'];
  const order = walls.map((_, i) => walls[(i + seed) % 4]);
  const pick = <T>(list: readonly T[], k: number): T => list[(seed + k) % list.length];

  // 1. O canto de leitura: o sofá numa parede livre, a mesa de centro e o tapete à frente, a poltrona e a luminária ao lado.
  const sofa = model(AUTO.sofa);
  const lowTable = model(AUTO.lowTable);
  const lamp = model(AUTO.lamp);
  const armchair = model(AUTO.armchair);
  let lounge = false;
  for (const wall of order) {
    if (lounge || !sofa) break;
    for (const offset of [0, h / 2, -h / 2]) {
      const s = againstWall(room, sofa, wall, offset);
      if (checker.check(s, props.length)) continue;
      add(s);
      lounge = true;
      const a = wallAnchor(h, wall, offset, WALL_THICKNESS / 2 + sofa.size[2] + 1.2);
      const into = FACE_IN[wall];
      if (lowTable) add({ model: lowTable.id, at: [round(a.x), round(a.z)], ...(into % 180 ? { rotation: 90 } : {}) });
      const rug = model(pick(AUTO.rugs, 1));
      const r = wallAnchor(h, wall, offset, WALL_THICKNESS / 2 + sofa.size[2] + 1.1);
      if (rug) add({ model: rug.id, at: [round(r.x), round(r.z)], ...(into % 180 ? { rotation: 90 } : {}) });
      const side = (sofa.size[0] / 2 + 0.6) * (seed % 2 ? 1 : -1);
      if (lamp) add(againstWall(room, lamp, wall, offset + side));
      if (armchair) {
        const c = wallAnchor(h, wall, offset - side * 1.6, WALL_THICKNESS / 2 + sofa.size[2] + 1.2);
        add({ model: armchair.id, at: [round(c.x), round(c.z)], rotation: (into + (seed % 2 ? 90 : 270)) % 360 });
      }
      break;
    }
  }

  // 2. Os armários nas paredes, a cada 3 m, até três.
  let cabinets = 0;
  for (const [wi, wall] of order.entries()) {
    for (let offset = -h + 2; offset <= h - 2 && cabinets < 3; offset += 3) {
      const m = model(pick(AUTO.cabinets, wi + cabinets));
      if (m && add(againstWall(room, m, wall, Math.round(offset * 100) / 100))) cabinets++;
    }
  }

  // 3. As plantas nos quatro cantos.
  for (const [k, [sx, sz]] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].entries()) {
    const m = model(pick(AUTO.plants, k));
    if (!m) continue;
    const d = h - WALL_THICKNESS / 2 - m.size[0] / 2 - 0.15;
    add({ model: m.id, at: [round(sx * d), round(sz * d)] });
  }

  // 4. O tapete no meio da sala, se ainda não houver um.
  if (!props.some((p) => (AUTO.rugs as readonly string[]).includes(p.model))) {
    const rug = model(pick(AUTO.rugs, 2));
    if (rug) for (const z of [h * 0.3, 0, -h * 0.4]) if (add({ model: rug.id, at: [0, round(z)], rotation: 90 })) break;
  }

  // 5. Os quadros e as prateleiras: até dois por parede, nos trechos livres. A parede da porta (sul) fica sem eles: a
  //    câmera atrás do avatar olha através dela na maior parte do tempo, e o quadro ficaria solto no ar.
  let k = 0;
  for (const wall of order.filter((w) => w !== 'south')) {
    let onWall = 0;
    for (let offset = -h + 2.5; offset <= h - 2.5 && onWall < 2; offset += 2.5) {
      const m = model(pick(AUTO.wall, k));
      if (!m) break;
      const height = m.id.endsWith('prateleira-livros') ? 1.6 : 1.8;
      if (add({ model: m.id, wall, offset: round(offset), height })) {
        onWall++;
        k++;
      }
    }
  }
  return props;
}

const round = (v: number) => Math.round(v * 100) / 100;

/** A decoração que vale: a feita à mão, a automática (o padrão) ou nenhuma. */
export function resolvedProps(room: Room, catalog: FurnitureCatalog): readonly RoomProp[] {
  if (room.props) return room.props;
  return room.decor === 'none' ? [] : autoRoomProps(room, catalog);
}

/** Uma cópia de um modelo na cena: a posição, o giro e a escala. */
export interface Instance {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotationY: number;
  readonly scale: number;
}

/** As cópias de cada modelo (uma malha instanciada por modelo), só dos objetos que passam nas regras. */
export function instancesByModel(room: Room, catalog: FurnitureCatalog, props: readonly RoomProp[]): Map<string, Instance[]> {
  const groups = new Map<string, Instance[]>();
  const checker = new DecorChecker(room, catalog);
  props.forEach((p, i) => {
    if (checker.check(p, i)) return;
    checker.accept(p);
    let inst: Instance;
    if (isFloorProp(p)) inst = { x: p.at[0], y: 0, z: p.at[1], rotationY: ((p.rotation ?? 0) * Math.PI) / 180, scale: p.scale ?? 1 };
    else {
      const a = wallAnchor(room.halfSize, p.wall, p.offset);
      inst = { x: a.x, y: p.height ?? WALL_PROP_HEIGHT, z: a.z, rotationY: a.rotationY, scale: 1 };
    }
    groups.set(p.model, [...(groups.get(p.model) ?? []), inst]);
  });
  return groups;
}

/** Os móveis sólidos que passam nas regras, como obstáculos do movimento. */
export function propObstacles(room: Room, catalog: FurnitureCatalog, props: readonly RoomProp[]): Footprint[] {
  const out: Footprint[] = [];
  const checker = new DecorChecker(room, catalog);
  props.forEach((p, i) => {
    if (checker.check(p, i)) return;
    checker.accept(p);
    const m = modelOf(catalog, p.model);
    if (m?.solid && isFloorProp(p)) out.push(propFootprint(m, p));
  });
  return out;
}

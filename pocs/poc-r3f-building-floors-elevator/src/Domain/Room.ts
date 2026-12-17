// Domain: a sala de um andar, no formato do documento do produto (a sala da US32, com os quadros na parede da US75).
// O térreo tem a porta na parede sul (+z); os andares de cima não têm porta: chega-se e sai-se pelo elevador (US76).
// O elevador fica numa parede e conta como um dos 5 lugares dela (decisão do Pablo, 2026-12-17). TypeScript puro.
import type { Building as Obstacle, Campus } from './Campus';

export const WALLS = ['north', 'east', 'south', 'west'] as const;
/** Uma parede da sala (a porta do térreo fica sempre na sul, +z). */
export type Wall = (typeof WALLS)[number];

/** Um quadro de texto numa parede. */
export interface Board {
  readonly id: string;
  readonly textKey: string;
  /** Largura, em metros (o espaço que ocupa na parede). */
  readonly width: number;
  readonly wall: Wall;
  /** O centro ao longo da parede (de oeste para leste no norte e no sul; de norte para sul no leste e no oeste). */
  readonly offset: number;
}

/** Uma estação da sala (a mesa de uma missão): é obstáculo, como no produto. */
export interface Station {
  readonly id: string;
  readonly labelKey: string;
  readonly position: readonly [number, number];
  readonly size: readonly [number, number, number];
}

/** O elevador de um andar: numa parede, como um quadro. */
export interface Elevator {
  readonly wall: Wall;
  readonly offset: number;
}

/** A sala: um quadrado; `doorX` é o centro da porta na parede sul, ou `null` (andar de cima, sem porta). */
export interface Room {
  readonly halfSize: number;
  readonly doorX: number | null;
  readonly stations: readonly Station[];
  readonly boards: readonly Board[];
}

/** Meia largura do vão da porta. */
export const DOOR_HALF_WIDTH = 1;
/** Espessura das paredes. */
export const WALL_THICKNESS = 0.2;
/** Profundidade de um quadro. */
export const BOARD_DEPTH = 0.05;
/** A porta do elevador: largura (o espaço que ocupa na parede), altura e profundidade da moldura. */
export const ELEVATOR_WIDTH = 1.8;
export const ELEVATOR_HEIGHT = 2.4;
export const ELEVATOR_DEPTH = 0.3;
/** Distância (a partir da moldura) em que o aviso do elevador aparece. */
export const ELEVATOR_RADIUS = 1.6;
/**
 * Onde o aluno aparece ao chegar de elevador: 3 m para dentro, na frente da porta. Com 1,5 m (o da porta do térreo), a
 * câmera ficava presa entre o avatar e a parede e olhava de cima (achado nas capturas do e2e).
 */
export const ARRIVAL_DEPTH = 3;
/** Onde o avatar aparece ao entrar pela porta: 1,5 m para dentro. */
export const ENTRY_DEPTH = 1.5;
/** Até 5 quadros por parede (US75); o elevador ocupa um deles. */
export const WALL_ITEMS_PER_WALL = 5;
/** O teto de objetos por sala, como no produto. */
export const ITEMS_PER_ROOM = 20;
/** O id do elevador entre os obstáculos da sala (o aviso de proximidade usa este id). */
export const ELEVATOR_ID = 'elevator';
/** Raio de quem é só obstáculo: nenhuma distância o alcança. */
const OBSTACLE_ONLY = -1;

/** Onde um objeto de parede fica: o centro na face de dentro da parede, afastado `inset`, e a rotação para o centro. */
export function wallAnchor(halfSize: number, wall: Wall, offset: number, inset = 0): { x: number; z: number; rotationY: number; horizontal: boolean } {
  const d = halfSize - inset;
  if (wall === 'north') return { x: offset, z: -d, rotationY: 0, horizontal: true };
  if (wall === 'south') return { x: offset, z: d, rotationY: Math.PI, horizontal: true };
  if (wall === 'east') return { x: d, z: offset, rotationY: -Math.PI / 2, horizontal: false };
  return { x: -d, z: offset, rotationY: Math.PI / 2, horizontal: false };
}

/** Um retângulo no chão. */
interface Box {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

const boxAt = (x: number, z: number, sx: number, sz: number): Box => ({ minX: x - sx / 2, maxX: x + sx / 2, minZ: z - sz / 2, maxZ: z + sz / 2 });

/** O que a moldura do elevador ocupa no chão (um obstáculo fino encostado na parede). */
function elevatorBox(halfSize: number, e: Elevator): Box {
  const a = wallAnchor(halfSize, e.wall, e.offset, WALL_THICKNESS / 2 + ELEVATOR_DEPTH / 2);
  return a.horizontal ? boxAt(a.x, a.z, ELEVATOR_WIDTH, ELEVATOR_DEPTH) : boxAt(a.x, a.z, ELEVATOR_DEPTH, ELEVATOR_WIDTH);
}

/** O ponto de chegada pelo elevador: na frente da porta dele, olhando para o centro da sala. */
export function arrivalPoint(halfSize: number, e: Elevator): { x: number; z: number; heading: number } {
  const a = wallAnchor(halfSize, e.wall, e.offset, WALL_THICKNESS / 2 + ELEVATOR_DEPTH + ARRIVAL_DEPTH);
  // O heading 0 olha para +z; o objeto de parede olha para o centro com rotationY, e a frente do modelo é +z.
  return { x: a.x, z: a.z, heading: a.rotationY };
}

/** Onde o aluno aparece ao entrar pela porta do térreo, olhando para dentro. */
export function doorEntry(room: Room): { x: number; z: number; heading: number } | null {
  return room.doorX === null ? null : { x: room.doorX, z: room.halfSize - ENTRY_DEPTH, heading: Math.PI };
}

export type RoomProblemCode = 'ID_DUPLICATE' | 'ITEMS_TOO_MANY' | 'SIZE_NOT_POSITIVE' | 'WALL_ITEM_OUTSIDE' | 'WALL_ITEM_ON_DOOR' | 'WALL_ITEMS_OVERLAP' | 'WALL_ITEMS_TOO_MANY';

/** Um problema da sala: código estável (a tela traduz), o objeto apontado (o elevador é `elevator`) e a parede. */
export interface RoomProblem {
  readonly code: RoomProblemCode;
  readonly itemId: string;
  readonly wall?: Wall;
}

/**
 * O que impede a sala de ser publicada, com o elevador contado como um objeto da parede dele: dentro da parede, fora
 * do vão da porta, sem sobrepor outro da mesma parede e até 5 por parede. E até 20 objetos por sala.
 */
export function roomProblems(room: Room, elevator?: Elevator): RoomProblem[] {
  const out: RoomProblem[] = [];
  const onWalls = [...(elevator ? [{ id: ELEVATOR_ID, width: ELEVATOR_WIDTH, wall: elevator.wall, offset: elevator.offset }] : []), ...room.boards];
  const seen = new Set<string>();
  const perWall = new Map<Wall, number>();
  onWalls.forEach((it, i) => {
    const add = (code: RoomProblemCode, extra: Partial<RoomProblem> = {}) => out.push({ code, itemId: it.id, ...extra });
    if (seen.has(it.id)) add('ID_DUPLICATE');
    seen.add(it.id);
    if (i >= ITEMS_PER_ROOM) add('ITEMS_TOO_MANY');
    if (!(it.width > 0)) {
      add('SIZE_NOT_POSITIVE');
      return;
    }
    const count = (perWall.get(it.wall) ?? 0) + 1;
    perWall.set(it.wall, count);
    if (count > WALL_ITEMS_PER_WALL) add('WALL_ITEMS_TOO_MANY', { wall: it.wall });
    if (Math.abs(it.offset) + it.width / 2 > room.halfSize) add('WALL_ITEM_OUTSIDE');
    if (room.doorX !== null && it.wall === 'south' && Math.abs(it.offset - room.doorX) < DOOR_HALF_WIDTH + it.width / 2) add('WALL_ITEM_ON_DOOR');
    const before = onWalls.slice(0, i).filter((o) => o.wall === it.wall);
    if (before.some((o) => Math.abs(o.offset - it.offset) < (o.width + it.width) / 2)) add('WALL_ITEMS_OVERLAP');
  });
  return out;
}

/**
 * A sala como mini-campus (a técnica da sala 3D do produto): as paredes são o limite do mapa; as estações e a moldura
 * do elevador são obstáculos, e só o elevador tem raio de interação (o E abre o menu dos andares).
 *
 * @param room - A sala do andar.
 * @param elevator - O elevador do andar, se o prédio tem mais de um.
 * @param start - Onde o aluno aparece (pela porta ou pelo elevador).
 */
export function roomAsCampus(room: Room, elevator: Elevator | undefined, start: { x: number; z: number; heading: number }): Campus {
  const asObstacle = (id: string, labelKey: string, box: Box, height: number, radius = OBSTACLE_ONLY): Obstacle => ({
    id,
    labelKey,
    position: [(box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2],
    size: [box.maxX - box.minX, height, box.maxZ - box.minZ],
    color: '#111827',
    interactionRadius: radius,
  });
  return {
    halfSize: room.halfSize,
    start,
    buildings: [
      ...room.stations.map((s) => asObstacle(`station:${s.id}`, s.labelKey, boxAt(s.position[0], s.position[1], s.size[0], s.size[2]), s.size[1])),
      ...(elevator ? [asObstacle(ELEVATOR_ID, 'hud.elevator', elevatorBox(room.halfSize, elevator), ELEVATOR_HEIGHT, ELEVATOR_RADIUS)] : []),
    ],
  };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Converte o JSON de uma sala; formato errado falha ao abrir a página, com o campo. */
export function toRoom(raw: unknown, at: string): Room {
  const r = raw as { halfSize?: unknown; doorX?: unknown; stations?: unknown; boards?: unknown };
  if (!isNum(r.halfSize) || r.halfSize < 3 || r.halfSize > 15) throw new Error(`${at}: halfSize precisa estar entre 3 e 15`);
  if (r.doorX !== null && (!isNum(r.doorX) || Math.abs(r.doorX) > r.halfSize - DOOR_HALF_WIDTH - 0.5)) throw new Error(`${at}: a porta precisa caber na parede sul (ou doorX null)`);
  if (!Array.isArray(r.stations) || !Array.isArray(r.boards)) throw new Error(`${at}: stations e boards precisam ser listas`);
  const stations = (r.stations as Record<string, unknown>[]).map((s, i): Station => {
    const p = s.position as unknown[];
    const z = s.size as unknown[];
    if (typeof s.id !== 'string' || typeof s.labelKey !== 'string' || !Array.isArray(p) || p.length !== 2 || !p.every(isNum) || !Array.isArray(z) || z.length !== 3 || !z.every(isNum)) {
      throw new Error(`${at}.stations[${i}]: id, labelKey, position [x, z] e size [l, a, p]`);
    }
    return { id: s.id, labelKey: s.labelKey, position: [p[0] as number, p[1] as number], size: [z[0] as number, z[1] as number, z[2] as number] };
  });
  const boards = (r.boards as Record<string, unknown>[]).map((b, i): Board => {
    if (typeof b.id !== 'string' || typeof b.textKey !== 'string' || !isNum(b.width) || !WALLS.includes(b.wall as Wall) || !isNum(b.offset)) throw new Error(`${at}.boards[${i}]: id, textKey, width, wall e offset`);
    return { id: b.id, textKey: b.textKey, width: b.width, wall: b.wall as Wall, offset: b.offset };
  });
  return { halfSize: r.halfSize, doorX: r.doorX as number | null, stations, boards };
}

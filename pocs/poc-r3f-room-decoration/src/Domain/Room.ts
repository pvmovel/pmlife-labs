// Domain: a sala de um prédio, no mesmo formato do PMLife (US32, US37, US75, US76 e US82): um quadrado com a porta na
// parede sul, as estações das missões, os objetos de aula na parede ou em pé no chão e, às vezes, o elevador. Desde a
// US110, a sala ganha a decoração: os móveis no chão e os quadros e as prateleiras nas paredes. TypeScript puro.

/** As paredes da sala. A porta fica sempre na parede sul (+z). */
export const WALLS = ['north', 'east', 'south', 'west'] as const;
/** Uma parede. */
export type Wall = (typeof WALLS)[number];

/** Um retângulo no chão, alinhado aos eixos. */
export interface Footprint {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** A estação de uma missão: a mesa onde o aluno cumpre a missão. */
export interface Station {
  readonly id: string;
  /** O centro no chão `[x, z]`, em metros, com a origem no centro da sala. */
  readonly position: readonly [number, number];
  /** Largura (x), altura (y) e profundidade (z). */
  readonly size: readonly [number, number, number];
  readonly color: string;
}

/** Um objeto de aula na parede (o quadro, o totem, o quiz): ocupa um trecho da parede, do chão até perto de 2,4 m. */
export interface WallItem {
  readonly id: string;
  readonly kind: string;
  readonly wall: Wall;
  /** O centro ao longo da parede, a partir do meio dela (de oeste para leste no norte e no sul; de norte para sul no leste e no oeste). */
  readonly offset: number;
  readonly width: number;
}

/** Um objeto de aula em pé no chão (US75): ocupa a largura × 0,5 m, de frente para uma parede. */
export interface FloorItem {
  readonly id: string;
  readonly kind: string;
  readonly x: number;
  readonly z: number;
  readonly facing: Wall;
  readonly width: number;
}

/** O elevador (US76), numa parede. */
export interface Elevator {
  readonly wall: Wall;
  readonly offset: number;
}

/** Um móvel no chão da sala (US110). */
export interface FloorProp {
  /** O id do modelo no catálogo dos móveis (só `furniture`). */
  readonly model: string;
  /** O centro no chão `[x, z]`, em metros. */
  readonly at: readonly [number, number];
  /** Para onde a frente olha, em graus (0 a 359; 0 = de frente para o sul, a porta). Padrão: 0. */
  readonly rotation?: number;
  /** O tamanho, de 0,5 a 1,5. Padrão: 1. */
  readonly scale?: number;
}

/** Um quadro ou uma prateleira pendurados na parede (US110). */
export interface WallProp {
  /** O id do modelo no catálogo (só `wall-decor`). */
  readonly model: string;
  readonly wall: Wall;
  /** O centro ao longo da parede, como nos objetos de aula. */
  readonly offset: number;
  /** A altura do centro, em metros do chão. Padrão: {@link WALL_PROP_HEIGHT}. */
  readonly height?: number;
}

/** Um objeto da decoração: no chão ou na parede. */
export type RoomProp = FloorProp | WallProp;

/** A decoração da sala: a automática (o padrão, sem migration) ou nenhuma. A feita à mão é o campo `props`. */
export type DecorMode = 'auto' | 'none';

/** A sala. */
export interface Room {
  readonly id: string;
  /** Meio lado: as paredes têm 2 × halfSize metros. */
  readonly halfSize: number;
  /** A posição x da porta na parede sul; sem ela, a sala é um andar de cima (só o elevador). */
  readonly doorX?: number;
  readonly elevator?: Elevator;
  readonly stations: readonly Station[];
  readonly wallItems: readonly WallItem[];
  readonly floorItems: readonly FloorItem[];
  /** A altura das paredes (US82). Padrão: 3 m. */
  readonly wallHeight?: number;
  /** A decoração feita à mão (US110); sem o campo, vale o `decor`. */
  readonly props?: readonly RoomProp[];
  /** Sem `props`: a automática (o padrão) ou nenhuma. */
  readonly decor?: DecorMode;
}

/** Espessura das paredes. */
export const WALL_THICKNESS = 0.2;
/** Meia largura do vão da porta. */
export const DOOR_HALF_WIDTH = 1;
/** Meia largura da porta do elevador na parede. */
export const ELEVATOR_HALF_WIDTH = 1;
/** Profundidade de um objeto de aula no chão. */
export const FLOOR_DEPTH = 0.5;
/** A espessura do totem encostado na parede. */
export const WALL_ITEM_DEPTH = 0.12;
/** O alcance da tecla E nas estações, a partir da borda da mesa (US32). */
export const STATION_RADIUS = 1.4;
/** O alcance dos objetos de aula, a partir da face deles (US38). */
export const ITEM_RADIUS = 1.6;
/** Onde o avatar aparece ao entrar: 1,5 m para dentro da porta. */
export const ENTRY_DEPTH = 1.5;
/** A altura padrão das paredes. */
export const DEFAULT_WALL_HEIGHT = 3;
/** A altura padrão do centro de um quadro na parede. */
export const WALL_PROP_HEIGHT = 1.7;
/** Até onde sobe um objeto de aula na parede (o quadro pequeno vai de 0,85 m a 2,35 m). */
export const WALL_ITEM_TOP = 2.4;

export const footprintAt = (x: number, z: number, w: number, d: number): Footprint => ({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });

export const overlaps = (a: Footprint, b: Footprint, gap = 0): boolean => a.minX < b.maxX + gap && a.maxX > b.minX - gap && a.minZ < b.maxZ + gap && a.maxZ > b.minZ - gap;

/** A distância de um ponto até o retângulo (0 dentro dele). */
export function distanceTo(f: Footprint, x: number, z: number): number {
  const dx = Math.max(f.minX - x, 0, x - f.maxX);
  const dz = Math.max(f.minZ - z, 0, z - f.maxZ);
  return Math.hypot(dx, dz);
}

export const isFloorProp = (p: RoomProp): p is FloorProp => 'at' in p;
export const isWallProp = (p: RoomProp): p is WallProp => 'wall' in p;
export const wallHeightOf = (room: Room): number => room.wallHeight ?? DEFAULT_WALL_HEIGHT;

/** O ponto na face interna de uma parede, a rotação que vira a frente de um objeto para dentro e o sentido da parede. */
export function wallAnchor(halfSize: number, wall: Wall, offset: number, inset = WALL_THICKNESS / 2): { x: number; z: number; rotationY: number; horizontal: boolean } {
  const d = halfSize - inset;
  if (wall === 'north') return { x: offset, z: -d, rotationY: 0, horizontal: true };
  if (wall === 'south') return { x: offset, z: d, rotationY: Math.PI, horizontal: true };
  if (wall === 'east') return { x: d, z: offset, rotationY: -Math.PI / 2, horizontal: false };
  return { x: -d, z: offset, rotationY: Math.PI / 2, horizontal: false };
}

export const stationFootprint = (s: Station): Footprint => footprintAt(s.position[0], s.position[1], s.size[0], s.size[2]);

export function floorItemFootprint(i: FloorItem): Footprint {
  const across = i.facing === 'east' || i.facing === 'west';
  return across ? footprintAt(i.x, i.z, FLOOR_DEPTH, i.width) : footprintAt(i.x, i.z, i.width, FLOOR_DEPTH);
}

/** O que um objeto de aula na parede ocupa no chão: um obstáculo fino encostado nela. */
export function wallItemFootprint(halfSize: number, i: WallItem): Footprint {
  const a = wallAnchor(halfSize, i.wall, i.offset, WALL_THICKNESS / 2 + WALL_ITEM_DEPTH / 2);
  return a.horizontal ? footprintAt(a.x, a.z, i.width, WALL_ITEM_DEPTH) : footprintAt(a.x, a.z, WALL_ITEM_DEPTH, i.width);
}

/** O retângulo diante do elevador que precisa ficar livre (2,4 m de largura por 2 m de fundo). */
export function elevatorZone(halfSize: number, e: Elevator): Footprint {
  const a = wallAnchor(halfSize, e.wall, e.offset, WALL_THICKNESS / 2 + 1);
  return a.horizontal ? footprintAt(a.x, a.z, 2 * ELEVATOR_HALF_WIDTH + 0.4, 2) : footprintAt(a.x, a.z, 2, 2 * ELEVATOR_HALF_WIDTH + 0.4);
}

/** O corredor da entrada: da porta até 3 m para dentro, com a largura do vão e uma folga de cada lado. */
export function doorZone(room: Room): Footprint | null {
  if (room.doorX === undefined) return null;
  const h = room.halfSize;
  return { minX: room.doorX - DOOR_HALF_WIDTH - 0.3, maxX: room.doorX + DOOR_HALF_WIDTH + 0.3, minZ: h - 3, maxZ: h };
}

/** Onde o avatar aparece: 1,5 m para dentro da porta, ou diante do elevador no andar sem porta. */
export function spawnOf(room: Room): { x: number; z: number; heading: number } {
  if (room.doorX !== undefined) return { x: room.doorX, z: room.halfSize - ENTRY_DEPTH, heading: Math.PI };
  const e = room.elevator ?? { wall: 'north' as Wall, offset: 0 };
  const a = wallAnchor(room.halfSize, e.wall, e.offset, WALL_THICKNESS / 2 + 1.5);
  return { x: a.x, z: a.z, heading: a.rotationY };
}

/** Os trechos ocupados de uma parede: os objetos de aula, a porta e o elevador, como intervalos `[início, fim]` ao longo dela. */
export function wallSpans(room: Room, wall: Wall): { from: number; to: number; what: 'item' | 'door' | 'elevator' }[] {
  const spans: { from: number; to: number; what: 'item' | 'door' | 'elevator' }[] = [];
  for (const i of room.wallItems) if (i.wall === wall) spans.push({ from: i.offset - i.width / 2, to: i.offset + i.width / 2, what: 'item' });
  if (wall === 'south' && room.doorX !== undefined) spans.push({ from: room.doorX - DOOR_HALF_WIDTH, to: room.doorX + DOOR_HALF_WIDTH, what: 'door' });
  if (room.elevator?.wall === wall) spans.push({ from: room.elevator.offset - ELEVATOR_HALF_WIDTH, to: room.elevator.offset + ELEVATOR_HALF_WIDTH, what: 'elevator' });
  return spans;
}

// Domain: as edições da decoração feita à mão, a partir de onde o avatar está (o que a demonstração faz pelas teclas e o
// editor do mundo vai fazer na Etapa 2). Cada edição devolve uma lista nova; quem chama confere as regras
// (roomDecorProblems) antes de aceitar, como ao publicar no produto. TypeScript puro.
import type { AvatarState } from './Movement';
import { WALLS, isFloorProp, wallAnchor, type FloorProp, type RoomProp, type Wall, type WallProp } from './Room';

/** A distância à frente do avatar em que o móvel novo aparece. */
export const PLACE_AHEAD = 1.6;

const round = (v: number) => Math.round(v * 100) / 100;

/** O giro em graus (inteiro, de 0 a 359) que vira a frente do móvel para o avatar. */
export function facingAvatar(heading: number): number {
  const deg = Math.round((heading * 180) / Math.PI + 180);
  return ((deg % 360) + 360) % 360;
}

/** Põe o móvel à frente do avatar, virado para ele. */
export function placeInFront(props: readonly RoomProp[], model: string, a: AvatarState): RoomProp[] {
  const at: [number, number] = [round(a.x + Math.sin(a.heading) * PLACE_AHEAD), round(a.z + Math.cos(a.heading) * PLACE_AHEAD)];
  return [...props, { model, at, rotation: facingAvatar(a.heading) }];
}

/** O centro de um objeto no chão (o quadro conta pelo ponto dele na parede). */
function centerOf(halfSize: number, p: RoomProp): [number, number] {
  if (isFloorProp(p)) return [p.at[0], p.at[1]];
  const a = wallAnchor(halfSize, p.wall, p.offset);
  return [a.x, a.z];
}

/** O índice do objeto mais perto do avatar (só os do chão, ou todos), ou -1. */
export function nearestProp(halfSize: number, props: readonly RoomProp[], x: number, z: number, onlyFloor = false): number {
  let best = -1;
  let dist = Infinity;
  props.forEach((p, i) => {
    if (onlyFloor && !isFloorProp(p)) return;
    const [cx, cz] = centerOf(halfSize, p);
    const d = Math.hypot(cx - x, cz - z);
    if (d < dist) {
      dist = d;
      best = i;
    }
  });
  return best;
}

/** Gira 90° o móvel mais perto. */
export function rotateNearest(halfSize: number, props: readonly RoomProp[], x: number, z: number): { props: RoomProp[]; rotated: FloorProp | null } {
  const i = nearestProp(halfSize, props, x, z, true);
  if (i < 0) return { props: [...props], rotated: null };
  const p = props[i] as FloorProp;
  const rotated: FloorProp = { ...p, rotation: ((p.rotation ?? 0) + 90) % 360 };
  return { props: props.map((q, k) => (k === i ? rotated : q)), rotated };
}

/** Tira o objeto mais perto (móvel ou quadro). */
export function removeNearest(halfSize: number, props: readonly RoomProp[], x: number, z: number): { props: RoomProp[]; removed: RoomProp | null } {
  const i = nearestProp(halfSize, props, x, z);
  if (i < 0) return { props: [...props], removed: null };
  return { props: props.filter((_, k) => k !== i), removed: props[i] };
}

/** A parede mais perto do avatar e o ponto dele ao longo dela. */
export function nearestWall(halfSize: number, x: number, z: number): { wall: Wall; offset: number } {
  const gaps: Record<Wall, number> = { north: z + halfSize, south: halfSize - z, east: halfSize - x, west: x + halfSize };
  const wall = WALLS.reduce((a, b) => (gaps[b] < gaps[a] ? b : a));
  return { wall, offset: round(wall === 'north' || wall === 'south' ? x : z) };
}

/** Pendura o quadro na parede mais perto, na altura do avatar. */
export function hangOnNearestWall(halfSize: number, props: readonly RoomProp[], model: string, a: AvatarState): RoomProp[] {
  const { wall, offset } = nearestWall(halfSize, a.x, a.z);
  const p: WallProp = { model, wall, offset };
  return [...props, p];
}

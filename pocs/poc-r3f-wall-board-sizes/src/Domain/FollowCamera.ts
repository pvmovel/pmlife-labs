// Domain: câmera em 3ª pessoa. Fica atrás e acima do avatar e o persegue com suavização. Na sala com a parede alta
// (complemento da US82, pedido do Pablo, 2026-12-06), ela se afasta e se inclina para mostrar a parede inteira, do chão
// ao topo (roomFollow e roomLook); presa perto da parede de trás, desce por cima do ombro (roomCameraHeight), para o
// avatar continuar na tela; com a parede de 3 m, fica como sempre.
import type { AvatarState } from './Movement';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface FollowConfig {
  /** Distância atrás do avatar. */
  readonly distance: number;
  /** Altura da câmera. */
  readonly height: number;
  /** Rapidez da perseguição (1/s): maior = mais "grudada". */
  readonly stiffness: number;
  /** Altura do ponto para onde a câmera olha (acima do avatar, para enquadrar os prédios e os rótulos). */
  readonly lookHeight: number;
}

export const DEFAULT_FOLLOW: FollowConfig = { distance: 7, height: 4.5, stiffness: 6, lookHeight: 2.5 };

/** Onde a câmera quer estar: atrás do avatar, na direção oposta à que ele olha. */
export function cameraTarget(avatar: AvatarState, cfg: FollowConfig = DEFAULT_FOLLOW): Vec3 {
  return {
    x: avatar.x - Math.sin(avatar.heading) * cfg.distance,
    y: cfg.height,
    z: avatar.z - Math.cos(avatar.heading) * cfg.distance,
  };
}

/**
 * Aproxima `current` de `target` (lerp) com fator 1 − e^(−k·dt): o resultado depende do tempo,
 * não do número de quadros. A câmera se move igual a 30 ou a 144 quadros por segundo.
 */
export function damp(current: Vec3, target: Vec3, stiffness: number, dt: number): Vec3 {
  const a = 1 - Math.exp(-stiffness * Math.max(dt, 0));
  return {
    x: current.x + (target.x - current.x) * a,
    y: current.y + (target.y - current.y) * a,
    z: current.z + (target.z - current.z) * a,
  };
}

/** O campo de visão vertical da câmera da sala, em graus (o mesmo do Canvas). */
export const ROOM_FOV = 60;
/** A folga em cima e embaixo da tela, em graus: o topo da parede não fica colado na borda. */
const MARGIN = 4;
/** A distância do avatar até a parede da frente que a regra garante (ele para perto dela para ler um quadro). */
const NEAR_WALL = 1.5;
const deg = (rad: number) => (rad * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;

/**
 * Onde a câmera fica na sala, pela altura da parede: com 3 m, a de sempre (DEFAULT_FOLLOW); mais alta, a menor
 * distância atrás do avatar em que cabem, nos 60° da tela, os pés do avatar e o topo da parede da frente (com o avatar a
 * 1,5 m dela), com a câmera até 60% da altura da parede (nunca no topo, olhando para baixo) e, entre as que cabem, a
 * altura mais perto da de sempre. A distância não passa do que a sala deixa (a câmera fica dentro das paredes); sem
 * lugar, fica a que chega mais perto de caber, e o roomLook prefere mostrar a parede.
 *
 * @param wallHeight - A altura da parede, em metros.
 * @param halfSize - Metade do lado da sala.
 */
export function roomFollow(wallHeight: number, halfSize: number): FollowConfig {
  if (wallHeight <= 3) return DEFAULT_FOLLOW;
  const maxDistance = Math.max(2 * halfSize - NEAR_WALL - 0.4, DEFAULT_FOLLOW.distance);
  const maxHeight = Math.max(DEFAULT_FOLLOW.height, 0.6 * wallHeight);
  const span = ROOM_FOV - 2 * MARGIN;
  const over = (d: number, h: number) => deg(Math.atan(h / d)) + deg(Math.atan((wallHeight - h) / (d + NEAR_WALL))) - span;
  let fallback = { d: DEFAULT_FOLLOW.distance, h: DEFAULT_FOLLOW.height, over: Infinity };
  let chosen: { d: number; h: number } | null = null;
  for (let d = DEFAULT_FOLLOW.distance; d <= maxDistance + 1e-9 && !chosen; d += 0.25) {
    for (let h = 2; h <= maxHeight + 1e-9; h += 0.25) {
      const o = over(d, h);
      if (o <= 0 && (!chosen || Math.abs(h - DEFAULT_FOLLOW.height) < Math.abs(chosen.h - DEFAULT_FOLLOW.height))) chosen = { d, h };
      if (o < fallback.over) fallback = { d, h, over: o };
    }
  }
  const b = chosen ?? fallback;
  return { ...DEFAULT_FOLLOW, distance: b.d, height: b.h, lookHeight: roomLook(wallHeight, b.h, b.d, b.d + NEAR_WALL) };
}

/**
 * A distância do avatar até a parede da frente, na direção em que ele olha (a sala é um quadrado de lado 2·halfSize).
 */
export function frontWallDistance(avatar: AvatarState, halfSize: number): number {
  const dx = Math.sin(avatar.heading);
  const dz = Math.cos(avatar.heading);
  const along = (p: number, d: number) => (Math.abs(d) < 1e-9 ? Infinity : ((d > 0 ? halfSize : -halfSize) - p) / d);
  return Math.max(0, Math.min(along(avatar.x, dx), along(avatar.z, dz)));
}

/** A altura da cabeça do avatar, em metros (o boneco tem 1,8 m). */
export const AVATAR_HEAD = 1.8;

/**
 * A altura da câmera na sala, pela distância de verdade até o avatar (`toAvatar`, depois de presa nas paredes) e até a
 * parede da frente (`toWall`). Se cabem os pés do avatar e o topo da parede, a do roomFollow (`height`). Se não cabem
 * (a câmera presa perto da parede de trás, como quando o avatar entra pela porta), ela desce até onde a cabeça do avatar
 * e o topo da parede cabem juntos, por cima do ombro, sem ficar abaixo de 40 cm acima da cabeça. Com a parede de 3 m,
 * a de sempre.
 */
export function roomCameraHeight(wallHeight: number, height: number, toAvatar: number, toWall: number): number {
  if (wallHeight <= 3) return height;
  const d = Math.max(toAvatar, 0.5);
  const w = Math.max(toWall, 0.5);
  const span = ROOM_FOV - 2 * MARGIN;
  const fits = (h: number, low: number) => deg(Math.atan((h - low) / d)) + deg(Math.atan((wallHeight - h) / w)) <= span;
  if (fits(height, 0)) return height;
  const lowest = AVATAR_HEAD + 0.4;
  for (let h = height; h > lowest; h -= 0.05) if (fits(h, AVATAR_HEAD)) return h;
  return Math.min(lowest, height);
}

/**
 * Para onde a câmera olha (a altura do ponto acima do avatar), pela distância de verdade até o avatar (`toAvatar`) e
 * até a parede da frente (`toWall`): se cabem os pés do avatar e o topo da parede, o meio entre os dois; se não cabem
 * (a câmera presa perto da parede de trás), o topo da parede fica no alto da tela, e os pés podem sair por baixo.
 */
export function roomLook(wallHeight: number, cameraHeight: number, toAvatar: number, toWall: number): number {
  if (wallHeight <= 3) return DEFAULT_FOLLOW.lookHeight;
  const d = Math.max(toAvatar, 0.5);
  const feet = Math.atan(cameraHeight / d);
  const top = Math.atan((wallHeight - cameraHeight) / Math.max(toWall, 0.5));
  const half = rad(ROOM_FOV / 2 - MARGIN);
  // O ângulo do centro da tela acima do horizonte (negativo: abaixo).
  const center = feet + top <= 2 * half ? (top - feet) / 2 : top - half;
  return cameraHeight + d * Math.tan(center);
}

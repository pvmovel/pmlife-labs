// Domain: um passo do avatar dentro da sala, como na cidade (US68): frente e trás andam na direção do avatar, esquerda e
// direita giram, e a colisão é resolvida por eixo (encostar num móvel desliza por ele em vez de travar). Os obstáculos são
// as paredes, as estações, os objetos de aula e, desde a US110, os móveis sólidos da decoração. TypeScript puro.
import { WALL_THICKNESS, type Footprint } from './Room';

export interface AvatarState {
  readonly x: number;
  readonly z: number;
  /** Para onde o avatar olha, em radianos (0 = +z; aumenta girando para a esquerda). */
  readonly heading: number;
}

export interface MoveInput {
  readonly forward: boolean;
  readonly backward: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

export interface MovementConfig {
  readonly speed: number;
  readonly turnSpeed: number;
  /** Meia largura da caixa do avatar. */
  readonly radius: number;
  /** Maior dt aceito: uma aba que volta do segundo plano não pode teleportar o avatar. */
  readonly maxDt: number;
}

export const DEFAULT_MOVEMENT: MovementConfig = { speed: 4, turnSpeed: 2.5, radius: 0.5, maxDt: 1 / 30 };

const hit = (x: number, z: number, r: number, f: Footprint) => x + r > f.minX && x - r < f.maxX && z + r > f.minZ && z - r < f.maxZ;

/** Avança o avatar por `dt` segundos, dentro das paredes da sala (`halfSize`) e fora dos obstáculos. */
export function step(state: AvatarState, input: MoveInput, dt: number, halfSize: number, obstacles: readonly Footprint[], cfg: MovementConfig = DEFAULT_MOVEMENT): AvatarState {
  const t = Math.min(Math.max(dt, 0), cfg.maxDt);
  const turn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const heading = state.heading + turn * cfg.turnSpeed * t;
  const move = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
  let { x, z } = state;
  if (move !== 0) {
    const distance = move * cfg.speed * t;
    // Subpassos menores que o avatar: nunca atravessa um móvel fino, mesmo num quadro lento.
    const parts = Math.max(1, Math.ceil(Math.abs(distance) / cfg.radius));
    const dx = (Math.sin(heading) * distance) / parts;
    const dz = (Math.cos(heading) * distance) / parts;
    const r = cfg.radius;
    const limit = halfSize - WALL_THICKNESS / 2 - r;
    for (let i = 0; i < parts; i++) {
      let nx = Math.min(limit, Math.max(-limit, x + dx));
      for (const f of obstacles) if (hit(nx, z, r, f)) nx = dx > 0 ? f.minX - r : f.maxX + r;
      x = nx;
      let nz = Math.min(limit, Math.max(-limit, z + dz));
      for (const f of obstacles) if (hit(x, nz, r, f)) nz = dz > 0 ? f.minZ - r : f.maxZ + r;
      z = nz;
    }
  }
  return { x, z, heading };
}

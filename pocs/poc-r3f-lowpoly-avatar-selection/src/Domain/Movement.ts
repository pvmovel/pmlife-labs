// Domain: um passo do avatar. TypeScript puro: o R3F só lê o teclado e aplica o resultado a cada quadro.
//
// Controles (estilo RPG em 3ª pessoa): frente/trás andam na direção do avatar; esquerda/direita giram. Nesta PoC a
// praça não tem prédios: o avatar só fica dentro dela.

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
  /** Shift: corre. */
  readonly run?: boolean;
}

export interface MovementConfig {
  /** Metros por segundo, andando. */
  readonly speed: number;
  /** Quantas vezes mais rápido correndo. */
  readonly runFactor: number;
  /** Radianos por segundo. */
  readonly turnSpeed: number;
  /** Meia largura da caixa do avatar. */
  readonly radius: number;
  /** Maior dt aceito: uma aba que volta do segundo plano não pode teleportar o avatar. */
  readonly maxDt: number;
}

export const DEFAULT_MOVEMENT: MovementConfig = { speed: 3, runFactor: 2, turnSpeed: 2.5, radius: 0.5, maxDt: 1 / 30 };

/** A praça: um quadrado de lado 2·halfSize. */
export interface Arena {
  readonly halfSize: number;
}

/** Avança o avatar por `dt` segundos, dentro da praça. Devolve também a velocidade, para a animação. */
export function step(state: AvatarState, input: MoveInput, dt: number, arena: Arena, cfg: MovementConfig = DEFAULT_MOVEMENT): AvatarState & { speed: number } {
  const t = Math.min(Math.max(dt, 0), cfg.maxDt);
  const turn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const heading = state.heading + turn * cfg.turnSpeed * t;
  const move = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
  const speed = move === 0 ? 0 : cfg.speed * (input.run ? cfg.runFactor : 1);
  const limit = arena.halfSize - cfg.radius;
  const x = Math.min(limit, Math.max(-limit, state.x + Math.sin(heading) * move * speed * t));
  const z = Math.min(limit, Math.max(-limit, state.z + Math.cos(heading) * move * speed * t));
  return { x, z, heading, speed };
}

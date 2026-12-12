// Domain: os colegas da turma, simulados (US65). Na PoC não há servidor: cada colega escolhe um ponto da praça e vai
// até ele andando ou correndo, para um pouco e escolhe outro. É determinístico (a mesma semente dá o mesmo passeio),
// para os testes e o e2e conferirem.

export interface Walker {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  /** Metros por segundo agora (0 parado). */
  readonly speed: number;
  readonly targetX: number;
  readonly targetZ: number;
  /** Segundos que ainda fica parado. */
  readonly rest: number;
  /** Este trecho é correndo? */
  readonly running: boolean;
}

export interface CrowdState {
  readonly walkers: readonly Walker[];
  readonly seed: number;
}

/** Gerador pseudoaleatório pequeno (mulberry32): devolve o número e a semente seguinte. */
export function random(seed: number): [number, number] {
  let t = (seed + 0x6d2b79f5) | 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

export const WALK_SPEED = 1.6;
export const RUN_SPEED = 4.2;

export function createCrowd(count: number, halfSize: number, seed = 65): CrowdState {
  let s = seed;
  const rnd = () => { const [v, n] = random(s); s = n; return v; };
  const walkers: Walker[] = [];
  for (let id = 0; id < count; id++) {
    const x = (rnd() * 2 - 1) * halfSize * 0.8, z = (rnd() * 2 - 1) * halfSize * 0.8;
    walkers.push({ id, x, z, heading: rnd() * Math.PI * 2, speed: 0, targetX: x, targetZ: z, rest: rnd() * 2, running: false });
  }
  return { walkers, seed: s };
}

/** Avança todos os colegas por `dt` segundos. */
export function stepCrowd(state: CrowdState, dt: number, halfSize: number): CrowdState {
  let s = state.seed;
  const rnd = () => { const [v, n] = random(s); s = n; return v; };
  const t = Math.min(Math.max(dt, 0), 1 / 15);
  const walkers = state.walkers.map((w): Walker => {
    if (w.rest > 0) {
      const rest = w.rest - t;
      if (rest > 0) return { ...w, rest, speed: 0 };
      const r = halfSize * 0.85;
      return { ...w, rest: 0, targetX: (rnd() * 2 - 1) * r, targetZ: (rnd() * 2 - 1) * r, running: rnd() < 0.25, speed: 0 };
    }
    const dx = w.targetX - w.x, dz = w.targetZ - w.z, d = Math.hypot(dx, dz);
    const speed = w.running ? RUN_SPEED : WALK_SPEED;
    if (d <= speed * t) return { ...w, x: w.targetX, z: w.targetZ, speed: 0, rest: 1 + rnd() * 3 };
    return { ...w, x: w.x + (dx / d) * speed * t, z: w.z + (dz / d) * speed * t, heading: Math.atan2(dx, dz), speed };
  });
  return { walkers, seed: s };
}

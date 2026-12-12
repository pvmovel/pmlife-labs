// A escala do avatar (US79): um número muda, juntos, a colisão, a velocidade e a câmera.
import { describe, expect, it } from 'vitest';
import { DEFAULT_FOLLOW } from '../Domain/FollowCamera';
import { DEFAULT_MOVEMENT, step } from '../Domain/Movement';
import { AVATAR_SCALE, followAt, LEGACY_SCALE, movementAt } from '../Domain/Scale';

const W = { forward: true, backward: false, left: false, right: false };

describe('a escala do avatar', () => {
  it('na escala de antes, tudo como era', () => {
    expect(movementAt(LEGACY_SCALE)).toEqual(DEFAULT_MOVEMENT);
    expect(followAt(LEGACY_SCALE)).toEqual(DEFAULT_FOLLOW);
  });
  it('na escala nova, a colisão encolhe com o corpo e a velocidade com a raiz da escala', () => {
    const m = movementAt(AVATAR_SCALE);
    expect(m.radius).toBeCloseTo(0.3);
    expect(m.speed).toBeCloseTo(3 * Math.sqrt(0.6));
    expect(m.turnSpeed).toBe(DEFAULT_MOVEMENT.turnSpeed);
  });
  it('a câmera chega mais perto e mais baixo, com a raiz da escala', () => {
    const f = followAt(AVATAR_SCALE);
    expect(f.distance).toBeCloseTo(7 * Math.sqrt(0.6));
    expect(f.height).toBeCloseTo(4.5 * Math.sqrt(0.6));
    expect(f.stiffness).toBe(DEFAULT_FOLLOW.stiffness);
  });
  it('o avatar para na borda da praça, a meia largura dele antes do limite', () => {
    const walk = (scale: number) => {
      let s = { x: 0, z: 0, heading: Math.PI };
      for (let i = 0; i < 900; i++) s = step(s, W, 1 / 60, { halfSize: 14 }, movementAt(scale));
      return s.z;
    };
    expect(walk(LEGACY_SCALE)).toBeCloseTo(-13.5);
    expect(walk(AVATAR_SCALE)).toBeCloseTo(-13.7);
  });
  it('correndo (Shift), a velocidade dobra; parado, é zero', () => {
    const arena = { halfSize: 14 };
    expect(step({ x: 0, z: 0, heading: 0 }, W, 1 / 60, arena).speed).toBe(3);
    expect(step({ x: 0, z: 0, heading: 0 }, { ...W, run: true }, 1 / 60, arena).speed).toBe(6);
    expect(step({ x: 0, z: 0, heading: 0 }, { ...W, forward: false }, 1 / 60, arena).speed).toBe(0);
  });
});

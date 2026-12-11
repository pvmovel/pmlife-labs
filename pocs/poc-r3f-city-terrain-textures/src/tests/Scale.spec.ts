// A escala do avatar (US79): um número muda, juntos, a colisão, a velocidade e a câmera; o mapa não muda.
import { describe, expect, it } from 'vitest';
import { toCampus } from '../Domain/Campus';
import { DEFAULT_FOLLOW } from '../Domain/FollowCamera';
import { DEFAULT_MOVEMENT, step } from '../Domain/Movement';
import { AVATAR_SCALE, followAt, LEGACY_SCALE, movementAt } from '../Domain/Scale';
import none from '../Content/cities/none.json';

const W = { forward: true, backward: false, left: false, right: false };

describe('a escala do avatar', () => {
  it('na escala de antes, tudo como era', () => {
    expect(movementAt(LEGACY_SCALE)).toEqual(DEFAULT_MOVEMENT);
    expect(followAt(LEGACY_SCALE)).toEqual(DEFAULT_FOLLOW);
  });
  it('na escala nova, a colisão encolhe com o corpo e a velocidade com a raiz da escala', () => {
    const m = movementAt(AVATAR_SCALE);
    expect(m.radius).toBeCloseTo(0.3);
    expect(m.speed).toBeCloseTo(6 * Math.sqrt(0.6));
    expect(m.turnSpeed).toBe(DEFAULT_MOVEMENT.turnSpeed);
  });
  it('a câmera chega mais perto e mais baixo, com a raiz da escala', () => {
    const f = followAt(AVATAR_SCALE);
    expect(f.distance).toBeCloseTo(7 * Math.sqrt(0.6));
    expect(f.height).toBeCloseTo(4.5 * Math.sqrt(0.6));
    expect(f.stiffness).toBe(DEFAULT_FOLLOW.stiffness);
  });
  it('o avatar menor encosta mais perto da parede: para 0,3 m antes dela, e não 0,5', () => {
    // Da partida (0, 12.5) olhando para -z, o primeiro prédio em x = 0 é o Laboratório, com a parede em z = -7.
    const city = toCampus(none);
    const walk = (scale: number) => {
      let s = { x: city.start.x, z: city.start.z, heading: city.start.heading };
      for (let i = 0; i < 600; i++) s = step(s, W, 1 / 60, city, movementAt(scale));
      return s.z;
    };
    expect(walk(LEGACY_SCALE)).toBeCloseTo(-6.5);
    expect(walk(AVATAR_SCALE)).toBeCloseTo(-6.7);
  });
});

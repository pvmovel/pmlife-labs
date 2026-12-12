// Os colegas simulados (US65): o passeio é determinístico, ninguém sai da praça e cada um anda, corre e para.
import { describe, expect, it } from 'vitest';
import { createCrowd, random, RUN_SPEED, stepCrowd, WALK_SPEED } from '../Domain/Crowd';

const HALF = 14;

describe('os colegas na praça', () => {
  it('a mesma semente dá o mesmo passeio', () => {
    const run = () => {
      let c = createCrowd(24, HALF);
      for (let i = 0; i < 300; i++) c = stepCrowd(c, 1 / 30, HALF);
      return c.walkers.map((w) => [w.x, w.z]);
    };
    expect(run()).toEqual(run());
  });
  it('o gerador fica entre 0 e 1', () => {
    let s = 1;
    for (let i = 0; i < 1000; i++) {
      const [v, next] = random(s);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      s = next;
    }
  });
  it('ninguém sai da praça, e cada um para, anda e corre', () => {
    let c = createCrowd(24, HALF);
    const speeds = new Set<number>();
    for (let i = 0; i < 30 * 60; i++) {
      c = stepCrowd(c, 1 / 30, HALF);
      for (const w of c.walkers) {
        expect(Math.abs(w.x)).toBeLessThanOrEqual(HALF);
        expect(Math.abs(w.z)).toBeLessThanOrEqual(HALF);
        speeds.add(w.speed);
      }
    }
    expect([...speeds].sort((a, b) => a - b)).toEqual([0, WALK_SPEED, RUN_SPEED]);
  });
  it('um quadro muito longo (aba em segundo plano) não teleporta ninguém', () => {
    const c = createCrowd(4, HALF);
    const moved = stepCrowd({ ...c, walkers: c.walkers.map((w) => ({ ...w, rest: 0, targetX: w.x + 10, targetZ: w.z, running: true })) }, 5, HALF);
    moved.walkers.forEach((w, i) => expect(Math.hypot(w.x - c.walkers[i].x, w.z - c.walkers[i].z)).toBeLessThanOrEqual(RUN_SPEED / 15 + 1e-9));
  });
});

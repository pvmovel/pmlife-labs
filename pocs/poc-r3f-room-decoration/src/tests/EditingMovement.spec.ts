// As edições da decoração a partir do avatar (pôr à frente, girar, tirar, pendurar) e o passo do avatar dentro da sala,
// com as paredes e os móveis como obstáculos.
import { describe, expect, it } from 'vitest';
import { facingAvatar, hangOnNearestWall, nearestWall, placeInFront, removeNearest, rotateNearest } from '../Domain/Editing';
import { step, type MoveInput } from '../Domain/Movement';
import { footprintAt, type FloorProp, type RoomProp } from '../Domain/Room';

const NORTH = { x: 0, z: 2, heading: Math.PI };
const PROPS: RoomProp[] = [
  { model: 'k:cacto', at: [3, 3] },
  { model: 'k:sofa', at: [-3, -3], rotation: 270 },
  { model: 'k:quadro', wall: 'west', offset: 0 },
];

describe('as edições', () => {
  it('põe o móvel 1,6 m à frente do avatar, virado para ele', () => {
    const p = placeInFront([], 'k:cacto', NORTH)[0] as FloorProp;
    expect(p.at).toEqual([0, 0.4]);
    expect(p.rotation).toBe(0);
    expect(facingAvatar(0)).toBe(180);
    expect(facingAvatar(Math.PI / 2)).toBe(270);
  });
  it('gira 90° o móvel do chão mais perto (o quadro não gira), voltando a 0 depois de 270', () => {
    const r = rotateNearest(6, PROPS, -4, -4);
    expect(r.rotated).toMatchObject({ model: 'k:sofa', rotation: 0 });
    expect(rotateNearest(6, PROPS, -5.5, 0).rotated?.model).toBe('k:sofa');
    expect(rotateNearest(6, [], 0, 0).rotated).toBeNull();
  });
  it('tira o objeto mais perto, móvel ou quadro', () => {
    expect(removeNearest(6, PROPS, -5.5, 0.2).removed?.model).toBe('k:quadro');
    expect(removeNearest(6, PROPS, 2, 2).props).toHaveLength(2);
    expect(removeNearest(6, [], 0, 0).removed).toBeNull();
  });
  it('pendura na parede mais perto, no ponto do avatar ao longo dela', () => {
    expect(nearestWall(6, 4.5, 1)).toEqual({ wall: 'east', offset: 1 });
    expect(nearestWall(6, -1, -5)).toEqual({ wall: 'north', offset: -1 });
    expect(hangOnNearestWall(6, [], 'k:quadro', { x: -5, z: 2.345, heading: 0 })).toEqual([{ model: 'k:quadro', wall: 'west', offset: 2.35 }]);
  });
});

const W: MoveInput = { forward: true, backward: false, left: false, right: false };

describe('o passo do avatar na sala', () => {
  it('para na parede: a caixa do avatar não passa da face interna', () => {
    let s = { x: 0, z: 0, heading: 0 };
    for (let i = 0; i < 200; i++) s = step(s, W, 1 / 30, 6, []);
    expect(s.z).toBeCloseTo(6 - 0.1 - 0.5);
  });
  it('para no móvel e desliza por ele quando anda na diagonal', () => {
    const sofa = footprintAt(0, 3, 2.4, 1.28);
    let s = { x: 0, z: 0, heading: 0 };
    for (let i = 0; i < 100; i++) s = step(s, W, 1 / 30, 6, [sofa]);
    expect(s.z).toBeCloseTo(sofa.minZ - 0.5);
    let d = { x: 0.5, z: 1.8, heading: Math.PI / 4 };
    for (let i = 0; i < 10; i++) d = step(d, W, 1 / 30, 6, [sofa]);
    expect(d.x).toBeGreaterThan(1);
    expect(d.z).toBeCloseTo(sofa.minZ - 0.5);
  });
  it('a aba que volta do segundo plano não teleporta o avatar', () => {
    const s = step({ x: 0, z: 0, heading: 0 }, W, 5, 6, []);
    expect(s.z).toBeCloseTo(4 / 30);
  });
});

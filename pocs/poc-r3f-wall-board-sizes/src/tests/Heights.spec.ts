// Complemento da US82 (pedido do Pablo, 2026-12-06): a placa de imagem nunca deforma a imagem, a altura da placa e a
// das paredes escolhidas no editor, e a câmera do avatar que se adapta à parede alta para mostrá-la inteira.
import { describe, expect, it } from 'vitest';
import { AVATAR_HEAD, DEFAULT_FOLLOW, frontWallDistance, ROOM_FOV, roomCameraHeight, roomFollow, roomLook } from '../Domain/FollowCamera';
import {
  itemCenterY,
  itemHeight,
  movePlacement,
  roomProblems,
  SIGN_HEIGHT_MAX,
  signFit,
  toRoom,
  WALL_HEIGHT_MAX,
  wallHeight,
  type Room,
  type RoomItem,
} from '../Domain/Room';
import roomData from '../Content/room.json';

const SAMPLE = toRoom(roomData);
const EMPTY: Room = { halfSize: 9, doorX: -6.5, stations: [], items: [] };
const sign = (extra: Partial<RoomItem> = {}): RoomItem => ({ id: 'p', kind: 'sign', textKey: 'k', image: 'portrait', size: 'small', wall: 'north', offset: 0, width: 2.4, ...extra });
const codes = (room: Room) => roomProblems(room).map((p) => `${p.code}@${p.itemId}`);

describe('a imagem da placa, sem deformar', () => {
  it('a em pé numa placa larga fica com a altura toda e a largura menor; a deitada, o contrário', () => {
    const tall = signFit(2.28, 2.38, 1.5);
    expect(tall.height).toBeCloseTo(2.38);
    expect(tall.height / tall.width).toBeCloseTo(1.5);
    const wide = signFit(2.28, 2.38, 0.25);
    expect(wide.width).toBeCloseTo(2.28);
    expect(wide.height / wide.width).toBeCloseTo(0.25);
  });
});

describe('a altura da placa', () => {
  it('sem altura, a pequena fica como antes (até 1,5 m, centrada em 1,6 m); com altura, a escolhida, a partir de 0,6 m', () => {
    expect([itemHeight(sign()), itemCenterY(sign())]).toEqual([1.5, 1.6]);
    expect([itemHeight(sign({ height: 2.5 })), itemCenterY(sign({ height: 2.5 }))]).toEqual([2.5, 0.6 + 1.25]);
  });

  it('a placa alta sobe a parede, como o médio e o grande', () => {
    expect(wallHeight({ ...EMPTY, items: [sign({ height: 6 })] })).toBe(7);
  });

  it('a faixa de 0,3 a 11 m; a altura só vale na placa de parede; a placa precisa de imagem', () => {
    expect(SIGN_HEIGHT_MAX).toBe(11);
    expect(codes({ ...EMPTY, items: [sign({ height: 0.2 })] })).toEqual(['SIGN_HEIGHT_INVALID@p']);
    expect(codes({ ...EMPTY, items: [sign({ height: 11.5 })] })).toEqual(['SIGN_HEIGHT_INVALID@p']);
    expect(codes({ ...EMPTY, items: [{ id: 'q', kind: 'board', textKey: 'k', wall: 'north', offset: 0, width: 2.4, height: 2 }] })).toEqual(['HEIGHT_NOT_ALLOWED@q']);
    expect(codes({ ...EMPTY, items: [{ id: 'p', kind: 'sign', textKey: 'k', image: 'portrait', placement: 'floor', x: 0, z: 0, facing: 'south', width: 1.6, height: 2 }] })).toEqual(['HEIGHT_NOT_ALLOWED@p']);
    expect(codes({ ...EMPTY, items: [sign({ image: undefined })] })).toEqual(['SIGN_IMAGE_MISSING@p']);
  });

  it('levar a placa para o chão tira a altura e mantém a imagem', () => {
    const floor = movePlacement(sign({ height: 2.5 }), 'floor');
    expect(floor).not.toHaveProperty('height');
    expect(floor.image).toBe('portrait');
  });
});

describe('a altura das paredes escolhida no editor', () => {
  it('sem o campo, 3 m; com ele, a escolhida; um objeto mais alto ainda sobe a parede (nada fica cortado)', () => {
    expect(wallHeight(EMPTY)).toBe(3);
    expect(wallHeight({ ...EMPTY, wallHeight: 6 })).toBe(6);
    expect(wallHeight({ ...SAMPLE, wallHeight: 6 })).toBe(10.5);
    expect(wallHeight({ ...SAMPLE, wallHeight: WALL_HEIGHT_MAX })).toBe(12);
  });

  it('de 3 a 12 m: fora da faixa é WALL_HEIGHT_INVALID, apontando a sala', () => {
    expect(codes({ ...EMPTY, wallHeight: 2.5 })).toEqual(['WALL_HEIGHT_INVALID@room']);
    expect(codes({ ...EMPTY, wallHeight: 12.5 })).toEqual(['WALL_HEIGHT_INVALID@room']);
    expect(codes({ ...EMPTY, wallHeight: 3 })).toEqual([]);
  });
});

describe('a câmera do avatar na sala', () => {
  const span = ROOM_FOV - 8;
  const angles = (h: number, d: number, wall: number) => ((Math.atan(h / d) + Math.atan((wall - h) / (d + 1.5))) * 180) / Math.PI;

  it('com a parede de 3 m, a de sempre', () => {
    expect(roomFollow(3, 9)).toBe(DEFAULT_FOLLOW);
    expect(roomLook(3, 4.5, 7, 15)).toBe(DEFAULT_FOLLOW.lookHeight);
  });

  it.each([3.7, 6, 10.5, 12])('Gherkin "A câmera mostra a parede inteira": na parede de %s m, os pés do avatar e o topo da parede cabem na tela', (wall) => {
    const cfg = roomFollow(wall, 9);
    expect(angles(cfg.height, cfg.distance, wall)).toBeLessThanOrEqual(span + 1e-9);
    expect(cfg.height).toBeLessThanOrEqual(Math.max(DEFAULT_FOLLOW.height, 0.6 * wall));
    // Até onde a sala deixa a câmera ir (dentro das paredes).
    expect(cfg.distance).toBeLessThanOrEqual(2 * 9 - 1.9);
  });

  it('presa perto da parede de trás, a câmera prefere o topo da parede: ele fica no alto da tela', () => {
    const h = 4.5;
    const look = roomLook(10.5, h, 1, 17);
    const centerUp = Math.atan((look - h) / 1);
    const top = Math.atan((10.5 - h) / 17);
    expect(((top - centerUp) * 180) / Math.PI).toBeCloseTo(ROOM_FOV / 2 - 4);
  });

  it('a distância até a parede da frente, na direção do avatar', () => {
    expect(frontWallDistance({ x: 0, z: 0, heading: Math.PI }, 9)).toBeCloseTo(9);
    expect(frontWallDistance({ x: 0, z: 5, heading: 0 }, 9)).toBeCloseTo(4);
    expect(frontWallDistance({ x: 3, z: 0, heading: Math.PI / 2 }, 9)).toBeCloseTo(6);
  });
});

describe('a câmera presa perto da parede de trás (o avatar entrando pela porta)', () => {
  const span = ROOM_FOV - 8;
  const deg = (r: number) => (r * 180) / Math.PI;

  it('desce por cima do ombro: a cabeça do avatar e o topo da parede de 10,5 m cabem juntos na tela', () => {
    const h = roomCameraHeight(10.5, 4.5, 1, 17.4);
    expect(h).toBeLessThan(4.5);
    expect(h).toBeGreaterThanOrEqual(AVATAR_HEAD + 0.4 - 1e-9);
    expect(deg(Math.atan((h - AVATAR_HEAD) / 1)) + deg(Math.atan((10.5 - h) / 17.4))).toBeLessThanOrEqual(span);
  });

  it('com lugar para tudo, ou com a parede de 3 m, a altura não muda', () => {
    const cfg = roomFollow(10.5, 9);
    expect(roomCameraHeight(10.5, cfg.height, cfg.distance, cfg.distance + 1.5)).toBe(cfg.height);
    expect(roomCameraHeight(3, 4.5, 1, 17)).toBe(4.5);
  });
});

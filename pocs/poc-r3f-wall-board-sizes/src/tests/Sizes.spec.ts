// O domínio da US82: o tamanho de cada quadro da parede. A parede tem 15 partes; o pequeno ocupa 3, o médio 5 e o grande
// 15, e a soma não passa de 15. A largura de cada tamanho, a altura (o médio e o grande em 16:9), a parede que cresce até
// caber o mais alto, a porta, o chão sem tamanho e o documento de antes. Os cenários do Gherkin estão marcados.
import { describe, expect, it } from 'vitest';
import roomData from '../Content/room.json';
import legacyData from './fixtures/us75-room.json';
import {
  applyRoom,
  itemHeight,
  movePlacement,
  NEW_ROOM,
  partLength,
  resize,
  roomProblems,
  SIZE_PARTS,
  sizeOf,
  sizeWidth,
  toRoom,
  WALL_HEIGHT_MIN,
  WALL_PARTS,
  wallHeight,
  wallParts,
  type ItemSize,
  type Room,
  type RoomItem,
  type Wall,
} from '../Domain/Room';

const SAMPLE = toRoom(roomData);
const empty: Room = { ...NEW_ROOM, stations: [], items: [] };
const codes = (room: Room) => roomProblems(room).map((p) => `${p.code}@${p.itemId}`);
const sized = (id: string, wall: Wall, offset: number, size: ItemSize, kind: RoomItem['kind'] = 'board'): RoomItem => ({
  id,
  kind,
  textKey: 'items.novo',
  size,
  width: sizeWidth(NEW_ROOM.halfSize, size),
  wall,
  offset,
  ...(kind === 'totem' ? { videoId: 'aziM2ePu1O8' } : {}),
});
const withItems = (room: Room, ...items: RoomItem[]): Room => ({ ...room, items: [...room.items, ...items] });

describe('US82: o tamanho dos quadros da parede', () => {
  it('a conta: 15 partes; o pequeno ocupa 3 (cabem 5), o médio 5 (cabem 3), o grande 15 (a parede inteira)', () => {
    expect(WALL_PARTS).toBe(15);
    expect(SIZE_PARTS).toEqual({ small: 3, medium: 5, large: 15 });
    expect(WALL_PARTS / SIZE_PARTS.small).toBe(5);
    expect(WALL_PARTS / SIZE_PARTS.medium).toBe(3);
  });

  it('a largura: N partes ocupadas, N − 1 de largura; na parede de 18 m, o pequeno é o quadro de antes (2,4 m)', () => {
    expect(partLength(9)).toBeCloseTo(1.2);
    expect([sizeWidth(9, 'small'), sizeWidth(9, 'medium'), sizeWidth(9, 'large')]).toEqual([2.4, 4.8, 16.8]);
    // Numa sala menor (12 m), tudo na mesma proporção.
    expect([sizeWidth(6, 'small'), sizeWidth(6, 'medium'), sizeWidth(6, 'large')]).toEqual([1.6, 3.2, 11.2]);
  });

  it('a sala de exemplo é válida: a norte com 1 grande, a leste com 3 médios, a oeste com 1 médio e 3 pequenos', () => {
    expect(codes(SAMPLE)).toEqual([]);
    // A oeste: o médio, 2 quadros e a placa em pé; a sul: o totem de antes, o quadro e a faixa (complemento).
    expect(wallParts(SAMPLE)).toEqual({ north: 15, east: 15, west: 14, south: 9 });
  });

  it('Gherkin "Três médios numa parede": cabem; o quarto é recusado com as partes livres', () => {
    let room = empty;
    for (const o of [-6, 0, 6]) room = withItems(room, sized(`m${o}`, 'east', o, 'medium'));
    expect(codes(room)).toEqual([]);
    const fourth = withItems(room, sized('m4', 'east', 0, 'medium'));
    expect(roomProblems(fourth)).toContainEqual({ code: 'WALL_PARTS_FULL', itemId: 'm4', wall: 'east', free: 0 });
  });

  it('Gherkin "Tamanhos misturados": um médio e três pequenos usam 14 partes; mais um pequeno passa de 15', () => {
    const room = withItems(empty, sized('m', 'west', -6, 'medium'), sized('p1', 'west', -2, 'small'), sized('p2', 'west', 1.2, 'small'), sized('p3', 'west', 4.4, 'small'));
    expect(codes(room)).toEqual([]);
    expect(wallParts(room).west).toBe(14);
    expect(roomProblems(withItems(room, sized('p4', 'west', 7.6, 'small')))).toContainEqual({ code: 'WALL_PARTS_FULL', itemId: 'p4', wall: 'west', free: 1 });
  });

  it('Gherkin "Quadro grande": ocupa a parede inteira, e nada mais cabe nela', () => {
    const room = withItems(empty, sized('g', 'north', 0, 'large', 'totem'));
    expect(codes(room)).toEqual([]);
    expect(codes(withItems(room, sized('p', 'north', 8, 'small')))).toContain('WALL_PARTS_FULL@p');
  });

  it('Gherkin "O grande na parede da porta": recusado, porque cobre o vão', () => {
    expect(codes(withItems(empty, sized('g', 'south', 0, 'large')))).toContain('WALL_ITEM_ON_DOOR@g');
  });

  it('a parede da porta continua recebendo 5 pequenos (a garantia da US75)', () => {
    const room = withItems(empty, ...[-3.8, -1.2, 1.4, 4, 6.6].map((o, k) => sized(`s${k}`, 'south', o, 'small')));
    expect(codes(room)).toEqual([]);
  });

  it('a largura dentro do tamanho: um médio de 6 m é recusado; o documento sem tamanho mantém a largura que tinha', () => {
    expect(codes(withItems(empty, { ...sized('m', 'north', 0, 'medium'), width: 6 }))).toContain('WIDTH_OVER_SIZE@m');
    // Sem `size`, nenhuma largura é cortada: numa sala pequena, o quadro de 2 m de antes continua valendo.
    const old = toRoom({ halfSize: 3, doorX: 0, stations: [], items: [{ id: 'q', kind: 'board', wall: 'east', offset: 0, width: 2, textKey: 'items.aviso' }] });
    expect(codes(old)).toEqual([]);
    expect(sizeOf(old.items[0])).toBe('small');
  });

  it('Gherkin "Documento de antes continua igual": a sala da US75, sem tamanho, é válida e tem as paredes de sempre', () => {
    const legacy = toRoom(legacyData);
    expect(codes(legacy)).toEqual([]);
    expect(legacy.items.every((i) => i.size === undefined)).toBe(true);
    expect(wallHeight(legacy)).toBe(WALL_HEIGHT_MIN);
  });

  it('a altura: o pequeno é a de antes; o médio e o grande em 16:9 da largura', () => {
    expect(itemHeight(sized('p', 'north', 0, 'small'))).toBe(1.2);
    expect(itemHeight(sized('p', 'north', 0, 'small', 'totem'))).toBe(1.5);
    expect(itemHeight(sized('m', 'north', 0, 'medium'))).toBe(2.7);
    expect(itemHeight(sized('g', 'north', 0, 'large', 'totem'))).toBe(9.45);
  });

  it('Gherkin "A parede cresce": com o grande, as paredes sobem até caber a tela com uma folga; sem ele, voltam a 3 m', () => {
    expect(wallHeight(SAMPLE)).toBe(10.5); // 0,6 m de base + 9,45 m de tela + 0,4 m de folga
    const medium = withItems(empty, sized('m', 'north', 0, 'medium'));
    expect(wallHeight(medium)).toBe(3.7); // 0,6 + 2,7 + 0,4
    expect(wallHeight(empty)).toBe(WALL_HEIGHT_MIN);
    // O grande no chão não conta: o chão não tem tamanho.
    const onFloor = { ...SAMPLE, items: SAMPLE.items.filter((i) => i.id !== 'aula-magna') };
    expect(wallHeight(onFloor)).toBe(3.7);
  });

  it('mudar o tamanho no editor: a largura passa a ser a do tamanho, e o objeto vai para um lugar livre da parede', () => {
    const room = withItems(empty, sized('a', 'north', -6, 'small'), sized('b', 'north', 0, 'small'));
    const bigger = resize(room, room.items[1], 'medium');
    expect(bigger).toMatchObject({ size: 'medium', width: 4.8 });
    expect(applyRoom({ ...room, items: [room.items[0], bigger] }).ok).toBe(true);
    // O grande ao lado de outro objeto: a soma das partes passa de 15, e a publicação é recusada.
    const large = resize(room, room.items[1], 'large');
    const r = applyRoom({ ...room, items: [room.items[0], large] });
    expect(r.ok ? [] : r.problems.map((p) => p.code)).toContain('WALL_PARTS_FULL');
  });

  it('o chão não tem tamanho: levar para o chão tira o campo, e o documento com tamanho no chão é recusado', () => {
    const floor = movePlacement(sized('g', 'north', 0, 'large', 'totem'), 'floor');
    expect(floor).not.toHaveProperty('size');
    expect(codes(withItems(empty, { ...floor, size: 'large', x: 0, z: 0 }))).toContain('SIZE_ON_FLOOR@g');
    expect(() => toRoom({ ...roomData, items: [{ id: 'x', kind: 'board', textKey: 'k', width: 1, placement: 'floor', x: 0, z: 0, facing: 'south', size: 'large' }] })).toThrow('o tamanho só vale na parede');
    expect(() => toRoom({ ...roomData, items: [{ id: 'x', kind: 'board', textKey: 'k', width: 1, wall: 'north', offset: 0, size: 'enorme' }] })).toThrow('size precisa ser');
  });
});

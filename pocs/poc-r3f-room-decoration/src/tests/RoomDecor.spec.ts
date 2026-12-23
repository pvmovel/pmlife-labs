// As regras da decoração das salas (US110): cada problema com o código e o caminho, o caminho livre até as estações, a
// decoração automática (sempre dentro das regras, em 300 salas aleatórias) e o determinismo.
import { describe, expect, it } from 'vitest';
import { parseFurnitureCatalog } from '../Domain/Furniture';
import { autoRoomProps, instancesByModel, propFootprint, propObstacles, reachedTargets, resolvedProps, roomDecorProblems, baseObstacles, MAX_ROOM_PROPS } from '../Domain/RoomDecor';
import { WALLS, overlaps, stationFootprint, type FloorProp, type Room, type RoomProp, type Station, type Wall } from '../Domain/Room';
import generated from '../Content/furniture.generated.json';
import rooms from '../Content/rooms.json';

const CATALOG = parseFurnitureCatalog(generated);
const ROOMS = rooms.rooms as unknown as Room[];
const SIMPLE: Room = { id: 'simples', halfSize: 6, doorX: 0, stations: [{ id: 's1', position: [0, -2], size: [2.4, 1, 1.2], color: '#fff' }], wallItems: [{ id: 'q', kind: 'board', wall: 'north', offset: 0, width: 4.8 }], floorItems: [] };
const withProps = (room: Room, props: RoomProp[]): Room => ({ ...room, props });
const problemsOf = (props: RoomProp[], room: Room = SIMPLE) => roomDecorProblems(withProps(room, props), CATALOG);
const K = (id: string) => `kaykit-furniture:${id}`;

describe('as regras da decoração feita à mão', () => {
  it('a sala sem props não tem o que conferir; com uma decoração boa, nenhum problema', () => {
    expect(roomDecorProblems(SIMPLE, CATALOG)).toEqual([]);
    expect(problemsOf([{ model: K('sofa'), at: [-3.5, 4.6] }, { model: K('quadro'), wall: 'west', offset: 0 }])).toEqual([]);
  });
  it('o modelo desconhecido e o do tipo errado (o móvel na parede, o quadro no chão)', () => {
    expect(problemsOf([{ model: K('nada'), at: [0, 0] }])).toEqual([{ code: 'MODEL_UNKNOWN', path: '/props/0/model' }]);
    expect(problemsOf([{ model: K('sofa'), wall: 'west', offset: 0 }])).toEqual([{ code: 'MODEL_WRONG_KIND', path: '/props/0/model' }]);
    expect(problemsOf([{ model: K('quadro'), at: [3, 3] }])).toEqual([{ code: 'MODEL_WRONG_KIND', path: '/props/0/model' }]);
  });
  it('a escala e o giro fora da faixa', () => {
    expect(problemsOf([{ model: K('cacto'), at: [4, 4], scale: 2 }])).toEqual([{ code: 'PROP_SCALE_RANGE', path: '/props/0/scale' }]);
    expect(problemsOf([{ model: K('cacto'), at: [4, 4], rotation: 360 }])).toEqual([{ code: 'PROP_ROTATION_RANGE', path: '/props/0/rotation' }]);
    expect(problemsOf([{ model: K('cacto'), at: [4, 4], rotation: 12.5 }])).toEqual([{ code: 'PROP_ROTATION_RANGE', path: '/props/0/rotation' }]);
  });
  it('fora da sala, em cima da estação, em cima do objeto de aula no chão e em cima de outro móvel', () => {
    expect(problemsOf([{ model: K('sofa'), at: [5.5, 0] }])).toEqual([{ code: 'PROP_OUT_OF_ROOM', path: '/props/0/at' }]);
    expect(problemsOf([{ model: K('cacto'), at: [0.5, -2] }])).toEqual([{ code: 'PROP_ON_STATION', path: '/props/0/at' }]);
    const totem: Room = { ...SIMPLE, floorItems: [{ id: 't', kind: 'totem', x: 3, z: 2, facing: 'south', width: 2.4 }] };
    expect(problemsOf([{ model: K('cacto'), at: [3, 2] }], totem)).toEqual([{ code: 'PROP_ON_FLOOR_ITEM', path: '/props/0/at' }]);
    expect(problemsOf([{ model: K('cacto'), at: [4, 4] }, { model: K('cacto-b'), at: [4.3, 4.2] }])).toEqual([{ code: 'PROP_OVERLAPS', path: '/props/1/at' }]);
  });
  it('o tapete passa por baixo da mesa: só a borda da sala vale para ele', () => {
    expect(problemsOf([{ model: K('tapete'), at: [0, -2] }])).toEqual([]);
    expect(problemsOf([{ model: K('tapete'), at: [5, 0] }])).toEqual([{ code: 'PROP_OUT_OF_ROOM', path: '/props/0/at' }]);
  });
  it('a porta e o elevador ficam livres', () => {
    expect(problemsOf([{ model: K('cacto'), at: [0, 4.5] }])).toEqual([{ code: 'PROP_BLOCKS_DOOR', path: '/props/0/at' }]);
    const lift: Room = { ...SIMPLE, elevator: { wall: 'east', offset: 2 } };
    expect(problemsOf([{ model: K('cacto'), at: [4.9, 2] }], lift)).toEqual([{ code: 'PROP_BLOCKS_ELEVATOR', path: '/props/0/at' }]);
  });
  it('o armário não cobre o quadro de aula na parede', () => {
    expect(problemsOf([{ model: K('armario'), at: [0, -5.4] }])).toEqual([{ code: 'PROP_COVERS_WALL_ITEM', path: '/props/0/at' }]);
    expect(problemsOf([{ model: K('armario'), at: [-4, -5.4] }])).toEqual([]);
  });
  it('o caminho livre: o móvel que fecha o acesso à estação é recusado, e só ele', () => {
    // Uma estação no fundo da sala, e uma fileira de móveis de parede a parede: o terceiro fecha o último vão.
    const corner: Room = { id: 'fundo', halfSize: 4, doorX: 0, stations: [{ id: 'c', position: [-2.7, -3.2], size: [2.4, 1, 1.2], color: '#fff' }], wallItems: [], floorItems: [] };
    const wall: FloorProp[] = [
      { model: K('sofa'), at: [-2.68, 0] },
      { model: K('sofa'), at: [-0.28, 0] },
      { model: K('mesa-longa'), at: [2.12, 0] },
    ];
    expect(problemsOf(wall.slice(0, 2), corner)).toEqual([]);
    expect(problemsOf(wall, corner)).toEqual([{ code: 'PROP_BLOCKS_ACCESS', path: '/props/2/at' }]);
  });
  it('o quadro na parede: fora da parede, alto ou baixo demais, e em cima da porta, do elevador, do quadro de aula ou de outro quadro', () => {
    expect(problemsOf([{ model: K('quadro-largo'), wall: 'west', offset: 5.4 }])).toEqual([{ code: 'WALL_DECOR_RANGE', path: '/props/0/offset' }]);
    expect(problemsOf([{ model: K('quadro'), wall: 'west', offset: 0, height: 2.8 }])).toEqual([{ code: 'WALL_DECOR_RANGE', path: '/props/0/height' }]);
    expect(problemsOf([{ model: K('quadro'), wall: 'west', offset: 0, height: 0.5 }])).toEqual([{ code: 'WALL_DECOR_RANGE', path: '/props/0/height' }]);
    expect(problemsOf([{ model: K('quadro'), wall: 'south', offset: 0 }])).toEqual([{ code: 'WALL_DECOR_OVERLAPS', path: '/props/0/offset' }]);
    expect(problemsOf([{ model: K('quadro'), wall: 'north', offset: 1 }])).toEqual([{ code: 'WALL_DECOR_OVERLAPS', path: '/props/0/offset' }]);
    expect(problemsOf([{ model: K('quadro'), wall: 'west', offset: 0 }, { model: K('quadro'), wall: 'west', offset: 0.5 }])).toEqual([{ code: 'WALL_DECOR_OVERLAPS', path: '/props/1/offset' }]);
    // Acima do quadro de aula (que vai até 2,4 m), numa sala de pé-direito alto, o quadro cabe.
    expect(problemsOf([{ model: K('quadro'), wall: 'north', offset: 1, height: 3.2 }], { ...SIMPLE, wallHeight: 4 })).toEqual([]);
  });
  it('o quadro não fica atrás de um armário alto, e o armário não cobre um quadro já pendurado', () => {
    expect(problemsOf([{ model: K('armario'), at: [-5.4, 0], rotation: 90 }, { model: K('quadro'), wall: 'west', offset: 0, height: 1.2 }])).toEqual([{ code: 'WALL_DECOR_OVERLAPS', path: '/props/1/offset' }]);
    expect(problemsOf([{ model: K('quadro'), wall: 'west', offset: 0, height: 1.2 }, { model: K('armario'), at: [-5.4, 0], rotation: 90 }])).toEqual([{ code: 'PROP_COVERS_WALL_ITEM', path: '/props/1/at' }]);
  });
  it('no máximo 60 objetos', () => {
    const many = Array.from({ length: MAX_ROOM_PROPS + 1 }, (_, i) => ({ model: K('tapete'), at: [0, -4 + (i % 8)] as [number, number] }));
    expect(problemsOf(many)[0]).toEqual({ code: 'PROPS_TOO_MANY', path: '/props' });
  });
  it('a caixa do móvel gira com ele (o sofá de lado ocupa a profundidade em x)', () => {
    const sofa = CATALOG.models.find((m) => m.id === K('sofa'))!;
    const f = propFootprint(sofa, { model: sofa.id, at: [0, 0], rotation: 90 });
    expect(f.maxX - f.minX).toBeCloseTo(sofa.size[2]);
    expect(f.maxZ - f.minZ).toBeCloseTo(sofa.size[0]);
  });
});

/** Um gerador de números estável (a mesma semente dá as mesmas salas). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Uma sala aleatória, válida como sala do PMLife: as estações sem se sobrepor, os quadros de aula nas paredes. */
function randomRoom(k: number): Room {
  const r = rng(k + 1);
  const h = 5 + Math.floor(r() * 6);
  const hasDoor = r() > 0.15;
  const stations: Station[] = [];
  for (let tries = 0; tries < 30 && stations.length < Math.floor(r() * 7); tries++) {
    const s: Station = { id: `s${stations.length}`, position: [Math.round((r() * 2 - 1) * (h - 2.5) * 10) / 10, Math.round((r() * 2 - 1) * (h - 3.5) * 10) / 10 - 0.5], size: [2.4, 1, 1.2], color: '#fff' };
    if (!stations.some((o) => overlaps(stationFootprint(o), stationFootprint(s), 1.2))) stations.push(s);
  }
  const wallItems = WALLS.filter(() => r() > 0.5).map((wall: Wall, i) => ({ id: `w${i}`, kind: 'board', wall, offset: Math.round((r() * 2 - 1) * (h - 3)), width: 2.4 }));
  const freeWall = WALLS.find((w) => w !== 'south' && !wallItems.some((i) => i.wall === w));
  const elevator = !hasDoor || r() > 0.7 ? { wall: (freeWall ?? 'north') as Wall, offset: 0 } : undefined;
  return { id: `sala-${k}`, halfSize: h, ...(hasDoor ? { doorX: Math.round((r() * 2 - 1) * (h - 2)) } : {}), ...(elevator && !wallItems.some((i) => i.wall === elevator.wall && Math.abs(i.offset) < 2.5) ? { elevator } : {}), stations, wallItems, floorItems: [] };
}

describe('a decoração automática', () => {
  it('as três salas de exemplo ganham uma decoração farta, sem nenhum problema', () => {
    for (const room of ROOMS) {
      const props = autoRoomProps(room, CATALOG);
      expect(props.length, room.id).toBeGreaterThanOrEqual(8);
      expect(props.some((p) => 'wall' in p), room.id).toBe(true);
      expect(roomDecorProblems(withProps(room, props), CATALOG), room.id).toEqual([]);
    }
  });
  it('em 300 salas aleatórias: nenhum problema, e tudo o que se alcançava sem a decoração continua alcançável', () => {
    for (let k = 0; k < 300; k++) {
      const room = randomRoom(k);
      const props = autoRoomProps(room, CATALOG);
      expect(roomDecorProblems(withProps(room, props), CATALOG), room.id).toEqual([]);
      const before = reachedTargets(room, baseObstacles(room));
      const after = reachedTargets(room, [...baseObstacles(room), ...propObstacles(room, CATALOG, props)]);
      expect([...before].filter((id) => !after.has(id)), room.id).toEqual([]);
    }
  }, 30000);
  it('é determinística: a mesma sala dá sempre a mesma decoração; outra sala, outra', () => {
    expect(autoRoomProps(ROOMS[0], CATALOG)).toEqual(autoRoomProps({ ...ROOMS[0] }, CATALOG));
    expect(autoRoomProps(ROOMS[0], CATALOG)).not.toEqual(autoRoomProps({ ...ROOMS[0], id: 'outra' }, CATALOG));
  });
  it('vale sem migration: sem props é a automática; decor none, nenhuma; props à mão, a do autor', () => {
    expect(resolvedProps(ROOMS[0], CATALOG)).toEqual(autoRoomProps(ROOMS[0], CATALOG));
    expect(resolvedProps({ ...ROOMS[0], decor: 'none' }, CATALOG)).toEqual([]);
    const mine: RoomProp[] = [{ model: K('cacto'), at: [7, 7] }];
    expect(resolvedProps(withProps(ROOMS[0], mine), CATALOG)).toBe(mine);
  });
  it('as cópias por modelo (uma malha instanciada por modelo) só levam o que passa nas regras', () => {
    const groups = instancesByModel(SIMPLE, CATALOG, [{ model: K('cacto'), at: [4, 4] }, { model: K('cacto'), at: [-4, 4] }, { model: K('cacto'), at: [0, -2] }, { model: K('quadro'), wall: 'west', offset: 0 }]);
    expect(groups.get(K('cacto'))).toHaveLength(2);
    expect(groups.get(K('quadro'))![0]).toMatchObject({ x: -5.9, y: 1.7, z: 0 });
  });
});

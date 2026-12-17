// O domínio do prédio com andares (US76): as regras de publicação, o andar aberto ou bloqueado pela missão, a escolha
// no menu e a chegada na frente do elevador. TypeScript puro, sem 3D.
import { describe, expect, it } from 'vitest';
import catalog from '../Content/buildings.json';
import { buildingEntry, buildingProblems, chooseFloor, floorStatuses, MAX_FLOORS, toCatalog, withFloors, type Building, type Floor } from '../Domain/Building';
import { arrivalPoint, ELEVATOR_ID, roomAsCampus, roomProblems, type Room } from '../Domain/Room';

const { buildings, missions } = toCatalog(catalog);
const dados = buildings.find((b) => b.id === 'centro-de-dados') as Building;
const biblioteca = buildings.find((b) => b.id === 'biblioteca') as Building;
const MISSIONS = new Set(missions.map((m) => m.id));
const NONE = new Set<string>();
const DONE = new Set(['montar-consultas']);
const codes = (b: Building) => buildingProblems(b, MISSIONS).map((p) => `${p.code}@${p.floorId ?? b.id}${p.itemId ? `/${p.itemId}` : ''}`);
const setFloor = (b: Building, i: number, f: Partial<Floor>): Building => ({ ...b, floors: b.floors.map((x, k) => (k === i ? { ...x, ...f } : x)) });

describe('US76: o prédio de exemplo', () => {
  it('o Centro de Dados tem o térreo e mais 2 andares, todos com o elevador, e a Biblioteca é o prédio de antes', () => {
    expect(dados.floors.map((f) => f.id)).toEqual(['terreo', 'andar-1', 'andar-2']);
    expect(dados.floors.every((f) => f.elevator)).toBe(true);
    expect(biblioteca.floors).toHaveLength(1);
    expect(biblioteca.floors[0].elevator).toBeUndefined();
    expect(codes(dados)).toEqual([]);
    expect(codes(biblioteca)).toEqual([]);
  });
});

describe('US76: as regras de publicação', () => {
  it('Gherkin "Mais de 10 andares": o prédio com 11 andares é recusado, apontando o prédio; com 10, passa', () => {
    expect(codes(withFloors(dados, MAX_FLOORS + 1))).toEqual(['FLOORS_TOO_MANY@centro-de-dados']);
    expect(codes(withFloors(dados, MAX_FLOORS))).toEqual([]);
  });

  it('com mais de um andar, todo andar tem o elevador; com um só, o elevador sobra', () => {
    const semElevador: Floor = { id: dados.floors[1].id, titleKey: dados.floors[1].titleKey, room: dados.floors[1].room };
    expect(codes({ ...dados, floors: [dados.floors[0], semElevador, dados.floors[2]] })).toEqual(['ELEVATOR_MISSING@andar-1']);
    expect(codes({ ...biblioteca, floors: [{ ...biblioteca.floors[0], elevator: { wall: 'north', offset: 4 } }] })).toEqual(['ELEVATOR_ALONE@terreo']);
  });

  it('só o térreo tem porta para a rua, e ele nunca é bloqueado', () => {
    expect(codes(setFloor(dados, 0, { room: { ...dados.floors[0].room, doorX: null } }))).toEqual(['GROUND_HAS_NO_DOOR@terreo']);
    expect(codes(setFloor(dados, 1, { room: { ...dados.floors[1].room, doorX: 0 } }))).toEqual(['UPPER_FLOOR_HAS_DOOR@andar-1']);
    expect(codes(setFloor(dados, 0, { requires: 'montar-consultas' }))).toEqual(['GROUND_LOCKED@terreo']);
  });

  it('a missão exigida precisa existir no curso, e os ids dos andares não se repetem', () => {
    expect(buildingProblems(setFloor(dados, 2, { requires: 'missao-fantasma' }), MISSIONS)).toEqual([{ code: 'REQUIRES_UNKNOWN', buildingId: 'centro-de-dados', floorId: 'andar-2', missionId: 'missao-fantasma' }]);
    expect(codes(setFloor(dados, 2, { id: 'andar-1' }))).toEqual(['FLOOR_ID_DUPLICATE@andar-1']);
  });

  it('o elevador ocupa 1 dos 5 lugares da parede: com 4 quadros, a parede enche; com 5, o último não cabe', () => {
    const room: Room = { halfSize: 7, doorX: null, stations: [], boards: [-5.4, -2.7, 0, 2.7].map((o, i) => ({ id: `q${i}`, textKey: 'x', width: 2.4, wall: 'west' as const, offset: o })) };
    expect(roomProblems(room, { wall: 'west', offset: 5.6 })).toEqual([]);
    const cheia = { ...room, boards: [...room.boards, { id: 'q4', textKey: 'x', width: 0.6, wall: 'west' as const, offset: 4.2 }] };
    expect(roomProblems(cheia, { wall: 'west', offset: 5.6 }).map((p) => `${p.code}@${p.itemId}`)).toEqual(['WALL_ITEMS_TOO_MANY@q4']);
  });

  it('o elevador não fica sobre a porta do térreo nem sobre um quadro', () => {
    const ground = dados.floors[0];
    expect(roomProblems(ground.room, { wall: 'south', offset: -4 }).map((p) => `${p.code}@${p.itemId}`)).toEqual(['WALL_ITEM_ON_DOOR@elevator']);
    expect(roomProblems(ground.room, { wall: 'north', offset: -2 }).map((p) => `${p.code}@${p.itemId}`)).toEqual(['WALL_ITEMS_OVERLAP@mapa-andares']);
  });
});

describe('US76: o menu do elevador', () => {
  it('o andar atual aparece em andamento (destacado ao abrir), e o 2º andar fica bloqueado até a missão', () => {
    expect(floorStatuses(dados, 0, NONE)).toEqual(['in-progress', 'open', 'locked']);
    expect(floorStatuses(dados, 1, DONE)).toEqual(['open', 'in-progress', 'open']);
  });

  it('Gherkin "Subir pelo elevador": o 2º andar leva o aluno para a frente do elevador do 2º andar, olhando para a sala', () => {
    const choice = chooseFloor(dados, 0, 2, DONE);
    expect(choice).toEqual({ kind: 'go', floor: 2, at: arrivalPoint(7, { wall: 'north', offset: 3.5 }) });
    if (choice.kind !== 'go') return;
    expect(choice.at.x).toBeCloseTo(3.5);
    expect(choice.at.z).toBeCloseTo(-3.6);
    expect(choice.at.heading).toBe(0);
  });

  it('Gherkin "Andar bloqueado": sem a missão, o aluno fica onde está, com o motivo', () => {
    expect(chooseFloor(dados, 0, 2, NONE)).toEqual({ kind: 'locked', floor: 2, missionId: 'montar-consultas' });
  });

  it('o mesmo andar só fecha o menu', () => {
    expect(chooseFloor(dados, 1, 1, DONE)).toEqual({ kind: 'stay' });
  });

  it('Gherkin "Prédio de antes continua igual": a Biblioteca abre pela porta, sem elevador entre os obstáculos', () => {
    const entry = buildingEntry(biblioteca);
    expect(entry).toEqual({ floor: 0, at: { x: -4, z: 5.5, heading: Math.PI } });
    const campus = roomAsCampus(biblioteca.floors[0].room, undefined, entry.at);
    expect(campus.buildings.some((b) => b.id === ELEVATOR_ID)).toBe(false);
  });

  it('a chegada fica livre: o ponto na frente do elevador não cai dentro de nenhuma mesa', () => {
    for (const f of dados.floors) {
      const at = arrivalPoint(f.room.halfSize, f.elevator!);
      const campus = roomAsCampus(f.room, f.elevator, at);
      const inside = campus.buildings.some((b) => Math.abs(at.x - b.position[0]) < b.size[0] / 2 + 0.4 && Math.abs(at.z - b.position[1]) < b.size[2] / 2 + 0.4);
      expect(inside, f.id).toBe(false);
    }
  });
});

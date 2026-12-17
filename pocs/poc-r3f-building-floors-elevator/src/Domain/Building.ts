// Domain: o prédio com andares e o elevador (US76), no formato do documento do produto. TypeScript puro.
//
// Decisões do Pablo (2026-11-14 e 2026-12-17):
// - até 10 andares (o térreo e mais 9), cada um uma sala com as mesmas regras; só o andar atual é desenhado;
// - o elevador fica numa parede de cada andar e ocupa 1 dos 5 lugares dela; perto dele, o E abre o menu dos andares
//   (a lista pelo teclado da US52);
// - o autor pode exigir uma missão para abrir um andar: no menu ele aparece com o cadeado e o motivo, derivado do
//   progresso (nada é gravado em dobro, ADR-008); o térreo nunca é bloqueado, porque o aluno entra sempre por ele;
// - a fachada NÃO cresce com os andares (os modelos 3D da US68 já parecem ter vários andares);
// - o Esc (ou o V) sai do prédio de qualquer andar; a porta só existe no térreo.
// Sem `floors`, o prédio é a sala de hoje, sem elevador: os documentos publicados não mudam.
import type { ItemStatus } from './KeyboardList';
import { arrivalPoint, doorEntry, roomProblems, toRoom, WALLS, type Elevator, type Room, type RoomProblem, type Wall } from './Room';

/** O térreo e mais 9 (decisão do Pablo, 2026-11-14): cabem numa página da lista (teclas 1 a 9 e 0). */
export const MAX_FLOORS = 10;

/** Um andar: a sala, o elevador e, opcional, a missão que abre o andar. */
export interface Floor {
  readonly id: string;
  readonly titleKey: string;
  readonly room: Room;
  /** Obrigatório quando o prédio tem mais de um andar. */
  readonly elevator?: Elevator;
  /** A missão que precisa estar concluída para o andar abrir. */
  readonly requires?: string;
}

/** O prédio: o térreo é o primeiro andar da lista. */
export interface Building {
  readonly id: string;
  readonly titleKey: string;
  readonly floors: readonly Floor[];
}

export type BuildingProblemCode = 'FLOORS_EMPTY' | 'FLOORS_TOO_MANY' | 'FLOOR_ID_DUPLICATE' | 'ELEVATOR_MISSING' | 'ELEVATOR_ALONE' | 'GROUND_HAS_NO_DOOR' | 'UPPER_FLOOR_HAS_DOOR' | 'GROUND_LOCKED' | 'REQUIRES_UNKNOWN';

/** Um problema do prédio: o código, o andar (ou o prédio, sem andar) e, quando vem da sala, o problema dela. */
export interface BuildingProblem {
  readonly code: BuildingProblemCode | RoomProblem['code'];
  readonly buildingId: string;
  readonly floorId?: string;
  readonly itemId?: string;
  readonly wall?: Wall;
  readonly missionId?: string;
}

/**
 * O que impede o prédio de ser publicado. O prédio: de 1 a 10 andares, com ids únicos. Com mais de um andar, todo andar
 * tem elevador; com um só, não tem (seria um elevador para lugar nenhum). Só o térreo tem porta. O térreo não pode ser
 * bloqueado, e a missão exigida precisa existir no curso. Cada andar passa pelas regras da sala, com o elevador
 * contado na parede dele.
 *
 * @param building - O prédio.
 * @param missionIds - As missões que existem no curso.
 */
export function buildingProblems(building: Building, missionIds: ReadonlySet<string>): BuildingProblem[] {
  const out: BuildingProblem[] = [];
  const add = (p: Omit<BuildingProblem, 'buildingId'>) => out.push({ buildingId: building.id, ...p });
  const n = building.floors.length;
  if (n === 0) add({ code: 'FLOORS_EMPTY' });
  if (n > MAX_FLOORS) add({ code: 'FLOORS_TOO_MANY' });
  const seen = new Set<string>();
  building.floors.forEach((f, i) => {
    if (seen.has(f.id)) add({ code: 'FLOOR_ID_DUPLICATE', floorId: f.id });
    seen.add(f.id);
    if (n > 1 && !f.elevator) add({ code: 'ELEVATOR_MISSING', floorId: f.id });
    if (n === 1 && f.elevator) add({ code: 'ELEVATOR_ALONE', floorId: f.id });
    if (i === 0 && f.room.doorX === null) add({ code: 'GROUND_HAS_NO_DOOR', floorId: f.id });
    if (i > 0 && f.room.doorX !== null) add({ code: 'UPPER_FLOOR_HAS_DOOR', floorId: f.id });
    if (f.requires !== undefined) {
      if (i === 0) add({ code: 'GROUND_LOCKED', floorId: f.id });
      else if (!missionIds.has(f.requires)) add({ code: 'REQUIRES_UNKNOWN', floorId: f.id, missionId: f.requires });
    }
    for (const p of roomProblems(f.room, f.elevator)) add({ code: p.code, floorId: f.id, itemId: p.itemId, ...(p.wall ? { wall: p.wall } : {}) });
  });
  return out;
}

/** O andar está aberto para o aluno? Aberto sem missão exigida, ou com a missão concluída. */
export function floorOpen(floor: Floor, completed: ReadonlySet<string>): boolean {
  return floor.requires === undefined || completed.has(floor.requires);
}

/**
 * Os estados dos andares no menu do elevador (o `ItemStatus` da lista da US52): o andar atual aparece "em andamento"
 * (é o destacado ao abrir), o bloqueado com o cadeado, e os outros abertos. Derivado do progresso, nada é gravado.
 */
export function floorStatuses(building: Building, current: number, completed: ReadonlySet<string>): ItemStatus[] {
  return building.floors.map((f, i) => (i === current ? 'in-progress' : floorOpen(f, completed) ? 'open' : 'locked'));
}

/** O que acontece ao escolher um andar no menu. */
export type FloorChoice = { kind: 'go'; floor: number; at: { x: number; z: number; heading: number } } | { kind: 'stay' } | { kind: 'locked'; floor: number; missionId: string };

/**
 * Escolher um andar: o mesmo andar só fecha o menu; o bloqueado deixa o aluno onde está (o menu diz o motivo); o
 * aberto leva o aluno para a frente do elevador do andar escolhido.
 */
export function chooseFloor(building: Building, current: number, target: number, completed: ReadonlySet<string>): FloorChoice {
  const floor = building.floors[target];
  if (!floor || target === current) return { kind: 'stay' };
  if (!floorOpen(floor, completed)) return { kind: 'locked', floor: target, missionId: floor.requires ?? '' };
  if (!floor.elevator) return { kind: 'stay' };
  return { kind: 'go', floor: target, at: arrivalPoint(floor.room.halfSize, floor.elevator) };
}

/** Onde o aluno aparece ao entrar no prédio: sempre pela porta do térreo (decisão do Pablo, 2026-11-14). */
export function buildingEntry(building: Building): { floor: 0; at: { x: number; z: number; heading: number } } {
  const ground = building.floors[0];
  return { floor: 0, at: doorEntry(ground.room) ?? { x: 0, z: 0, heading: Math.PI } };
}

/** O prédio tem elevador? Só com mais de um andar. */
export const hasElevator = (building: Building): boolean => building.floors.length > 1;

/**
 * Converte o JSON de um prédio (src/Content/buildings.json: prédios de exemplo, fictícios). O formato errado falha ao
 * abrir a página; as regras ficam no `buildingProblems`.
 */
export function toBuilding(raw: unknown, at: string): Building {
  const b = raw as { id?: unknown; titleKey?: unknown; floors?: unknown };
  if (typeof b.id !== 'string' || typeof b.titleKey !== 'string' || !Array.isArray(b.floors)) throw new Error(`${at}: id, titleKey e floors`);
  const floors = (b.floors as Record<string, unknown>[]).map((f, i): Floor => {
    const where = `${at}.floors[${i}]`;
    if (typeof f.id !== 'string' || typeof f.titleKey !== 'string') throw new Error(`${where}: id e titleKey`);
    const e = f.elevator as { wall?: unknown; offset?: unknown } | undefined;
    if (e !== undefined && (!WALLS.includes(e.wall as Wall) || typeof e.offset !== 'number')) throw new Error(`${where}.elevator: wall e offset`);
    if (f.requires !== undefined && typeof f.requires !== 'string') throw new Error(`${where}.requires: o id de uma missão`);
    return {
      id: f.id,
      titleKey: f.titleKey,
      room: toRoom(f.room, `${where}.room`),
      ...(e ? { elevator: { wall: e.wall as Wall, offset: e.offset as number } } : {}),
      ...(typeof f.requires === 'string' ? { requires: f.requires } : {}),
    };
  });
  return { id: b.id, titleKey: b.titleKey, floors };
}

/**
 * Um prédio de teste com `count` andares, copiando o de cima: serve para a demo do limite (o 11º andar é recusado,
 * apontando o prédio).
 */
export function withFloors(building: Building, count: number): Building {
  const top = building.floors[building.floors.length - 1];
  const extra = (i: number): Floor => ({ id: `andar-extra-${i}`, titleKey: top.titleKey, room: top.room, ...(top.elevator ? { elevator: top.elevator } : {}) });
  const floors = Array.from({ length: count }, (_, i) => building.floors[i] ?? extra(i));
  return { ...building, floors };
}

/** Uma missão do curso (só o que o elevador precisa: o id e o título). */
export interface Mission {
  readonly id: string;
  readonly titleKey: string;
}

/** O que a demo carrega: as missões e os prédios, conferidos ao abrir a página. */
export interface Catalog {
  readonly missions: readonly Mission[];
  readonly buildings: readonly Building[];
}

/** Converte e confere o catálogo: um prédio com problema falha ao abrir a página, com o código e o lugar. */
export function toCatalog(raw: unknown): Catalog {
  const r = raw as { missions?: unknown; buildings?: unknown };
  if (!Array.isArray(r.missions) || !Array.isArray(r.buildings)) throw new Error('catálogo: missions e buildings precisam ser listas');
  const missions = (r.missions as Record<string, unknown>[]).map((m, i): Mission => {
    if (typeof m.id !== 'string' || typeof m.titleKey !== 'string') throw new Error(`missions[${i}]: id e titleKey`);
    return { id: m.id, titleKey: m.titleKey };
  });
  const buildings = (r.buildings as unknown[]).map((b, i) => toBuilding(b, `buildings[${i}]`));
  const ids = new Set(missions.map((m) => m.id));
  const problems = buildings.flatMap((b) => buildingProblems(b, ids));
  if (problems.length > 0) throw new Error(`catálogo: ${problems.map((p) => `${p.code}@${p.buildingId}${p.floorId ? `/${p.floorId}` : ''}`).join('; ')}`);
  return { missions, buildings };
}

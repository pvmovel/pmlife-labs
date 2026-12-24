// Domain: o mundo da demo, no formato do produto: as cidades (a sede e as fases dos cursos), os prédios de cada uma e,
// em alguns, a sala com os objetos de parede (o quadro e o totem). É daqui que o tour calcula onde o visitante chega:
// diante do prédio (a mesma conta da chegada pelo Portal) ou dentro da sala. TypeScript puro.
import { footprint, type Building, type Campus } from './Campus';
import { startIsFree, type AvatarState } from './Movement';

export const LOCALES = ['pt-BR', 'en-US'] as const;
export type Locale = (typeof LOCALES)[number];
/** Os textos do documento, por idioma: chave ➔ texto. */
export type Texts = Readonly<Record<Locale, Readonly<Record<string, string>>>>;

export const WALLS = ['north', 'east', 'south', 'west'] as const;
export type Wall = (typeof WALLS)[number];

/** Um objeto preso à parede da sala: o quadro ou o totem (aqui só desenhados). */
export interface RoomItem {
  readonly id: string;
  readonly kind: 'board' | 'totem';
  readonly wall: Wall;
  /** Centro ao longo da parede. */
  readonly offset: number;
  readonly width: number;
  readonly labelKey: string;
}

/** A sala de um prédio: um quadrado com a porta na parede sul (+z). */
export interface Room {
  readonly halfSize: number;
  readonly doorX: number;
  readonly items: readonly RoomItem[];
}

/** Um prédio da cidade; o que tem `room` pode ser visitado por dentro. */
export interface CityBuilding extends Building {
  readonly room?: Room;
}

export interface City {
  readonly id: string;
  readonly nameKey: string;
  readonly halfSize: number;
  readonly start: AvatarState;
  readonly buildings: readonly CityBuilding[];
}

export interface World {
  readonly cities: readonly City[];
  readonly texts: Texts;
}

/** Onde o visitante está: a cidade e, dentro de um prédio, o id dele. */
export interface Place {
  readonly city: string;
  readonly room: string | null;
}

/** Distância da fachada do prédio até onde o avatar chega (de frente para a porta). */
export const ARRIVAL_GAP = 2.5;
/** Meia largura do vão da porta da sala. */
export const DOOR_HALF_WIDTH = 1;
export const WALL_THICKNESS = 0.2;
/** Profundidade do objeto de parede (a moldura), a partir da face de dentro da parede. */
export const ITEM_DEPTH = 0.25;
/** Distância (a partir do objeto) em que ele fica em foco. */
export const ITEM_RADIUS = 1.6;

export const cityOf = (world: World, id: string): City | undefined => world.cities.find((c) => c.id === id);
export const buildingOf = (city: City | undefined, id: string | null | undefined): CityBuilding | undefined => (id ? city?.buildings.find((b) => b.id === id) : undefined);

/** A cidade como mapa por onde o avatar anda (o formato do campus). */
export const cityAsCampus = (city: City): Campus => ({ halfSize: city.halfSize, start: city.start, buildings: city.buildings });

/**
 * Onde o avatar chega diante de um prédio: no meio da fachada sul (a da porta), a `ARRIVAL_GAP` metros, olhando para
 * ele. É a conta da chegada pelo Portal no produto.
 */
export function arrivalAt(building: Building): AvatarState {
  const f = footprint(building);
  return { x: building.position[0], z: f.maxZ + ARRIVAL_GAP, heading: Math.PI };
}

/** Onde um objeto fica na sala: o centro na face de dentro da parede, afastado `inset`, e a rotação para o centro. */
export function wallAnchor(halfSize: number, wall: Wall, offset: number, inset = 0): { x: number; z: number; rotationY: number; horizontal: boolean } {
  const d = halfSize - inset;
  if (wall === 'north') return { x: offset, z: -d, rotationY: 0, horizontal: true };
  if (wall === 'south') return { x: offset, z: d, rotationY: Math.PI, horizontal: true };
  if (wall === 'east') return { x: d, z: offset, rotationY: -Math.PI / 2, horizontal: false };
  return { x: -d, z: offset, rotationY: Math.PI / 2, horizontal: false };
}

/** A sala como mini-campus: as paredes são o limite, e cada objeto é um obstáculo fino com raio de interação. */
export function roomAsCampus(room: Room): Campus {
  return {
    halfSize: room.halfSize,
    // Um pouco para dentro do meio da sala, olhando para o fundo: a câmera, presa entre as paredes, enquadra a parede do
    // fundo e as laterais (junto da porta, ela ficaria quase em cima do avatar).
    start: { x: room.doorX, z: Math.min(1, room.halfSize - 1.5), heading: Math.PI },
    buildings: room.items.map((it): Building => {
      const a = wallAnchor(room.halfSize, it.wall, it.offset, WALL_THICKNESS / 2 + ITEM_DEPTH / 2);
      return { id: it.id, labelKey: it.labelKey, position: [a.x, a.z], size: a.horizontal ? [it.width, 2, ITEM_DEPTH] : [ITEM_DEPTH, 2, it.width], color: '#111827', interactionRadius: ITEM_RADIUS };
    }),
  };
}

/** Sair da sala: o avatar volta diante do prédio, na mesma cidade. */
export function leaveRoom(world: World, place: Place): { place: Place; spawn: AvatarState } | null {
  const building = buildingOf(cityOf(world, place.city), place.room);
  return building ? { place: { city: place.city, room: null }, spawn: arrivalAt(building) } : null;
}

/** Entrar na sala de um prédio: o avatar aparece no meio da sala, olhando para o fundo. */
export function enterRoom(world: World, cityId: string, buildingId: string): { place: Place; spawn: AvatarState } | null {
  const room = buildingOf(cityOf(world, cityId), buildingId)?.room;
  return room ? { place: { city: cityId, room: buildingId }, spawn: roomAsCampus(room).start } : null;
}

/** Um problema do mundo: o código estável e o caminho do campo (JSON Pointer). */
export interface WorldProblem {
  readonly code: string;
  readonly path: string;
}

const hasText = (texts: Texts, key: string) => LOCALES.every((l) => !!texts[l]?.[key]?.trim());

/**
 * O que impede o mundo de abrir: ids repetidos, o texto que falta num idioma, o avatar que começa dentro de um prédio
 * ou a chegada diante de um prédio que cai fora do mapa ou dentro de outro, e o objeto fora da parede da sala.
 */
export function worldProblems(world: World): WorldProblem[] {
  const out: WorldProblem[] = [];
  const cities = new Set<string>();
  world.cities.forEach((city, c) => {
    const at = `/cities/${c}`;
    if (cities.has(city.id)) out.push({ code: 'ID_DUPLICATE', path: `${at}/id` });
    cities.add(city.id);
    if (!hasText(world.texts, city.nameKey)) out.push({ code: 'TEXT_KEY_MISSING', path: `${at}/nameKey` });
    const campus = cityAsCampus(city);
    if (!startIsFree(campus)) out.push({ code: 'START_BLOCKED', path: `${at}/start` });
    const ids = new Set<string>();
    city.buildings.forEach((b, i) => {
      const bt = `${at}/buildings/${i}`;
      if (ids.has(b.id)) out.push({ code: 'ID_DUPLICATE', path: `${bt}/id` });
      ids.add(b.id);
      if (!hasText(world.texts, b.labelKey)) out.push({ code: 'TEXT_KEY_MISSING', path: `${bt}/labelKey` });
      if (!startIsFree({ ...campus, start: arrivalAt(b) })) out.push({ code: 'ARRIVAL_BLOCKED', path: `${bt}/position` });
      b.room?.items.forEach((it, k) => {
        const itAt = `${bt}/room/items/${k}`;
        if (!hasText(world.texts, it.labelKey)) out.push({ code: 'TEXT_KEY_MISSING', path: `${itAt}/labelKey` });
        if (!(it.width > 0) || Math.abs(it.offset) + it.width / 2 > b.room!.halfSize - WALL_THICKNESS / 2) out.push({ code: 'ITEM_OUTSIDE', path: itAt });
      });
    });
  });
  return out;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isNum);

function toRoom(raw: unknown, at: string): Room {
  const r = raw as { halfSize?: unknown; doorX?: unknown; items?: unknown };
  if (!isNum(r.halfSize) || r.halfSize < 3 || r.halfSize > 15) throw new Error(`${at}: halfSize precisa estar entre 3 e 15`);
  if (!isNum(r.doorX) || Math.abs(r.doorX) > r.halfSize - DOOR_HALF_WIDTH - 0.5) throw new Error(`${at}: a porta precisa caber na parede sul`);
  if (!Array.isArray(r.items)) throw new Error(`${at}: items precisa ser uma lista`);
  const items = (r.items as Record<string, unknown>[]).map((it, i): RoomItem => {
    if (!isStr(it.id) || !isStr(it.labelKey) || (it.kind !== 'board' && it.kind !== 'totem') || !WALLS.includes(it.wall as Wall) || !isNum(it.offset) || !isNum(it.width)) throw new Error(`${at}.items[${i}]: objeto inválido`);
    return { id: it.id, kind: it.kind, wall: it.wall as Wall, offset: it.offset, width: it.width, labelKey: it.labelKey };
  });
  return { halfSize: r.halfSize, doorX: r.doorX, items };
}

/** Converte o JSON do mundo (src/Content/world.json, fictício) e confere: o mundo com problema falha ao abrir a página. */
export function toWorld(raw: unknown): World {
  const w = raw as { cities?: unknown; texts?: unknown };
  if (!Array.isArray(w.cities) || w.cities.length === 0) throw new Error('world: cities precisa ser uma lista com ao menos uma cidade');
  const texts = w.texts as Texts | undefined;
  if (typeof texts !== 'object' || texts === null || LOCALES.some((l) => typeof texts[l] !== 'object' || texts[l] === null)) throw new Error('world: texts precisa ter os dois idiomas');
  const cities = (w.cities as Record<string, unknown>[]).map((c, i): City => {
    const at = `world.cities[${i}]`;
    const s = c.start as Record<string, unknown> | undefined;
    if (!isStr(c.id) || !isStr(c.nameKey) || !isNum(c.halfSize) || !s || !isNum(s.x) || !isNum(s.z) || !isNum(s.heading) || !Array.isArray(c.buildings)) throw new Error(`${at}: cidade inválida`);
    const buildings = (c.buildings as Record<string, unknown>[]).map((b, k): CityBuilding => {
      const bt = `${at}.buildings[${k}]`;
      const size = b.size as unknown[];
      if (!isStr(b.id) || !isStr(b.labelKey) || !isPair(b.position) || !Array.isArray(size) || size.length !== 3 || !size.every((n) => isNum(n) && n > 0) || !isStr(b.color)) throw new Error(`${bt}: prédio inválido`);
      const base: CityBuilding = { id: b.id, labelKey: b.labelKey, position: b.position, size: size as [number, number, number], color: b.color };
      return b.room === undefined ? base : { ...base, room: toRoom(b.room, `${bt}.room`) };
    });
    return { id: c.id, nameKey: c.nameKey, halfSize: c.halfSize, start: { x: s.x, z: s.z, heading: s.heading }, buildings };
  });
  const world: World = { cities, texts };
  const problems = worldProblems(world);
  if (problems.length > 0) throw new Error(`world: ${problems.map((p) => `${p.code}@${p.path}`).join('; ')}`);
  return world;
}

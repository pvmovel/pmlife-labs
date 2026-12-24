// Domain: a sala com os objetos de parede (o formato do editor do mundo do produto: parede, posição ao longo dela e
// largura) e os textos do documento nos dois idiomas. O totem de vídeo tem o título e um vídeo ou a lista de vídeos
// (US120, `Playlist.ts`). TypeScript puro.
import type { Building, Campus } from './Campus';
import { LOCALES, MAX_VIDEOS, totemChoices, totemVideoProblems, VIDEO_FIELDS, videoFieldsOf, type Locale, type PlaylistItem, type Texts, type TotemVideoFields } from './Playlist';
import { parseVideoLink, sourceOf, type VideoRef } from './VideoSource';

export const WALLS = ['north', 'east', 'south', 'west'] as const;
export type Wall = (typeof WALLS)[number];

/** Um totem de vídeo preso à parede. */
export interface Totem extends TotemVideoFields {
  readonly id: string;
  readonly kind: 'totem';
  readonly wall: Wall;
  /** Centro ao longo da parede (de oeste para leste no norte e no sul; de norte para sul no leste e no oeste). */
  readonly offset: number;
  /** Largura ocupada na parede. */
  readonly width: number;
  /** Chave do título do totem (nos textos do documento). */
  readonly titleKey: string;
}

/** A sala: um quadrado com a porta na parede sul (+z). */
export interface Room {
  readonly halfSize: number;
  readonly doorX: number;
  readonly totems: readonly Totem[];
  /** Os textos do documento: o título de cada totem e de cada vídeo da lista, nos dois idiomas. */
  readonly texts: Texts;
}

/** Meia largura do vão da porta. */
export const DOOR_HALF_WIDTH = 1;
/** Espessura das paredes. */
export const WALL_THICKNESS = 0.2;
/** Distância (a partir da tela do totem) em que o aviso de interação aparece. */
export const TOTEM_RADIUS = 1.6;
/** Profundidade do totem (a moldura com a tela), a partir da face de dentro da parede. */
export const TOTEM_DEPTH = 0.25;

/** Onde um objeto fica na sala: o centro na face de dentro da parede, afastado `inset`, e a rotação para o centro. */
export function wallAnchor(halfSize: number, wall: Wall, offset: number, inset = 0): { x: number; z: number; rotationY: number; horizontal: boolean } {
  const d = halfSize - inset;
  if (wall === 'north') return { x: offset, z: -d, rotationY: 0, horizontal: true };
  if (wall === 'south') return { x: offset, z: d, rotationY: Math.PI, horizontal: true };
  if (wall === 'east') return { x: d, z: offset, rotationY: -Math.PI / 2, horizontal: false };
  return { x: -d, z: offset, rotationY: Math.PI / 2, horizontal: false };
}

/** Um problema da sala: código estável (a tela traduz), o totem apontado e o caminho do campo (JSON Pointer). */
export interface RoomProblem {
  readonly code: string;
  readonly totemId: string;
  readonly path: string;
}

/**
 * O que impede a sala de ser publicada: o totem fora da parede, sobre a porta, sobre outro totem da mesma parede, com
 * o ID do vídeo fora do formato ou com o id repetido. É a mesma regra dos objetos de parede do produto (US37).
 */
export function roomProblems(room: Room): RoomProblem[] {
  const out: RoomProblem[] = [];
  const seen = new Set<string>();
  room.totems.forEach((t, i) => {
    const at = `/totems/${i}`;
    const add = (code: string, path = at) => out.push({ code, totemId: t.id, path });
    if (seen.has(t.id)) add('ID_DUPLICATE', `${at}/id`);
    seen.add(t.id);
    const half = t.width / 2;
    if (!(t.width > 0) || Math.abs(t.offset) + half > room.halfSize - WALL_THICKNESS / 2) add('TOTEM_OUTSIDE');
    else if (t.wall === 'south' && Math.abs(t.offset - room.doorX) < half + DOOR_HALF_WIDTH) add('TOTEM_ON_DOOR');
    if (room.totems.slice(0, i).some((o) => o.wall === t.wall && Math.abs(o.offset - t.offset) < (o.width + t.width) / 2)) add('TOTEMS_OVERLAP');
    if (LOCALES.some((l) => !room.texts[l][t.titleKey]?.trim())) add('TEXT_KEY_MISSING', `${at}/titleKey`);
    for (const p of totemVideoProblems(t as unknown as Record<string, unknown>, at, room.texts)) add(p.code, p.path);
  });
  return out;
}

/**
 * A sala como mini-campus (a técnica da sala 3D do produto): as paredes são o limite do mapa, e cada totem é um
 * obstáculo fino encostado na parede, com raio de interação. Assim o movimento, a colisão, a proximidade e o aviso do
 * campus funcionam com os totens sem código novo.
 */
export function roomAsCampus(room: Room): Campus {
  return {
    halfSize: room.halfSize,
    start: { x: room.doorX, z: room.halfSize - 1.5, heading: Math.PI },
    buildings: room.totems.map((t): Building => {
      const a = wallAnchor(room.halfSize, t.wall, t.offset, WALL_THICKNESS / 2 + TOTEM_DEPTH / 2);
      return {
        id: t.id,
        labelKey: t.titleKey,
        position: [a.x, a.z],
        size: a.horizontal ? [t.width, 2, TOTEM_DEPTH] : [TOTEM_DEPTH, 2, t.width],
        color: '#111827',
        interactionRadius: TOTEM_RADIUS,
      };
    }),
  };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Converte o JSON da sala (src/Content/room.json: uma sala de exemplo, fictícia) e confere: formato errado ou sala
 * com problema falham ao abrir a página, com o campo ou o código.
 */
export function toRoom(raw: unknown): Room {
  const r = raw as { halfSize?: unknown; doorX?: unknown; totems?: unknown; texts?: unknown };
  if (!isNum(r.halfSize) || r.halfSize < 3 || r.halfSize > 15) throw new Error('room: halfSize precisa estar entre 3 e 15');
  if (!isNum(r.doorX) || Math.abs(r.doorX) > r.halfSize - DOOR_HALF_WIDTH - 0.5) throw new Error('room: a porta precisa caber na parede sul');
  if (!Array.isArray(r.totems)) throw new Error('room: totems precisa ser uma lista');
  const texts = r.texts as Texts | undefined;
  if (typeof texts !== 'object' || texts === null || LOCALES.some((l) => typeof texts[l] !== 'object' || texts[l] === null)) throw new Error('room: texts precisa ter os dois idiomas');
  const totems = (r.totems as Record<string, unknown>[]).map((t, i): Totem => {
    const at = `room.totems[${i}]`;
    if (typeof t.id !== 'string' || t.kind !== 'totem' || typeof t.titleKey !== 'string') throw new Error(`${at}: sem id, kind "totem" ou titleKey`);
    if (!WALLS.includes(t.wall as Wall)) throw new Error(`${at}: parede desconhecida`);
    if (!isNum(t.offset) || !isNum(t.width)) throw new Error(`${at}: offset e width precisam ser números`);
    // Os campos de vídeo vão como vieram: quem confere é o validador (o mesmo da publicação).
    const video = Object.fromEntries(VIDEO_FIELDS.filter((f) => f in t).map((f) => [f, t[f]])) as TotemVideoFields;
    return { id: t.id, kind: 'totem', wall: t.wall as Wall, offset: t.offset, width: t.width, titleKey: t.titleKey, ...video };
  });
  const room: Room = { halfSize: r.halfSize, doorX: r.doorX, totems, texts };
  const problems = roomProblems(room);
  if (problems.length > 0) throw new Error(`room: ${problems.map((p) => `${p.code}@${p.path}`).join('; ')}`);
  return room;
}

/** Um vídeo como o autor o escreve no editor: os títulos nos dois idiomas e o link colado. */
export interface DraftVideo {
  readonly title: Readonly<Record<Locale, string>>;
  readonly link: string;
}

/**
 * Publica a lista que o autor montou no editor para um totem (US120). O link vira só a plataforma e os IDs; o link que
 * não é de uma plataforma aceita recusa tudo, sem gravar nada, e aponta o item. Com 2 ou mais vídeos, o totem guarda
 * `videos`, com um título por vídeo (as chaves `<totem>.v<n>` nos textos); com 1, guarda só o `video` e vale o título
 * do totem. Depois, a sala inteira passa pelo mesmo validador da publicação.
 *
 * @returns A sala nova, ou os problemas (a sala de antes continua valendo).
 */
export function publishTotemVideos(room: Room, totemId: string, drafts: readonly DraftVideo[]): { ok: true; room: Room } | { ok: false; problems: RoomProblem[] } {
  const index = room.totems.findIndex((t) => t.id === totemId);
  if (index < 0) return { ok: false, problems: [{ code: 'FIELD_REQUIRED', totemId, path: '/totems' }] };
  const at = `/totems/${index}`;
  if (drafts.length === 0) return { ok: false, problems: [{ code: 'FIELD_REQUIRED', totemId, path: `${at}/video` }] };
  if (drafts.length > MAX_VIDEOS) return { ok: false, problems: [{ code: 'TOO_MANY', totemId, path: `${at}/videos` }] };
  const refs = drafts.map((d) => parseVideoLink(d.link));
  const bad = refs.flatMap((r, i): RoomProblem[] => (r === null ? [{ code: 'VIDEO_LINK_INVALID', totemId, path: drafts.length === 1 ? `${at}/video` : `${at}/videos/${i}/video` }] : []));
  if (bad.length > 0) return { ok: false, problems: bad };
  const prefix = `${totemId}.v`;
  const texts = Object.fromEntries(LOCALES.map((l) => [l, Object.fromEntries(Object.entries(room.texts[l]).filter(([k]) => !k.startsWith(prefix)))])) as Record<Locale, Record<string, string>>;
  const items: PlaylistItem[] = drafts.map((d, i) => {
    const titleKey = `${prefix}${i + 1}`;
    if (drafts.length > 1) for (const l of LOCALES) texts[l][titleKey] = d.title[l].trim();
    return { titleKey, video: refs[i] as VideoRef };
  });
  const fields = videoFieldsOf(items) as TotemVideoFields;
  const totems = room.totems.map((t, i): Totem => {
    if (i !== index) return t;
    const rest = Object.fromEntries(Object.entries(t).filter(([k]) => !(VIDEO_FIELDS as readonly string[]).includes(k))) as Omit<Totem, keyof TotemVideoFields>;
    return { ...rest, ...fields } as Totem;
  });
  const next: Room = { ...room, totems, texts };
  const problems = roomProblems(next);
  return problems.length > 0 ? { ok: false, problems } : { ok: true, room: next };
}

/** O que o editor mostra para o totem guardado: a lista de vídeos com os títulos e o link de cada um. */
export function draftsOf(room: Room, totem: Totem): DraftVideo[] {
  return totemChoices(totem, totem.titleKey).map((c) => ({
    title: { 'pt-BR': room.texts['pt-BR'][c.titleKey] ?? '', 'en-US': room.texts['en-US'][c.titleKey] ?? '' },
    link: sourceOf(c.video).link(c.video),
  }));
}

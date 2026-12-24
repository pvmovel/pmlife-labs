// Domain: o tour guiado da vitrine (US111). O roteiro é um dado (src/Content/tour.json): cada parada aponta para um
// lugar do mundo (a cidade, o prédio opcional e a sala opcional) e tem o título e o texto do guia nos dois idiomas.
// Aqui ficam o validador do roteiro (os códigos e os caminhos, no padrão dos validadores do produto), a máquina de
// estados pura do tour (a Presentation só despacha eventos e desenha) e a conta de onde o visitante chega. TypeScript puro.
import type { AvatarState } from './Movement';
import { arrivalAt, buildingOf, cityOf, LOCALES, roomAsCampus, type Place, type Texts, type World } from './World';

/** Uma parada: o lugar, o recurso que ela mostra e as chaves do título e do texto do guia. */
export interface TourStop {
  readonly id: string;
  readonly city: string;
  /** Sem prédio, o visitante chega no começo da cidade. */
  readonly building?: string;
  /** Com `room: true`, o visitante entra direto na sala do prédio. */
  readonly room?: boolean;
  /** O recurso da plataforma que a parada mostra (por exemplo `city`, `building`, `board`, `totem`). */
  readonly feature: string;
  readonly titleKey: string;
  readonly textKey: string;
}

export interface Tour {
  /** O guia: o nome (nos textos). */
  readonly guide: { readonly nameKey: string };
  readonly stops: readonly TourStop[];
  readonly texts: Texts;
}

/** Um roteiro tem de 1 a 30 paradas: mais que isso, o visitante desiste antes do fim. */
export const MAX_STOPS = 30;

export interface TourProblem {
  readonly code: string;
  readonly path: string;
}

const hasText = (texts: Texts, key: unknown) => typeof key === 'string' && LOCALES.every((l) => !!texts[l]?.[key]?.trim());

/**
 * O que impede o roteiro de ser publicado, com o caminho do campo:
 * - `TOUR_EMPTY` e `TOO_MANY` em `/stops`;
 * - `ID_DUPLICATE` em `/stops/<n>/id`;
 * - `CITY_UNKNOWN` em `/stops/<n>/city` e `BUILDING_UNKNOWN` em `/stops/<n>/building`;
 * - `ROOM_MISSING` em `/stops/<n>/room`: a parada pede a sala, e o prédio não tem (ou a parada não tem prédio);
 * - `TEXT_KEY_MISSING` no título, no texto e no nome do guia que faltam num idioma.
 */
export function tourProblems(tour: Tour, world: World): TourProblem[] {
  const out: TourProblem[] = [];
  if (!hasText(tour.texts, tour.guide?.nameKey)) out.push({ code: 'TEXT_KEY_MISSING', path: '/guide/nameKey' });
  if (tour.stops.length === 0) out.push({ code: 'TOUR_EMPTY', path: '/stops' });
  if (tour.stops.length > MAX_STOPS) out.push({ code: 'TOO_MANY', path: '/stops' });
  const seen = new Set<string>();
  tour.stops.forEach((s, i) => {
    const at = `/stops/${i}`;
    if (seen.has(s.id)) out.push({ code: 'ID_DUPLICATE', path: `${at}/id` });
    seen.add(s.id);
    const city = cityOf(world, s.city);
    const building = buildingOf(city, s.building);
    if (!city) out.push({ code: 'CITY_UNKNOWN', path: `${at}/city` });
    else if (s.building !== undefined && !building) out.push({ code: 'BUILDING_UNKNOWN', path: `${at}/building` });
    if (s.room && city && (s.building === undefined || (building && !building.room))) out.push({ code: 'ROOM_MISSING', path: `${at}/room` });
    if (!hasText(tour.texts, s.titleKey)) out.push({ code: 'TEXT_KEY_MISSING', path: `${at}/titleKey` });
    if (!hasText(tour.texts, s.textKey)) out.push({ code: 'TEXT_KEY_MISSING', path: `${at}/textKey` });
  });
  return out;
}

/** Converte o JSON do roteiro e confere contra o mundo: o roteiro com problema falha ao abrir a página. */
export function toTour(raw: unknown, world: World): Tour {
  const r = raw as { guide?: unknown; stops?: unknown; texts?: unknown };
  const texts = r.texts as Texts | undefined;
  if (typeof texts !== 'object' || texts === null || LOCALES.some((l) => typeof texts[l] !== 'object' || texts[l] === null)) throw new Error('tour: texts precisa ter os dois idiomas');
  if (!Array.isArray(r.stops)) throw new Error('tour: stops precisa ser uma lista');
  const stops = (r.stops as Record<string, unknown>[]).map((s, i): TourStop => {
    if (typeof s.id !== 'string' || typeof s.city !== 'string' || typeof s.feature !== 'string' || typeof s.titleKey !== 'string' || typeof s.textKey !== 'string') throw new Error(`tour.stops[${i}]: sem id, city, feature, titleKey ou textKey`);
    if ((s.building !== undefined && typeof s.building !== 'string') || (s.room !== undefined && typeof s.room !== 'boolean')) throw new Error(`tour.stops[${i}]: building precisa ser texto e room, verdadeiro ou falso`);
    return { id: s.id, city: s.city, feature: s.feature, titleKey: s.titleKey, textKey: s.textKey, ...(s.building !== undefined && { building: s.building as string }), ...(s.room !== undefined && { room: s.room as boolean }) };
  });
  const guide = r.guide as { nameKey?: unknown } | undefined;
  const tour: Tour = { guide: { nameKey: typeof guide?.nameKey === 'string' ? guide.nameKey : '' }, stops, texts };
  const problems = tourProblems(tour, world);
  if (problems.length > 0) throw new Error(`tour: ${problems.map((p) => `${p.code}@${p.path}`).join('; ')}`);
  return tour;
}

/**
 * Onde o visitante chega numa parada: na sala (junto da porta), diante do prédio ou no começo da cidade.
 * O roteiro já foi conferido (`toTour`), então o lugar existe.
 */
export function stopArrival(world: World, stop: TourStop): { place: Place; spawn: AvatarState } {
  const city = cityOf(world, stop.city)!;
  const building = buildingOf(city, stop.building);
  if (building?.room && stop.room) return { place: { city: city.id, room: building.id }, spawn: roomAsCampus(building.room).start };
  return { place: { city: city.id, room: null }, spawn: building ? arrivalAt(building) : city.start };
}

// ------------------------------------------------------------------------------------------------ a máquina do tour

export type TourState =
  | { readonly status: 'off' }
  /** A tela escurece, e o avatar vai para a parada. */
  | { readonly status: 'traveling'; readonly index: number }
  /** Na parada: o painel mostra o texto do guia. */
  | { readonly status: 'at'; readonly index: number }
  /** Depois da última parada: "Recomeçar" e "Sair". */
  | { readonly status: 'end' };

export type TourEvent =
  /** O R, o "Fazer o tour" ou o `?tour=1`: começa (ou retoma) na parada `index` (padrão: a 1ª). */
  | { readonly type: 'start'; readonly index?: number }
  | { readonly type: 'next' }
  | { readonly type: 'prev' }
  /** O teleporte terminou: o avatar está na parada. */
  | { readonly type: 'arrived' }
  | { readonly type: 'exit' };

export const TOUR_OFF: TourState = { status: 'off' };

/**
 * O próximo estado do tour com `count` paradas. Durante a viagem, o N e o B não fazem nada: o visitante nunca pula
 * uma parada sem ver o texto dela. Da última parada, o N leva ao fim; do fim, o N encerra e o B volta à última.
 *
 * @returns O estado novo (o mesmo objeto se nada muda).
 */
export function tourReducer(state: TourState, event: TourEvent, count: number): TourState {
  if (count <= 0) return state;
  switch (event.type) {
    case 'start': {
      const index = Math.min(Math.max(Math.trunc(event.index ?? 0), 0), count - 1);
      return { status: 'traveling', index: Number.isFinite(index) ? index : 0 };
    }
    case 'next':
      if (state.status === 'end') return TOUR_OFF;
      if (state.status !== 'at') return state;
      return state.index + 1 < count ? { status: 'traveling', index: state.index + 1 } : { status: 'end' };
    case 'prev':
      if (state.status === 'end') return { status: 'at', index: count - 1 };
      return state.status === 'at' && state.index > 0 ? { status: 'traveling', index: state.index - 1 } : state;
    case 'arrived':
      return state.status === 'traveling' ? { status: 'at', index: state.index } : state;
    case 'exit':
      return state.status === 'off' ? state : TOUR_OFF;
  }
}

/** O tour está aberto (o painel aparece)? */
export const tourOpen = (state: TourState): boolean => state.status !== 'off';

/** A parada da tela (a que o visitante está vendo ou para onde vai), ou `null`. */
export const stopIndex = (state: TourState): number | null => (state.status === 'at' || state.status === 'traveling' ? state.index : null);

/**
 * O que guardar para retomar o tour: o índice da parada em que o visitante está. No fim, nada (o próximo tour começa
 * do início); fechado, fica o que estava guardado.
 *
 * @returns O índice, `null` para apagar, ou `undefined` para não mexer.
 */
export function savedStop(state: TourState): number | null | undefined {
  if (state.status === 'at') return state.index;
  if (state.status === 'end') return null;
  return undefined;
}

/** A parada para retomar, a partir do que foi guardado (texto do `localStorage`): fora da faixa, a 1ª. */
export function resumeIndex(saved: string | null, count: number): number {
  if (saved === null || !/^\d+$/.test(saved)) return 0;
  const n = Number(saved);
  return n < count ? n : 0;
}

// Domain: o mapa por onde o avatar anda. É dado (src/Content/cities/*.json), no formato das cidades do produto (US19),
// com o raio de interação de cada prédio (US21), o traçado opcional das ruas (`streets`, US79) e, desde a US90, as
// texturas opcionais (`surfaces`, `blocks` e a fachada de cada prédio). Sem elas, a cidade usa o padrão do catálogo.
// Desde a US68, o prédio pode ter um modelo do catálogo (`model`, `modelRotation`) e a cidade, a decoração (`props`).
import type { Prop } from './Models';
import type { BlockSurface, CitySurfaces } from './Surfaces';

export interface Building {
  readonly id: string;
  readonly labelKey: string;
  /** Posição no chão (x, z), em metros. */
  readonly position: readonly [number, number];
  /** Largura (x), altura (y) e profundidade (z). */
  readonly size: readonly [number, number, number];
  readonly color: string;
  /** Distância (em metros, a partir da parede) em que o aviso de interação aparece. Padrão: 3. */
  readonly interactionRadius?: number;
  /** A fachada deste prédio (US90); sem ela, a da cidade. */
  readonly surface?: string;
  /** O modelo do catálogo (US68), que cabe na caixa do prédio; sem ele, a caixa de antes. */
  readonly model?: string;
  /** O giro do modelo, em graus: 0, 90, 180 ou 270. Padrão: 0. */
  readonly modelRotation?: number;
}

/** Ruas em grade: ruas verticais nas posições `x` e horizontais nas posições `z`, de ponta a ponta do mapa. */
export interface GridStreets {
  readonly layout: 'grid';
  /** Largura de cada rua, em metros. */
  readonly width: number;
  /** Centro de cada rua vertical (paralela a z). Até 5. */
  readonly x: readonly number[];
  /** Centro de cada rua horizontal (paralela a x). Até 5. */
  readonly z: readonly number[];
}

/** Traçado radial: uma rua do prédio central até cada prédio ao redor. */
export interface RadialStreets {
  readonly layout: 'radial';
  /** Largura de cada rua, em metros. */
  readonly width: number;
  /** Id do prédio central. */
  readonly center: string;
}

export type Streets = GridStreets | RadialStreets;

export interface Campus {
  /** O mapa é um quadrado de lado 2 × halfSize, centrado na origem. */
  readonly halfSize: number;
  /** Onde o avatar começa e para onde ele olha (radianos; 0 = +z). */
  readonly start: { readonly x: number; readonly z: number; readonly heading: number };
  readonly buildings: readonly Building[];
  /** O traçado das ruas. Sem ele, a cidade é como antes da US79. */
  readonly streets?: Streets;
  /** As texturas da cidade inteira (US90). Sem o campo, o padrão do catálogo. */
  readonly surfaces?: CitySurfaces;
  /** As quadras com textura própria (US90), cada uma pelo ponto que ela contém. */
  readonly blocks?: readonly BlockSurface[];
  /** A decoração (US68): árvores, postes, bancos, cada um com um modelo do catálogo. */
  readonly props?: readonly Prop[];
}

/** Retângulo no chão ocupado por um prédio. */
export interface Footprint {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export const footprint = (b: Building): Footprint => ({
  minX: b.position[0] - b.size[0] / 2,
  maxX: b.position[0] + b.size[0] / 2,
  minZ: b.position[1] - b.size[2] / 2,
  maxZ: b.position[1] + b.size[2] / 2,
});

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const tuple = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(isNum);
const numbers = (v: unknown): v is number[] => Array.isArray(v) && v.every(isNum);
const SURFACE_FIELDS = ['ground', 'streets', 'sidewalks', 'buildings'] as const;

/** Confere o formato das texturas (os ids são conferidos contra o catálogo em `Surfaces.ts`). */
function toSurfaces(raw: unknown): CitySurfaces {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('campus: surfaces precisa ser um objeto');
  const s = raw as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of Object.keys(s)) {
    if (!(SURFACE_FIELDS as readonly string[]).includes(k)) throw new Error(`campus: surfaces.${k} não existe`);
    if (typeof s[k] !== 'string') throw new Error(`campus: surfaces.${k} precisa ser o id de uma textura`);
    out[k] = s[k] as string;
  }
  return out;
}

function toBlocks(raw: unknown): BlockSurface[] {
  if (!Array.isArray(raw)) throw new Error('campus: blocks precisa ser uma lista');
  return raw.map((b: Record<string, unknown>, i) => {
    if (!tuple(b?.at, 2) || typeof b.surface !== 'string') throw new Error(`campus: blocks/${i} precisa de at [x, z] e surface`);
    return { at: [b.at[0], b.at[1]], surface: b.surface };
  });
}

function toProps(raw: unknown): Prop[] {
  if (!Array.isArray(raw)) throw new Error('campus: props precisa ser uma lista');
  return raw.map((p: Record<string, unknown>, i) => {
    if (typeof p?.model !== 'string' || !tuple(p.at, 2)) throw new Error(`campus: props/${i} precisa de model e at [x, z]`);
    if (p.rotation !== undefined && !isNum(p.rotation)) throw new Error(`campus: props/${i}.rotation precisa ser um número`);
    if (p.scale !== undefined && !isNum(p.scale)) throw new Error(`campus: props/${i}.scale precisa ser um número`);
    return { model: p.model, at: [p.at[0], p.at[1]], ...(isNum(p.rotation) ? { rotation: p.rotation } : {}), ...(isNum(p.scale) ? { scale: p.scale } : {}) };
  });
}

/** Confere o formato do traçado (as regras de geometria ficam em `Streets.ts`). */
function toStreets(raw: unknown): Streets {
  const s = raw as Record<string, unknown>;
  if (!s || typeof s !== 'object') throw new Error('campus: streets precisa ser um objeto');
  if (!isNum(s.width)) throw new Error('campus: streets.width precisa ser um número');
  if (s.layout === 'grid') {
    if (!numbers(s.x) || !numbers(s.z)) throw new Error('campus: streets.x e streets.z precisam ser listas de números');
    return { layout: 'grid', width: s.width, x: [...s.x], z: [...s.z] };
  }
  if (s.layout === 'radial') {
    if (typeof s.center !== 'string') throw new Error('campus: streets.center precisa ser o id de um prédio');
    return { layout: 'radial', width: s.width, center: s.center };
  }
  throw new Error('campus: streets.layout precisa ser "grid" ou "radial"');
}

/**
 * Converte o JSON do conteúdo em Campus, conferindo o formato (o TypeScript não sabe que
 * "position" tem 2 números). Conteúdo malformado falha com a mensagem do campo errado.
 */
export function toCampus(raw: unknown): Campus {
  const c = raw as { halfSize?: unknown; start?: { x?: unknown; z?: unknown; heading?: unknown }; buildings?: unknown; streets?: unknown; surfaces?: unknown; blocks?: unknown; props?: unknown };
  if (!isNum(c.halfSize) || c.halfSize <= 0) throw new Error('campus: halfSize precisa ser positivo');
  if (!c.start || !isNum(c.start.x) || !isNum(c.start.z) || !isNum(c.start.heading)) throw new Error('campus: start inválido');
  if (!Array.isArray(c.buildings)) throw new Error('campus: buildings precisa ser uma lista');
  const buildings = c.buildings.map((b: Record<string, unknown>, i: number): Building => {
    if (typeof b.id !== 'string' || typeof b.labelKey !== 'string' || typeof b.color !== 'string') throw new Error(`campus: prédio ${i} sem id, labelKey ou color`);
    if (!tuple(b.position, 2)) throw new Error(`campus: ${b.id}.position precisa ser [x, z]`);
    if (!tuple(b.size, 3) || !b.size.every((n) => n > 0)) throw new Error(`campus: ${b.id}.size precisa ser [largura, altura, profundidade] positivos`);
    if (b.interactionRadius !== undefined && !(isNum(b.interactionRadius) && b.interactionRadius > 0)) {
      throw new Error(`campus: ${b.id}.interactionRadius precisa ser positivo`);
    }
    if (b.surface !== undefined && typeof b.surface !== 'string') throw new Error(`campus: ${b.id}.surface precisa ser o id de uma textura`);
    if (b.model !== undefined && typeof b.model !== 'string') throw new Error(`campus: ${b.id}.model precisa ser o id de um modelo`);
    if (b.modelRotation !== undefined && !isNum(b.modelRotation)) throw new Error(`campus: ${b.id}.modelRotation precisa ser um número`);
    return {
      id: b.id,
      labelKey: b.labelKey,
      color: b.color,
      position: [b.position[0], b.position[1]],
      size: [b.size[0], b.size[1], b.size[2]],
      ...(isNum(b.interactionRadius) ? { interactionRadius: b.interactionRadius } : {}),
      ...(typeof b.surface === 'string' ? { surface: b.surface } : {}),
      ...(typeof b.model === 'string' ? { model: b.model } : {}),
      ...(isNum(b.modelRotation) ? { modelRotation: b.modelRotation } : {}),
    };
  });
  return {
    halfSize: c.halfSize,
    start: { x: c.start.x, z: c.start.z, heading: c.start.heading },
    buildings,
    ...(c.streets !== undefined ? { streets: toStreets(c.streets) } : {}),
    ...(c.surfaces !== undefined ? { surfaces: toSurfaces(c.surfaces) } : {}),
    ...(c.blocks !== undefined ? { blocks: toBlocks(c.blocks) } : {}),
    ...(c.props !== undefined ? { props: toProps(c.props) } : {}),
  };
}

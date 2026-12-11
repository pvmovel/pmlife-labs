// Domain: o editor mínimo da PoC (US90). No produto, o autor escolhe as texturas no painel do editor do mundo; aqui, as
// teclas trocam a textura de cada parte, de uma quadra e de um prédio, e a publicação passa pelas mesmas regras
// (streetProblems e surfaceProblems): uma textura fora do catálogo é recusada.
import type { Campus } from './Campus';
import { blocksOf, streetProblems, type StreetProblem } from './Streets';
import { blockAt, defaultOf, optionsOf, surfaceProblems, type CitySurfaces, type Surface, type SurfaceKind, type SurfaceProblem } from './Surfaces';

/** O resultado de publicar um rascunho: publicado, ou recusado com os problemas. */
export type PublishResult =
  | { readonly ok: true; readonly campus: Campus }
  | { readonly ok: false; readonly problems: readonly (StreetProblem | SurfaceProblem)[] };

/**
 * Publica o rascunho só se as ruas e as texturas não tiverem problemas; senão, nada muda.
 *
 * @param draft - A cidade editada.
 * @param catalog - O catálogo de texturas.
 */
export function publish(draft: Campus, catalog: readonly Surface[]): PublishResult {
  const problems = [...streetProblems(draft), ...surfaceProblems(draft, catalog)];
  return problems.length === 0 ? { ok: true, campus: draft } : { ok: false, problems };
}

/** O campo da cidade de cada parte. */
export const FIELD_OF: Record<SurfaceKind, keyof CitySurfaces> = { ground: 'ground', street: 'streets', sidewalk: 'sidewalks', facade: 'buildings' };

/** O objeto sem as chaves pedidas (o documento não guarda campo vazio). */
function omit<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> {
  const out = { ...o };
  for (const k of keys) delete out[k];
  return out;
}

/** A próxima da lista, dando a volta. */
const next = <T>(list: readonly T[], current: T): T => list[(list.indexOf(current) + 1) % list.length];

/** Troca a textura de uma parte da cidade inteira pela próxima do catálogo (a escolha fica explícita no documento). */
export function cycleCitySurface(c: Campus, catalog: readonly Surface[], kind: SurfaceKind): Campus {
  const field = FIELD_OF[kind];
  const current = c.surfaces?.[field] ?? defaultOf(catalog, kind).id;
  return { ...c, surfaces: { ...c.surfaces, [field]: next(optionsOf(catalog, kind).map((s) => s.id), current) } };
}

/** O índice da quadra mais perto do ponto (a do próprio ponto, se ele está numa), ou -1 sem quadras. */
export function nearestBlock(c: Campus, x: number, z: number): number {
  const inside = blockAt(c, x, z);
  if (inside >= 0) return inside;
  const rects = blocksOf(c);
  let best = -1;
  let bestD = Infinity;
  rects.forEach((r, i) => {
    const dx = Math.max(r.minX - x, 0, x - r.maxX);
    const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
    const d = Math.hypot(dx, dz);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/**
 * Troca a textura da quadra mais perto do ponto: "como o chão" ➔ cada textura de chão ➔ "como o chão" de novo.
 *
 * @returns O rascunho e o índice da quadra, ou `null` se a cidade não tem quadras (sem ruas ou radial).
 */
export function cycleBlockSurface(c: Campus, catalog: readonly Surface[], x: number, z: number): { campus: Campus; block: number } | null {
  const i = nearestBlock(c, x, z);
  if (i < 0) return null;
  const r = blocksOf(c)[i];
  const blocks = (c.blocks ?? []).filter((b) => blockAt(c, b.at[0], b.at[1]) !== i);
  const current = (c.blocks ?? []).find((b) => blockAt(c, b.at[0], b.at[1]) === i)?.surface;
  const choices: (string | undefined)[] = [undefined, ...optionsOf(catalog, 'ground').map((s) => s.id)];
  const chosen = next(choices, current);
  const at: [number, number] = [(r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2];
  return { campus: { ...c, blocks: chosen === undefined ? blocks : [...blocks, { at, surface: chosen }] }, block: i };
}

/** Troca a fachada de um prédio: "como a cidade" ➔ cada fachada ➔ "como a cidade" de novo. */
export function cycleBuildingSurface(c: Campus, catalog: readonly Surface[], buildingId: string): Campus {
  const choices: (string | undefined)[] = [undefined, ...optionsOf(catalog, 'facade').map((s) => s.id)];
  return {
    ...c,
    buildings: c.buildings.map((b) => {
      if (b.id !== buildingId) return b;
      const chosen = next(choices, b.surface);
      return chosen === undefined ? omit(b, 'surface') : { ...b, surface: chosen };
    }),
  };
}

/**
 * O mostruário: cada prédio ganha uma fachada diferente do catálogo (só as com textura), para comparar lado a lado.
 *
 * @remarks
 * Chamar de novo continua de onde o primeiro prédio parou: a cidade com menos prédios que fachadas mostra as próximas, e
 * depois de todas volta ao começo. Sem estado guardado: a página sai da fachada do primeiro prédio.
 */
export function showcaseFacades(c: Campus, catalog: readonly Surface[]): Campus {
  const textured = optionsOf(catalog, 'facade')
    .filter((s) => s.file)
    .map((s) => s.id);
  if (!textured.length || !c.buildings.length) return c;
  const first = textured.indexOf(c.buildings[0].surface ?? '');
  const start = first < 0 ? 0 : (first + c.buildings.length) % textured.length;
  return { ...c, buildings: c.buildings.map((b, i) => ({ ...b, surface: textured[(start + i) % textured.length] })) };
}

/** Volta ao padrão da plataforma: tira toda escolha de textura (a cidade fica como uma publicada antes da US90). */
export function resetSurfaces(c: Campus): Campus {
  return { ...omit(c, 'surfaces', 'blocks'), buildings: c.buildings.map((b) => omit(b, 'surface')) };
}

/** O rascunho com uma textura que não está no catálogo na fachada do primeiro prédio (o Gherkin da textura recusada). */
export function withUnknownSurface(c: Campus): Campus {
  return { ...c, buildings: c.buildings.map((b, i) => (i === 0 ? { ...b, surface: 'marmore-dourado' } : b)) };
}

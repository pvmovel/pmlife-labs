// Domain: o editor mínimo da PoC (US79). No produto, o master arrasta o prédio na planta do editor do mundo; aqui, um
// botão leva um prédio para cima da rua, e a publicação passa pela mesma regra (streetProblems) e é recusada.
import type { Campus } from './Campus';
import { streetProblems, type StreetProblem } from './Streets';

/** O resultado de publicar um rascunho: publicado, ou recusado com os problemas. */
export type PublishResult = { readonly ok: true; readonly campus: Campus } | { readonly ok: false; readonly problems: readonly StreetProblem[] };

/**
 * Publica o rascunho só se o traçado não tiver problemas; senão, nada muda e os problemas apontam os campos.
 *
 * @param draft - A cidade editada.
 */
export function publish(draft: Campus): PublishResult {
  const problems = streetProblems(draft);
  return problems.length === 0 ? { ok: true, campus: draft } : { ok: false, problems };
}

/**
 * O rascunho com o segundo prédio levado para cima de uma rua (a demonstração do Gherkin "Prédio sobre a rua recusado").
 *
 * @remarks
 * Na grade, o prédio vai para o meio da rua vertical do centro, na mesma altura z. No radial, para o meio da rua que
 * leva ao terceiro prédio. Sem ruas, não há onde pôr o prédio: devolve `null`.
 */
export function buildingOntoStreet(c: Campus): Campus | null {
  const s = c.streets;
  if (!s || c.buildings.length < 3) return null;
  const moved = c.buildings[1];
  let position: [number, number];
  if (s.layout === 'grid') {
    if (s.x.length === 0) return null;
    position = [[...s.x].sort((a, b) => a - b)[Math.floor(s.x.length / 2)], moved.position[1]];
  } else {
    const center = c.buildings.find((b) => b.id === s.center);
    const target = c.buildings.find((b) => b !== center && b !== moved);
    if (!center || !target) return null;
    position = [(center.position[0] + target.position[0]) / 2, (center.position[1] + target.position[1]) / 2];
  }
  return { ...c, buildings: c.buildings.map((b) => (b === moved ? { ...b, position } : b)) };
}

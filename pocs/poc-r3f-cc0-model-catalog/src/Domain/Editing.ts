// Domain: as edições da PoC (US68), como o editor do mundo do produto as faria. Cada uma devolve um rascunho; publicar
// passa pelas mesmas regras do validador (as ruas, as texturas e os modelos). Também monta as cenas da demonstração a
// partir das cidades da US79, de forma determinística (a mesma semente dá sempre a mesma cidade).
import type { Campus } from './Campus';
import { modelOf, modelProblems, modelsOfKind, propRadius, BUILDING_ROTATIONS, MAX_PROPS, type ModelCatalog, type ModelProblem, type Prop } from './Models';
import { streetProblems, type StreetProblem } from './Streets';
import { surfaceProblems, type Surface, type SurfaceProblem } from './Surfaces';

export type PublishResult = { readonly ok: true; readonly campus: Campus } | { readonly ok: false; readonly problems: readonly (StreetProblem | SurfaceProblem | ModelProblem)[] };

/** Publica o rascunho só se ele passa em todas as regras; senão, devolve os problemas com o caminho de cada campo. */
export function publish(draft: Campus, surfaces: readonly Surface[], models: ModelCatalog, avatarRadius: number): PublishResult {
  const problems = [...streetProblems(draft), ...surfaceProblems(draft, surfaces), ...modelProblems(draft, models, avatarRadius)];
  return problems.length ? { ok: false, problems } : { ok: true, campus: draft };
}

/** Uma cópia do objeto sem os campos pedidos (o campo opcional some do documento, em vez de ficar `undefined`). */
function omit<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> {
  const out = { ...o };
  for (const k of keys) delete out[k];
  return out;
}

const withBuilding = (c: Campus, id: string, f: (b: Campus['buildings'][number]) => Campus['buildings'][number]): Campus => ({
  ...c,
  buildings: c.buildings.map((b) => (b.id === id ? f(b) : b)),
});

/** Troca o modelo do prédio pelo próximo do catálogo; depois do último, volta à caixa (sem o campo). */
export function cycleBuildingModel(c: Campus, catalog: ModelCatalog, buildingId: string): Campus {
  const list = modelsOfKind(catalog, 'building');
  return withBuilding(c, buildingId, (b) => {
    const next = list[list.findIndex((m) => m.id === b.model) + 1];
    const rest = omit(b, 'model', 'modelRotation');
    return next ? { ...rest, model: next.id, ...(b.modelRotation ? { modelRotation: b.modelRotation } : {}) } : rest;
  });
}

/** Gira o modelo do prédio 90 graus (a caixa não muda: o modelo é que se ajusta a ela). */
export function rotateBuildingModel(c: Campus, buildingId: string): Campus {
  return withBuilding(c, buildingId, (b) => {
    if (!b.model) return b;
    const next = BUILDING_ROTATIONS[(BUILDING_ROTATIONS.indexOf((b.modelRotation ?? 0) as (typeof BUILDING_ROTATIONS)[number]) + 1) % 4];
    const rest = omit(b, 'modelRotation');
    return next ? { ...rest, modelRotation: next } : rest;
  });
}

/** Põe um objeto 1,5 m à frente do avatar, virado para o mesmo lado que ele. */
export function placeProp(c: Campus, model: string, avatar: { x: number; z: number; heading: number }): Campus {
  const at: [number, number] = [+(avatar.x + Math.sin(avatar.heading) * 1.5).toFixed(2), +(avatar.z + Math.cos(avatar.heading) * 1.5).toFixed(2)];
  const rotation = Math.round((((avatar.heading * 180) / Math.PI) % 360 + 360) % 360) % 360;
  return { ...c, props: [...(c.props ?? []), { model, at, ...(rotation ? { rotation } : {}) }] };
}

/** Tira o objeto mais perto do ponto (até 3 m); sem nenhum perto, nada muda. */
export function removeNearestProp(c: Campus, x: number, z: number): { campus: Campus; removed: Prop | null } {
  const props = c.props ?? [];
  let best = -1;
  let bestD = 3;
  props.forEach((p, i) => {
    const d = Math.hypot(p.at[0] - x, p.at[1] - z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  if (best < 0) return { campus: c, removed: null };
  const rest = props.filter((_, i) => i !== best);
  const base = omit(c, 'props');
  return { campus: rest.length ? { ...base, props: rest } : base, removed: props[best] };
}

/** Volta a cidade às caixas: tira os modelos dos prédios e a decoração. */
export function resetModels(c: Campus): Campus {
  return { ...omit(c, 'props'), buildings: c.buildings.map((b) => omit(b, 'model', 'modelRotation')) };
}

/** O rascunho que o editor recusa: o primeiro prédio com um modelo que não está no catálogo. */
export const withUnknownModel = (c: Campus): Campus => withBuilding(c, c.buildings[0].id, (b) => ({ ...b, model: 'kenney-commercial:nao-existe' }));

/** Gerador pseudoaleatório pequeno e determinístico (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Um modelo de prédio para cada prédio, na ordem do catálogo, girado para a frente olhar para o centro do mapa. */
export function withBuildingModels(c: Campus, catalog: ModelCatalog, offset = 0): Campus {
  const list = modelsOfKind(catalog, 'building');
  return {
    ...c,
    buildings: c.buildings.map((b, i) => {
      const [x, z] = b.position;
      // A frente dos modelos olha para +z: gira para o lado do centro do mapa no eixo mais longe dele.
      const modelRotation = Math.abs(z) >= Math.abs(x) ? (z > 0 ? 180 : 0) : x > 0 ? 270 : 90;
      return { ...b, model: list[(i + offset) % list.length].id, ...(modelRotation ? { modelRotation } : {}) };
    }),
  };
}

/**
 * Espalha `count` objetos dos modelos pedidos em lugares que passam no validador, sem um objeto sólido encostar em outro.
 * Determinístico: a mesma semente dá a mesma cidade. Para quando não acha mais lugar (no máximo 40 tentativas por objeto).
 */
export function scatterProps(c: Campus, catalog: ModelCatalog, models: readonly string[], count: number, seed: number, avatarRadius: number): Campus {
  const rnd = random(seed);
  const props: Prop[] = [...(c.props ?? [])];
  const h = c.halfSize;
  const want = Math.min(MAX_PROPS, props.length + count);
  let tries = 0;
  while (props.length < want && tries < count * 40) {
    tries++;
    const model = models[props.length % models.length];
    const m = modelOf(catalog, model);
    if (!m) break;
    const candidate: Prop = { model, at: [+((rnd() * 2 - 1) * (h - 0.5)).toFixed(2), +((rnd() * 2 - 1) * (h - 0.5)).toFixed(2)], rotation: Math.floor(rnd() * 360) };
    const r = Math.max(propRadius(m, candidate), 0.3);
    if (props.some((p) => Math.hypot(p.at[0] - candidate.at[0], p.at[1] - candidate.at[1]) < r + Math.max(propRadius(modelOf(catalog, p.model)!, p), 0.3))) continue;
    if (modelProblems({ ...c, props: [candidate] }, catalog, avatarRadius).length) continue;
    props.push(candidate);
  }
  return { ...c, props };
}

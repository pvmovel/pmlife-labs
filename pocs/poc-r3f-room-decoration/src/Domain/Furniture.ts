// Domain: o catálogo dos móveis das salas (US110), no mesmo formato do catálogo de modelos da cidade (US68): cada modelo
// com o pacote, o tipo, o arquivo, o tamanho já na escala da sala, os triângulos e se é obstáculo.

/** O tipo do modelo: o móvel fica no chão; o `wall-decor` (quadros e prateleiras), pendurado na parede. */
export type FurnitureKind = 'furniture' | 'wall-decor';

export interface FurnitureModel {
  /** `pacote:modelo`, estável: é o que o documento da sala guarda. */
  readonly id: string;
  readonly pack: string;
  readonly kind: FurnitureKind;
  /** O GLB em `src/Content/furniture/glb/`. */
  readonly file: string;
  /** Largura (x), altura (y) e profundidade (z), em metros da sala, com a origem onde o objeto se apoia. */
  readonly size: readonly [number, number, number];
  readonly triangles: number;
  /** Obstáculo para o avatar (o tapete e os quadros não são). */
  readonly solid: boolean;
}

export interface FurniturePack {
  readonly id: string;
  readonly author: string;
  readonly title: string;
  readonly url: string;
  readonly license: string;
}

export interface FurnitureCatalog {
  readonly packs: readonly FurniturePack[];
  readonly models: readonly FurnitureModel[];
}

export const modelOf = (catalog: FurnitureCatalog, id: string): FurnitureModel | undefined => catalog.models.find((m) => m.id === id);
export const modelsOfKind = (catalog: FurnitureCatalog, kind: FurnitureKind): FurnitureModel[] => catalog.models.filter((m) => m.kind === kind);

/** Lê o catálogo gerado, recusando o que estiver fora do formato (um catálogo quebrado não pode chegar à cena). */
export function parseFurnitureCatalog(raw: unknown): FurnitureCatalog {
  const doc = raw as { packs?: unknown; models?: unknown };
  if (!doc || !Array.isArray(doc.packs) || !Array.isArray(doc.models)) throw new Error('catálogo dos móveis sem packs ou models');
  const packs = doc.packs as FurniturePack[];
  for (const p of packs) if (p.license !== 'CC0-1.0') throw new Error(`pacote ${p.id} com licença ${p.license}`);
  const ids = new Set<string>();
  for (const m of doc.models as FurnitureModel[]) {
    if (!packs.some((p) => p.id === m.pack)) throw new Error(`${m.id}: pacote desconhecido`);
    if (m.kind !== 'furniture' && m.kind !== 'wall-decor') throw new Error(`${m.id}: tipo ${String(m.kind)}`);
    if (!Array.isArray(m.size) || m.size.length !== 3 || m.size.some((v) => !(v > 0))) throw new Error(`${m.id}: tamanho inválido`);
    if (ids.has(m.id)) throw new Error(`${m.id}: repetido`);
    ids.add(m.id);
  }
  return { packs, models: doc.models as FurnitureModel[] };
}

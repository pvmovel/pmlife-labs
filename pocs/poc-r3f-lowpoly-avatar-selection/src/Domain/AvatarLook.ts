// Domain: a escolha do avatar (US65). TypeScript puro: o catálogo de personagens, as paletas fechadas de cor, a escolha
// que viaja como um texto curto (como o servidor guardaria na coluna `people.avatar`), a lista liberada pela
// instituição (o gancho da US91) e a animação pelo movimento.

/** As partes que aceitam cor, na ordem do shader (_PART 1, 2 e 3). */
export const PARTS = ['skin', 'top', 'bottom'] as const;
export type Part = (typeof PARTS)[number];

/** Um personagem do catálogo (gerado pelo script de preparo). */
export interface AvatarModel {
  /** `pacote:personagem`, ex.: `kenney:female-a`. */
  readonly id: string;
  readonly pack: string;
  readonly file: string;
  /** A paleta do pacote (a textura dividida entre os personagens). */
  readonly map: string | null;
  readonly emissive?: string;
  /** Altura na pose de ligação, na unidade do arquivo (a cena escala todos para a mesma altura). */
  readonly height: number;
  readonly minY: number;
  readonly clips: readonly string[];
  /** As partes que aceitam cor neste personagem (o robô, por exemplo, não tem pele). */
  readonly parts: readonly Part[];
  /** O brilho médio de cada parte na textura: o shader troca a cor e mantém o sombreado. */
  readonly meanLuma: Readonly<Record<Part, number>>;
  readonly draws: number;
  readonly triangles: number;
}

export interface AvatarPack {
  readonly id: string;
  readonly author: string;
  readonly title: string;
  readonly url: string;
  readonly license: string;
  /** Como ampliar a textura: `nearest` nas paletas de cor chapada, `linear` no atlas em degradê. */
  readonly filter: 'nearest' | 'linear';
}

export interface AvatarCatalog {
  readonly packs: readonly AvatarPack[];
  readonly models: readonly AvatarModel[];
  /** O personagem de quem ainda não escolheu (e o de quem escolheu algo que não vale mais). */
  readonly defaultModel: string;
  /** As cores permitidas: o servidor valida o índice, e o visual fica harmônico. */
  readonly palettes: Readonly<{ skin: readonly string[]; clothes: readonly string[] }>;
}

/** A escolha: o personagem e, para cada parte, o índice na paleta (ou `null`: a cor original do personagem). */
export interface AvatarLook {
  readonly model: string;
  readonly skin: number | null;
  readonly top: number | null;
  readonly bottom: number | null;
}

/** O tamanho máximo do texto da escolha (a coluna `VARCHAR(60)`). */
export const LOOK_MAX = 60;

export function paletteOf(catalog: AvatarCatalog, part: Part): readonly string[] {
  return part === 'skin' ? catalog.palettes.skin : catalog.palettes.clothes;
}

export function defaultLook(catalog: AvatarCatalog): AvatarLook {
  return { model: catalog.defaultModel, skin: null, top: null, bottom: null };
}

/**
 * O catálogo, conferido ao abrir: o padrão existe, os ids não se repetem, todo personagem tem os clipes de parado,
 * andando e correndo, e cada pacote existe.
 */
export function toCatalog(generated: { packs: readonly AvatarPack[]; models: readonly AvatarModel[] }, extra: { defaultModel: string; palettes: AvatarCatalog['palettes'] }): AvatarCatalog {
  const ids = new Set<string>();
  const packs = new Set(generated.packs.map((p) => p.id));
  for (const m of generated.models) {
    if (ids.has(m.id)) throw new Error(`personagem repetido: ${m.id}`);
    ids.add(m.id);
    if (!packs.has(m.pack)) throw new Error(`${m.id}: pacote desconhecido`);
    for (const c of ['idle', 'walk', 'run']) if (!m.clips.includes(c)) throw new Error(`${m.id}: falta o clipe ${c}`);
  }
  if (!ids.has(extra.defaultModel)) throw new Error(`o personagem padrão ${extra.defaultModel} não está no catálogo`);
  return { packs: generated.packs, models: generated.models, ...extra };
}

/**
 * Os personagens que o aluno pode escolher.
 *
 * @remarks
 * O gancho da US91: sem a lista da instituição (`undefined`), todos estão liberados. A lista pode ter pacotes inteiros
 * (`kenney`) ou personagens (`kaykit:mage`). O padrão da plataforma fica sempre liberado, para ninguém ficar sem avatar.
 */
export function availableModels(catalog: AvatarCatalog, enabled?: readonly string[]): readonly AvatarModel[] {
  if (!enabled) return catalog.models;
  const set = new Set(enabled);
  return catalog.models.filter((m) => m.id === catalog.defaultModel || set.has(m.pack) || set.has(m.id));
}

/** A escolha como viaja: `pacote:personagem|pele|cima|baixo`, com o campo vazio para a cor original. */
export function encodeLook(look: AvatarLook): string {
  const n = (v: number | null) => (v === null ? '' : String(v));
  return `${look.model}|${n(look.skin)}|${n(look.top)}|${n(look.bottom)}`;
}

export type LookProblem = 'LOOK_FORMAT' | 'MODEL_UNKNOWN' | 'MODEL_NOT_ENABLED' | 'COLOR_OUT_OF_PALETTE' | 'PART_NOT_COLORABLE';

/** Lê o texto da escolha. Só confere o formato; as regras do catálogo ficam em `lookProblems`. */
export function decodeLook(code: unknown): AvatarLook | null {
  if (typeof code !== 'string' || code.length > LOOK_MAX) return null;
  const m = /^([a-z0-9-]+:[a-z0-9-]+)\|(\d{0,2})\|(\d{0,2})\|(\d{0,2})$/.exec(code);
  if (!m) return null;
  const n = (s: string) => (s === '' ? null : Number(s));
  return { model: m[1], skin: n(m[2]), top: n(m[3]), bottom: n(m[4]) };
}

/** O que está errado numa escolha (vazio quando vale): o mesmo que o servidor responderia ao salvar. */
export function lookProblems(catalog: AvatarCatalog, look: AvatarLook, enabled?: readonly string[]): LookProblem[] {
  const model = catalog.models.find((m) => m.id === look.model);
  if (!model) return ['MODEL_UNKNOWN'];
  const problems: LookProblem[] = [];
  if (!availableModels(catalog, enabled).includes(model)) problems.push('MODEL_NOT_ENABLED');
  for (const part of PARTS) {
    const v = look[part];
    if (v === null) continue;
    if (!model.parts.includes(part)) problems.push('PART_NOT_COLORABLE');
    else if (!Number.isInteger(v) || v < 0 || v >= paletteOf(catalog, part).length) problems.push('COLOR_OUT_OF_PALETTE');
  }
  return [...new Set(problems)];
}

/**
 * A escolha que a cena desenha.
 *
 * @remarks
 * Nunca falha: um texto quebrado vira o padrão; um personagem que não existe mais, ou que a instituição tirou da lista,
 * vira o personagem padrão **com as mesmas cores** (o aluno continua reconhecível); uma cor fora da paleta, ou numa
 * parte que o personagem não tem, volta à cor original.
 */
export function resolveLook(catalog: AvatarCatalog, code: unknown, enabled?: readonly string[]): AvatarLook {
  const look = decodeLook(code);
  if (!look) return defaultLook(catalog);
  const allowed = availableModels(catalog, enabled);
  const model = allowed.find((m) => m.id === look.model) ?? catalog.models.find((m) => m.id === catalog.defaultModel)!;
  const color = (part: Part) => {
    const v = look[part];
    return v !== null && model.parts.includes(part) && v < paletteOf(catalog, part).length ? v : null;
  };
  return { model: model.id, skin: color('skin'), top: color('top'), bottom: color('bottom') };
}

/** A escolha sem as cores das partes que o personagem não tem (a janela guarda as cores ao trocar de personagem). */
export function fitLook(catalog: AvatarCatalog, look: AvatarLook): AvatarLook {
  const model = catalog.models.find((m) => m.id === look.model);
  if (!model) return look;
  const keep = (part: Part) => (model.parts.includes(part) ? look[part] : null);
  return { ...look, skin: keep('skin'), top: keep('top'), bottom: keep('bottom') };
}

/** O próximo personagem da lista liberada (as setas da janela), dando a volta. */
export function cycleModel(catalog: AvatarCatalog, look: AvatarLook, step: 1 | -1, enabled?: readonly string[]): AvatarLook {
  const list = availableModels(catalog, enabled);
  const i = Math.max(0, list.findIndex((m) => m.id === look.model));
  const next = list[(i + step + list.length) % list.length];
  // As cores ficam; a de uma parte que o personagem novo não tem é ignorada na hora de desenhar (resolveLook).
  return { ...look, model: next.id };
}

/** A próxima cor de uma parte: original ➔ cada cor da paleta ➔ original. */
export function cycleColor(catalog: AvatarCatalog, look: AvatarLook, part: Part, step: 1 | -1): AvatarLook {
  const size = paletteOf(catalog, part).length;
  const cur = look[part] === null ? -1 : look[part]!;
  const next = ((cur + 1 + step + size + 1) % (size + 1)) - 1;
  return { ...look, [part]: next < 0 ? null : next };
}

export type Motion = 'idle' | 'walk' | 'run';

/** A animação pela velocidade (m/s, já na escala do avatar): parado, andando ou correndo. */
export function motionFor(speed: number, runFrom = 3): Motion {
  if (speed < 0.15) return 'idle';
  return speed < runFrom ? 'walk' : 'run';
}

// Domain: o catálogo de personagens e a escolha do avatar, como na PoC da US65 (o produto já tem isto em
// src/Domain/Services/AvatarLook.ts). TypeScript puro. A diferença da US91: a lista liberada e o personagem padrão vêm
// da instituição (InstitutionAvatars), e quem cai fora da lista vai para o padrão DELA, não o da plataforma.
import { availableModels, defaultModelOf, type AvatarSettings } from './InstitutionAvatars';

/** As partes que aceitam cor, na ordem do shader. */
export const PARTS = ['skin', 'top', 'bottom'] as const;
export type Part = (typeof PARTS)[number];

/** Um personagem do catálogo da plataforma (gerado pelo script de preparo da US65). */
export interface AvatarModel {
  /** `pacote:personagem`, ex.: `kenney:female-a`. */
  readonly id: string;
  readonly pack: string;
  readonly file: string;
  /** A paleta do pacote (a textura dividida entre os personagens). */
  readonly map: string | null;
  readonly emissive?: string;
  /** Altura na pose de ligação, na unidade do arquivo (a miniatura escala todos para a mesma altura). */
  readonly height: number;
  readonly minY: number;
  readonly clips: readonly string[];
  readonly parts: readonly Part[];
}

export interface AvatarPack {
  readonly id: string;
  readonly author: string;
  readonly title: string;
  readonly license: string;
  /** Como ampliar a textura: `nearest` nas paletas de cor chapada, `linear` no atlas em degradê. */
  readonly filter: 'nearest' | 'linear';
}

export interface AvatarCatalog {
  readonly packs: readonly AvatarPack[];
  readonly models: readonly AvatarModel[];
  /** O padrão da plataforma: vale para a instituição que não escolheu o dela. */
  readonly defaultModel: string;
  readonly palettes: Readonly<{ skin: readonly string[]; clothes: readonly string[] }>;
}

/** A escolha: o personagem e, para cada parte, o índice na paleta (ou `null`: a cor original). */
export interface AvatarLook {
  readonly model: string;
  readonly skin: number | null;
  readonly top: number | null;
  readonly bottom: number | null;
}

/** O tamanho máximo do texto da escolha (a coluna `people.avatar`, `VARCHAR(60)`). */
export const LOOK_MAX = 60;

export function paletteOf(catalog: AvatarCatalog, part: Part): readonly string[] {
  return part === 'skin' ? catalog.palettes.skin : catalog.palettes.clothes;
}

/** O catálogo conferido ao abrir: ids únicos, pacotes conhecidos e o padrão da plataforma existente. */
export function toCatalog(generated: { packs: readonly AvatarPack[]; models: readonly AvatarModel[] }, extra: { defaultModel: string; palettes: AvatarCatalog['palettes'] }): AvatarCatalog {
  const ids = new Set<string>();
  const packs = new Set(generated.packs.map((p) => p.id));
  for (const m of generated.models) {
    if (ids.has(m.id)) throw new Error(`personagem repetido: ${m.id}`);
    ids.add(m.id);
    if (!packs.has(m.pack)) throw new Error(`${m.id}: pacote desconhecido`);
  }
  if (!ids.has(extra.defaultModel)) throw new Error(`o personagem padrão ${extra.defaultModel} não está no catálogo`);
  return { packs: generated.packs, models: generated.models, ...extra };
}

/** A escolha como viaja: `pacote:personagem|pele|cima|baixo`, com o campo vazio para a cor original. */
export function encodeLook(look: AvatarLook): string {
  const n = (v: number | null) => (v === null ? '' : String(v));
  return `${look.model}|${n(look.skin)}|${n(look.top)}|${n(look.bottom)}`;
}

/** Lê o texto da escolha. Só confere o formato. */
export function decodeLook(code: unknown): AvatarLook | null {
  if (typeof code !== 'string' || code.length > LOOK_MAX) return null;
  const m = /^([a-z0-9-]+:[a-z0-9-]+)\|(\d{0,2})\|(\d{0,2})\|(\d{0,2})$/.exec(code);
  if (!m) return null;
  const n = (s: string) => (s === '' ? null : Number(s));
  return { model: m[1], skin: n(m[2]), top: n(m[3]), bottom: n(m[4]) };
}

export type LookProblem = 'LOOK_FORMAT' | 'MODEL_UNKNOWN' | 'MODEL_NOT_ENABLED' | 'COLOR_OUT_OF_PALETTE' | 'PART_NOT_COLORABLE';

/** O que o servidor responderia ao aluno que tenta salvar esta escolha (vazio quando vale). */
export function lookProblems(catalog: AvatarCatalog, code: unknown, settings?: AvatarSettings | null): LookProblem[] {
  const look = decodeLook(code);
  if (!look) return ['LOOK_FORMAT'];
  const model = catalog.models.find((m) => m.id === look.model);
  if (!model) return ['MODEL_UNKNOWN'];
  const problems: LookProblem[] = [];
  if (!availableModels(catalog, settings).includes(model)) problems.push('MODEL_NOT_ENABLED');
  for (const part of PARTS) {
    const v = look[part];
    if (v === null) continue;
    if (!model.parts.includes(part)) problems.push('PART_NOT_COLORABLE');
    else if (!Number.isInteger(v) || v < 0 || v >= paletteOf(catalog, part).length) problems.push('COLOR_OUT_OF_PALETTE');
  }
  return [...new Set(problems)];
}

/**
 * A escolha que a cena desenha. Nunca falha.
 *
 * @remarks
 * Um texto quebrado vira o padrão da instituição, sem cores. Um personagem que a instituição tirou da lista (ou que
 * saiu do catálogo) vira o padrão da instituição **com as mesmas cores**: o aluno continua reconhecível. Uma cor fora
 * da paleta, ou numa parte que o personagem não tem, volta à cor original.
 */
export function resolveLook(catalog: AvatarCatalog, code: unknown, settings?: AvatarSettings | null): AvatarLook {
  const fallback = defaultModelOf(catalog, settings);
  const look = decodeLook(code);
  if (!look) return { model: fallback, skin: null, top: null, bottom: null };
  const allowed = availableModels(catalog, settings);
  const model = allowed.find((m) => m.id === look.model) ?? catalog.models.find((m) => m.id === fallback)!;
  const color = (part: Part) => {
    const v = look[part];
    return v !== null && model.parts.includes(part) && v < paletteOf(catalog, part).length ? v : null;
  };
  return { model: model.id, skin: color('skin'), top: color('top'), bottom: color('bottom') };
}

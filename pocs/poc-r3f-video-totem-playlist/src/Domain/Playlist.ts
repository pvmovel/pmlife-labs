// Domain: os vídeos de um totem (US120). O totem guarda um destes três campos, nunca dois:
// - `videoId`: o formato antigo (US38), sempre YouTube;
// - `video`: um vídeo de qualquer plataforma aceita (US46);
// - `videos`: a lista, de 2 a 10 itens, cada um com o título (uma chave de texto, nos dois idiomas) e o vídeo.
// O totem de um vídeo só continua igual: nada precisa ser convertido. A lista nunca tem 1 item: com um vídeo, o editor
// grava `video`, e a sala abre o player direto. Os códigos dos problemas são os do validador do documento do produto,
// com o caminho do campo (o mesmo formato JSON Pointer), para os dois validadores (TS e PHP) darem o mesmo veredito.
// TypeScript puro.
import { videoRefProblem, YOUTUBE_ID, type VideoRef } from './VideoSource';

/** Os idiomas do documento: todo texto existe nos dois. */
export const LOCALES = ['pt-BR', 'en-US'] as const;
/** Um idioma do documento. */
export type Locale = (typeof LOCALES)[number];
/** Os textos do documento, por idioma (a chave e o texto). */
export type Texts = Readonly<Record<Locale, Readonly<Record<string, string>>>>;

/** Um vídeo da lista do totem. */
export interface PlaylistItem {
  /** A chave do título do vídeo (nos textos do documento, nos dois idiomas). */
  readonly titleKey: string;
  /** O vídeo: a plataforma e os IDs, nunca o link colado. */
  readonly video: VideoRef;
}

/** Os campos de vídeo de um totem (só um deles existe). */
export interface TotemVideoFields {
  readonly videoId?: string;
  readonly video?: VideoRef;
  readonly videos?: readonly PlaylistItem[];
}

/** O menor e o maior tamanho da lista: o menu escolhe pelos números de 1 a 9 e pelo 0 (o 10º). */
export const MIN_VIDEOS = 2;
export const MAX_VIDEOS = 10;
/** Os campos de vídeo do totem, na ordem do par exclusivo do registro de tipos. */
export const VIDEO_FIELDS = ['video', 'videoId', 'videos'] as const;
const TEXT_KEY = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;

/** Um problema do totem: o código estável e o caminho do campo. */
export interface FieldProblem {
  readonly code: string;
  readonly path: string;
}

/**
 * Confere os campos de vídeo de um totem, como o validador do documento.
 *
 * @param totem - O totem como veio do documento.
 * @param at - O caminho do totem (por exemplo `/totems/0`).
 * @param texts - Os textos do documento: todo título precisa existir nos dois idiomas.
 * @returns Os problemas (vazio: o totem está certo).
 */
export function totemVideoProblems(totem: Readonly<Record<string, unknown>>, at: string, texts: Texts): FieldProblem[] {
  const present = VIDEO_FIELDS.filter((f) => f in totem);
  if (present.length > 1) return [{ code: 'VIDEO_BOTH', path: at }];
  if (present.length === 0) return [{ code: 'FIELD_REQUIRED', path: `${at}/video` }];
  const field = present[0];
  const v = totem[field];
  if (field === 'videoId') return typeof v === 'string' && YOUTUBE_ID.test(v) ? [] : [{ code: 'VIDEO_ID_INVALID', path: `${at}/videoId` }];
  if (field === 'video') return refProblems(v, `${at}/video`);
  return listProblems(v, `${at}/videos`, texts);
}

function refProblems(v: unknown, at: string): FieldProblem[] {
  const code = videoRefProblem(v);
  if (code === null) return [];
  return [{ code, path: code === 'VIDEO_PROVIDER_UNKNOWN' ? `${at}/provider` : at }];
}

function listProblems(v: unknown, at: string, texts: Texts): FieldProblem[] {
  if (!Array.isArray(v)) return [{ code: 'FIELD_TYPE', path: at }];
  if (v.length < MIN_VIDEOS) return [{ code: 'VIDEOS_TOO_FEW', path: at }];
  if (v.length > MAX_VIDEOS) return [{ code: 'TOO_MANY', path: at }];
  return v.flatMap((item: unknown, i): FieldProblem[] => {
    const p = `${at}/${i}`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return [{ code: 'FIELD_TYPE', path: p }];
    const o = item as Record<string, unknown>;
    const out: FieldProblem[] = [];
    const extra = Object.keys(o).find((k) => k !== 'titleKey' && k !== 'video');
    if (extra !== undefined) out.push({ code: 'FIELD_NOT_ALLOWED', path: `${p}/${extra}` });
    if (!('titleKey' in o)) out.push({ code: 'FIELD_REQUIRED', path: `${p}/titleKey` });
    else if (typeof o.titleKey !== 'string') out.push({ code: 'FIELD_TYPE', path: `${p}/titleKey` });
    else if (!TEXT_KEY.test(o.titleKey)) out.push({ code: 'TEXT_KEY_INVALID', path: `${p}/titleKey` });
    else if (LOCALES.some((l) => !texts[l][o.titleKey as string]?.trim())) out.push({ code: 'TEXT_KEY_MISSING', path: `${p}/titleKey` });
    if (!('video' in o)) out.push({ code: 'FIELD_REQUIRED', path: `${p}/video` });
    else out.push(...refProblems(o.video, `${p}/video`));
    return out;
  });
}

/** Um vídeo que o aluno pode escolher: o título e o vídeo. */
export interface VideoChoice {
  readonly titleKey: string;
  readonly video: VideoRef;
}

/**
 * Os vídeos do totem, na ordem do menu. O totem de um vídeo dá uma escolha só, com o título do próprio totem.
 *
 * @param totem - Um totem já conferido.
 * @param totemTitleKey - O título do totem (o do vídeo único).
 */
export function totemChoices(totem: TotemVideoFields, totemTitleKey: string): VideoChoice[] {
  if (totem.videos) return totem.videos.map((v) => ({ titleKey: v.titleKey, video: v.video }));
  const video: VideoRef | undefined = totem.video ?? (totem.videoId ? { provider: 'youtube', id: totem.videoId } : undefined);
  return video ? [{ titleKey: totemTitleKey, video }] : [];
}

/**
 * Os campos de vídeo que o editor grava para a lista que o autor montou: com 2 ou mais vídeos, `videos`; com 1, só o
 * `video` (o totem de sempre, e o título do vídeo vira o do totem pelo editor). A lista vazia não grava nada.
 */
export function videoFieldsOf(items: readonly PlaylistItem[]): TotemVideoFields | null {
  if (items.length === 0) return null;
  if (items.length === 1) return { video: items[0].video };
  return { videos: items.map((i) => ({ titleKey: i.titleKey, video: i.video })) };
}

/** A lista com o item `from` levado para a posição `to` (o "subir" e o "descer" do editor). Fora da lista, nada muda. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return [...list];
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/**
 * A tecla que escolhe cada vídeo do menu: 1 a 9, e o 0 para o 10º (a mesma regra da lista pelo teclado dos Portais).
 *
 * @returns A posição na lista, ou `null` se a tecla não escolhe nada.
 */
export function indexOfDigit(digit: string, count: number): number | null {
  if (!/^[0-9]$/.test(digit)) return null;
  const i = digit === '0' ? 9 : Number(digit) - 1;
  return i < count ? i : null;
}

/** O número que o menu mostra para a posição (1 a 9, e 0 no 10º). */
export const digitOf = (index: number): string => (index === 9 ? '0' : String(index + 1));

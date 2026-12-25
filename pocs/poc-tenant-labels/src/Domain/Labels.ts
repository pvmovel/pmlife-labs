// Domain: os nomes que a instituição dá ao curso e à fase (US97). Eles ficam no documento da sede, no campo opcional
// `labels`, com os textos nos dois idiomas, como todo texto do documento. Os textos da interface trazem marcadores
// (`{@course}`, `{@Phases}`, `{@course:do|da}`), e `applyLabels` os troca pelos nomes, com a concordância do português
// pelo gênero do nome. TypeScript puro: nada de React.

/** Os idiomas de todo documento. */
export const LOCALES = ['pt-BR', 'en-US'] as const;
export type Locale = (typeof LOCALES)[number];

/** Os textos do documento, por idioma (a chave e o texto). */
export type DocumentTexts = Readonly<Record<Locale, Readonly<Record<string, string>>>>;

/** Os níveis que a instituição pode renomear hoje. Área, período e disciplina entram com o Programa (US73). */
export const LABEL_ROLES = ['course', 'phase'] as const;
export type LabelRole = (typeof LABEL_ROLES)[number];

/** O gênero gramatical do nome em português: "m" (o curso, o bloco) ou "f" (a fase, a disciplina). */
export type Gender = 'm' | 'f';

/** Como o documento descreve o nome de um nível: as chaves do singular e do plural e o gênero. */
export interface LabelSpec {
  readonly oneKey: string;
  readonly otherKey: string;
  readonly gender: Gender;
}

/** O campo `labels` do documento da sede: os níveis que a instituição renomeou. */
export type LabelsField = Readonly<Partial<Record<LabelRole, LabelSpec>>>;

/** O nome de um nível num idioma, pronto para a tela. */
export interface Label {
  readonly one: string;
  readonly other: string;
  readonly gender: Gender;
}

/** Os nomes de todos os níveis num idioma. */
export type ResolvedLabels = Readonly<Record<LabelRole, Label>>;

/** Um nome tem no máximo 24 caracteres, para caber nos títulos dos Portais e nos botões. */
export const MAX_LABEL_LENGTH = 24;

/** Um problema do campo `labels`: o código estável e o caminho do campo (JSON Pointer). */
export interface LabelProblem {
  readonly code: string;
  readonly path: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const SPEC_FIELDS = ['oneKey', 'otherKey', 'gender'];

/**
 * O que impede o campo `labels` de ser publicado, com o caminho:
 * - `FIELD_TYPE`: o campo, ou o nível, que não é um objeto, e a chave que não é texto;
 * - `LABEL_ROLE_UNKNOWN`: o nível que não é `course` nem `phase`;
 * - `FIELD_REQUIRED`: a chave do singular, a do plural ou o gênero que faltam;
 * - `FIELD_NOT_ALLOWED`: um campo a mais no nível;
 * - `LABEL_GENDER_INVALID`: o gênero que não é "m" nem "f";
 * - `TEXT_KEY_MISSING`: o nome que falta (ou está em branco) num idioma;
 * - `LABEL_TOO_LONG`: o nome com mais de {@link MAX_LABEL_LENGTH} caracteres.
 */
export function labelProblems(labels: unknown, texts: DocumentTexts): LabelProblem[] {
  if (labels === undefined) return [];
  if (!isObject(labels)) return [{ code: 'FIELD_TYPE', path: '/labels' }];
  const out: LabelProblem[] = [];
  for (const [role, spec] of Object.entries(labels)) {
    const at = `/labels/${role}`;
    if (!(LABEL_ROLES as readonly string[]).includes(role)) {
      out.push({ code: 'LABEL_ROLE_UNKNOWN', path: at });
      continue;
    }
    if (!isObject(spec)) {
      out.push({ code: 'FIELD_TYPE', path: at });
      continue;
    }
    for (const field of Object.keys(spec)) if (!SPEC_FIELDS.includes(field)) out.push({ code: 'FIELD_NOT_ALLOWED', path: `${at}/${field}` });
    for (const field of ['oneKey', 'otherKey'] as const) {
      const key = spec[field];
      if (key === undefined) out.push({ code: 'FIELD_REQUIRED', path: `${at}/${field}` });
      else if (typeof key !== 'string') out.push({ code: 'FIELD_TYPE', path: `${at}/${field}` });
      else
        for (const locale of LOCALES) {
          const text = texts[locale]?.[key]?.trim();
          if (!text) out.push({ code: 'TEXT_KEY_MISSING', path: `/texts/${locale}/${key}` });
          else if (text.length > MAX_LABEL_LENGTH) out.push({ code: 'LABEL_TOO_LONG', path: `/texts/${locale}/${key}` });
        }
    }
    if (spec.gender === undefined) out.push({ code: 'FIELD_REQUIRED', path: `${at}/gender` });
    else if (spec.gender !== 'm' && spec.gender !== 'f') out.push({ code: 'LABEL_GENDER_INVALID', path: `${at}/gender` });
  }
  return out;
}

/**
 * Os nomes de um idioma: os que a sede define e, no que ela não define, os padrão (os do i18n). O documento chega aqui
 * já validado; um nome que falte mesmo assim cai no padrão, e a tela nunca mostra uma chave.
 */
export function resolveLabels(labels: LabelsField | undefined, texts: Readonly<Record<string, string>> | undefined, defaults: ResolvedLabels): ResolvedLabels {
  const pick = (role: LabelRole): Label => {
    const spec = labels?.[role];
    const one = spec && texts?.[spec.oneKey]?.trim();
    const other = spec && texts?.[spec.otherKey]?.trim();
    return spec && one && other ? { one, other, gender: spec.gender } : defaults[role];
  };
  return { course: pick('course'), phase: pick('phase') };
}

/** Os nomes que um marcador pode ter: o nível no singular ou no plural, com ou sem a primeira letra maiúscula. */
const NAMES: Readonly<Record<string, { role: LabelRole; plural: boolean }>> = {
  course: { role: 'course', plural: false },
  courses: { role: 'course', plural: true },
  phase: { role: 'phase', plural: false },
  phases: { role: 'phase', plural: true },
};

/** Um marcador: `{@nome}` ou `{@nome:forma do masculino|forma do feminino}`. */
const TOKEN = /\{@([A-Za-z]+)(?::([^{}|]*)\|([^{}|]*))?\}/g;

const capitalize = (s: string) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);

/**
 * Troca os marcadores pelos nomes:
 * - `{@course}` e `{@courses}`: o nome no singular e no plural, como a instituição escreveu (em minúsculas);
 * - `{@Course}` e `{@Courses}`: o mesmo, com a primeira letra maiúscula (o começo da frase e os títulos);
 * - `{@course:do|da}`: a forma que concorda com o gênero do nome, a primeira para "m" e a segunda para "f".
 *
 * Um marcador desconhecido ou malformado fica como está, e o teste dos textos falha ({@link tokenProblems}).
 */
export function applyLabels(text: string, labels: ResolvedLabels): string {
  return text.replace(TOKEN, (match, name: string, masc?: string, fem?: string) => {
    const entry = NAMES[name.toLowerCase()];
    if (!entry) return match;
    const label = labels[entry.role];
    if (masc !== undefined && fem !== undefined) return label.gender === 'm' ? masc : fem;
    const word = entry.plural ? label.other : label.one;
    return name[0] === name[0].toUpperCase() ? capitalize(word) : word;
  });
}

/** Os marcadores de um texto que `applyLabels` não sabe trocar (o nome desconhecido, o `|` que falta, a chave aberta). */
export function tokenProblems(text: string): string[] {
  const bad: string[] = [];
  const valid = new Set<number>();
  for (const m of text.matchAll(TOKEN)) {
    if (NAMES[m[1].toLowerCase()]) valid.add(m.index);
    else bad.push(m[0]);
  }
  for (const m of text.matchAll(/\{@/g)) if (!valid.has(m.index) && !bad.some((b) => text.startsWith(b, m.index))) bad.push(text.slice(m.index, m.index + 24));
  return bad;
}

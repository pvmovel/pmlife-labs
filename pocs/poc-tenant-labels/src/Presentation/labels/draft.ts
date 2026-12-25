// O rascunho do editor dos nomes (US97): os quatro nomes (singular e plural, em pt e en) e o gênero de cada nível, e a
// ida e a volta para o documento da sede. Um nível com os quatro nomes em branco fica fora do campo `labels` e usa o
// padrão; um nível com parte deles em branco vai para o documento, e o validador aponta o que falta.
import { LABEL_ROLES, type DocumentTexts, type Gender, type LabelRole, type LabelsField } from '../../Domain/Labels';
import type { HeadquartersLabelsDoc } from './DocumentTenantLabels';

export interface RoleDraft {
  readonly ptOne: string;
  readonly ptOther: string;
  readonly enOne: string;
  readonly enOther: string;
  readonly gender: Gender;
}

export type Draft = Readonly<Record<LabelRole, RoleDraft>>;
export type DraftField = Exclude<keyof RoleDraft, 'gender'>;
export const DRAFT_FIELDS: readonly DraftField[] = ['ptOne', 'ptOther', 'enOne', 'enOther'];

/** As chaves dos textos de cada nome, como o editor do produto as escreve. */
export const keyOf = (role: LabelRole, field: DraftField) => `labels.${role}.${field.endsWith('One') ? 'one' : 'other'}`;
const localeOf = (field: DraftField) => (field.startsWith('pt') ? 'pt-BR' : 'en-US');

const BLANK_GENDER: Readonly<Record<LabelRole, Gender>> = { course: 'm', phase: 'f' };

/** O rascunho de um documento: os nomes que ele define e, nos níveis que não define, os campos em branco. */
export function draftOf(doc: HeadquartersLabelsDoc): Draft {
  const role = (r: LabelRole): RoleDraft => {
    const spec = doc.labels?.[r];
    const text = (locale: 'pt-BR' | 'en-US', key?: string) => (key ? (doc.texts[locale][key] ?? '') : '');
    return {
      ptOne: text('pt-BR', spec?.oneKey),
      ptOther: text('pt-BR', spec?.otherKey),
      enOne: text('en-US', spec?.oneKey),
      enOther: text('en-US', spec?.otherKey),
      gender: spec?.gender ?? BLANK_GENDER[r],
    };
  };
  return { course: role('course'), phase: role('phase') };
}

/** O documento do rascunho: o campo `labels` só com os níveis que têm algum nome, e os textos nos dois idiomas. */
export function docOf(draft: Draft): HeadquartersLabelsDoc {
  const labels: Partial<Record<LabelRole, LabelsField[LabelRole]>> = {};
  const texts: Record<'pt-BR' | 'en-US', Record<string, string>> = { 'pt-BR': {}, 'en-US': {} };
  for (const role of LABEL_ROLES) {
    const d = draft[role];
    if (DRAFT_FIELDS.every((f) => d[f].trim() === '')) continue;
    labels[role] = { oneKey: keyOf(role, 'ptOne'), otherKey: keyOf(role, 'ptOther'), gender: d.gender };
    for (const f of DRAFT_FIELDS) if (d[f] !== '') texts[localeOf(f)][keyOf(role, f)] = d[f];
  }
  return Object.keys(labels).length > 0 ? { labels, texts: texts as DocumentTexts } : { texts: texts as DocumentTexts };
}

/** O caminho do problema que cai num campo do editor (o nome num idioma, ou o gênero). */
export function pathOf(role: LabelRole, field: DraftField | 'gender'): string {
  return field === 'gender' ? `/labels/${role}/gender` : `/texts/${localeOf(field)}/${keyOf(role, field)}`;
}

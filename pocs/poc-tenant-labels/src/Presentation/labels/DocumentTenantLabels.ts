// O adapter da porta dos nomes (US97): lê o campo `labels` de um documento da sede e completa com os nomes padrão do
// i18n. No produto, ele recebe a sede publicada da instituição.
import { resolveLabels, type DocumentTexts, type LabelsField, type Locale, type ResolvedLabels } from '../../Domain/Labels';
import type { TenantLabelsPort } from '../../Domain/TenantLabelsPort';
import { DEFAULT_LABELS } from '../i18n/messages';

/** O pedaço do documento da sede que os nomes usam. */
export interface HeadquartersLabelsDoc {
  readonly labels?: LabelsField;
  readonly texts: DocumentTexts;
}

export class DocumentTenantLabels implements TenantLabelsPort {
  constructor(private readonly doc: HeadquartersLabelsDoc) {}

  labels(locale: Locale): ResolvedLabels {
    return resolveLabels(this.doc.labels, this.doc.texts[locale], DEFAULT_LABELS[locale]);
  }
}

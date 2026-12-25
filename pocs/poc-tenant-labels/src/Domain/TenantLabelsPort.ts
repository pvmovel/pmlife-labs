// Domain: a porta dos nomes da instituição (US97). A tela pede os nomes de um idioma e não sabe de onde vêm: no
// produto, do documento da sede publicado pela instituição; aqui, do modelo escolhido ou do rascunho do editor.
import type { Locale, ResolvedLabels } from './Labels';

export interface TenantLabelsPort {
  /** Os nomes do curso e da fase no idioma, já com os padrão no que a instituição não definiu. */
  labels(locale: Locale): ResolvedLabels;
}

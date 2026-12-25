// Os textos da interface nos dois idiomas, com os marcadores dos nomes (`{@course}`), e a busca por caminho com a
// interpolação de `{param}`: a mesma do produto, mais a troca dos marcadores pelos nomes da instituição.
import enUS from '../../Content/Locales/en-US.json';
import ptBR from '../../Content/Locales/pt-BR.json';
import { applyLabels, type Locale, type ResolvedLabels } from '../../Domain/Labels';

export const MESSAGES: Readonly<Record<Locale, unknown>> = { 'pt-BR': ptBR, 'en-US': enUS };
export const DEFAULT_LABELS: Readonly<Record<Locale, ResolvedLabels>> = { 'pt-BR': ptBR.labels as ResolvedLabels, 'en-US': enUS.labels as ResolvedLabels };

export type Params = Readonly<Record<string, string | number>>;

/** O texto da chave, com os nomes trocados e os parâmetros no lugar; sem a chave, a própria chave. */
export function translate(locale: Locale, key: string, labels: ResolvedLabels, params?: Params): string {
  let node: unknown = MESSAGES[locale];
  for (const part of key.split('.')) node = typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[part] : undefined;
  if (typeof node !== 'string') return key;
  const named = applyLabels(node, labels);
  return params ? named.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match)) : named;
}

/** As chaves de um grupo da amostra (os textos do aluno que dizem curso ou fase). */
export function sampleKeys(locale: Locale): Readonly<Record<string, readonly string[]>> {
  const sample = (MESSAGES[locale] as { sample: Record<string, Record<string, string>> }).sample;
  return Object.fromEntries(Object.entries(sample).map(([group, texts]) => [group, Object.keys(texts).map((k) => `sample.${group}.${k}`)]));
}

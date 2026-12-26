// Os textos nos dois idiomas, pela chave com pontos, com a troca de {param}. Sem a chave, a própria chave.
import enUS from '../Content/Locales/en-US.json';
import ptBR from '../Content/Locales/pt-BR.json';
import type { Locale } from '../Domain/Engagement';

const MESSAGES: Readonly<Record<Locale, unknown>> = { 'pt-BR': ptBR, 'en-US': enUS };

export type Params = Readonly<Record<string, string | number>>;
export type Translate = (key: string, params?: Params) => string;

export function translator(locale: Locale): Translate {
  return (key, params) => {
    let node: unknown = MESSAGES[locale];
    for (const part of key.split('.')) node = typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[part] : undefined;
    if (typeof node !== 'string') return key;
    return params ? node.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m)) : node;
  };
}

/** O número no formato do idioma (1.234 ou 1,234). */
export const formatNumber = (locale: Locale, n: number): string => new Intl.NumberFormat(locale).format(n);

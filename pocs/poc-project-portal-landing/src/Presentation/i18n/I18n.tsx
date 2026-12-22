// i18n tipado sem biblioteca (a técnica do spike-i18n-type-safe-react): a chave é conferida na compilação contra o
// dicionário em pt-BR, e o teste de paridade garante que o en-US tem as mesmas chaves.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import ptBR from '../../Content/Locales/pt-BR.json';
import enUS from '../../Content/Locales/en-US.json';

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export const MESSAGES = { 'pt-BR': ptBR, 'en-US': enUS } as const;
export type Language = keyof typeof MESSAGES;
export type MessageKey = Leaves<typeof ptBR>;
export type Params = Record<string, string | number>;

/** Lê a chave no idioma; chave dinâmica (por exemplo, o nome de um plano vindo do catálogo) cai no próprio texto da chave. */
export function translate(language: Language, key: string, params?: Params): string {
  let node: unknown = MESSAGES[language];
  for (const part of key.split('.')) node = typeof node === 'object' && node ? (node as Record<string, unknown>)[part] : undefined;
  if (typeof node !== 'string') return key;
  return params ? node.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m)) : node;
}

interface I18nValue {
  language: Language;
  setLanguage: (l: Language) => void;
  t: (key: MessageKey, params?: Params) => string;
  /** Para chaves montadas com um id do catálogo (`plans.${id}.name`), conferidas pelo teste de conteúdo. */
  tDynamic: (key: string, params?: Params) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children, initial = 'pt-BR' }: { children: ReactNode; initial?: Language }) {
  const [language, setLanguage] = useState<Language>(initial);
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = translate(language, 'meta.title');
    document.querySelector('meta[name=description]')?.setAttribute('content', translate(language, 'meta.description'));
  }, [language]);
  const value = useMemo<I18nValue>(
    () => ({
      language,
      setLanguage,
      t: (key, params) => translate(language, key, params),
      tDynamic: (key, params) => translate(language, key, params),
    }),
    [language],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n fora do I18nProvider');
  return value;
}

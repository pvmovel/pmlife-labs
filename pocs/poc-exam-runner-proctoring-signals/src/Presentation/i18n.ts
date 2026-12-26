// Os textos nos dois idiomas, pela chave, com a troca de {param}. Sem a chave, a própria chave.
import enUS from '../Content/Locales/en-US.json';
import ptBR from '../Content/Locales/pt-BR.json';

export type Locale = 'pt-BR' | 'en-US';
const MESSAGES: Readonly<Record<Locale, Readonly<Record<string, string>>>> = { 'pt-BR': ptBR, 'en-US': enUS };

export type Params = Readonly<Record<string, string | number>>;
export type Translate = (key: string, params?: Params) => string;

export function translator(locale: Locale): Translate {
  return (key, params) => {
    const text = MESSAGES[locale][key];
    if (text === undefined) return key;
    return params ? text.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m)) : text;
  };
}

/** O tempo como no relógio: 7:05 ou 1:02:03. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

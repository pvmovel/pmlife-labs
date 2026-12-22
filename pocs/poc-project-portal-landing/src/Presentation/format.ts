// A formatação fica na borda: o domínio só conhece centavos inteiros. O Intl divide por 100 só para mostrar.
import type { Language } from './i18n/I18n';

export function formatMoney(cents: number, language: Language): string {
  return new Intl.NumberFormat(language, { style: 'currency', currency: 'BRL', minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
}

export function formatPercent(bps: number, language: Language): string {
  return new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 2 }).format(bps / 10_000);
}

export function formatInteger(value: number, language: Language): string {
  return new Intl.NumberFormat(language).format(value);
}

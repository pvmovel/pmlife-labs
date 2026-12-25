// O provider dos nomes (US97): os componentes continuam pedindo `t('chave')`, e o provider troca os marcadores pelos
// nomes que a porta devolve para o idioma ativo. No produto, ele fica por cima do ContentTextsProvider.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Locale, ResolvedLabels } from '../../Domain/Labels';
import type { TenantLabelsPort } from '../../Domain/TenantLabelsPort';
import { translate, type Params } from '../i18n/messages';

interface LabelsValue {
  readonly locale: Locale;
  readonly labels: ResolvedLabels;
  readonly t: (key: string, params?: Params) => string;
}

const LabelsContext = createContext<LabelsValue | null>(null);

export function TenantLabelsProvider({ port, locale, children }: { port: TenantLabelsPort; locale: Locale; children: ReactNode }) {
  const value = useMemo<LabelsValue>(() => {
    const labels = port.labels(locale);
    return { locale, labels, t: (key, params) => translate(locale, key, labels, params) };
  }, [port, locale]);
  return <LabelsContext.Provider value={value}>{children}</LabelsContext.Provider>;
}

export function useLabels(): LabelsValue {
  const value = useContext(LabelsContext);
  if (!value) throw new Error('useLabels fora do TenantLabelsProvider');
  return value;
}

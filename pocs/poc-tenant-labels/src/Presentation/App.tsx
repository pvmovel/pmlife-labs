// A PoC dos nomes da instituição (US97). Os números 1 a 4 começam de um modelo (padrão, universidade, preparatório e
// corporativo), o L troca o idioma, e o editor muda os nomes ao vivo. A amostra usa o rascunho quando ele não tem
// problemas; com problemas, fica com os últimos nomes válidos. Tudo pelo teclado, e o clique e o toque também valem.
import { useEffect, useMemo, useState } from 'react';
import { labelProblems, type Locale } from '../Domain/Labels';
import { Editor } from './Editor';
import { Preview } from './Preview';
import { DocumentTenantLabels, type HeadquartersLabelsDoc } from './labels/DocumentTenantLabels';
import { docOf, draftOf, type Draft } from './labels/draft';
import { TenantLabelsProvider, useLabels } from './labels/TenantLabels';
import { MODELS, type Model } from './models';

const capitalize = (s: string) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export function App() {
  const [locale, setLocale] = useState<Locale>('pt-BR');
  const [model, setModel] = useState<Model['id']>('default');
  const [edited, setEdited] = useState(false);
  /** Muda a cada "Começar de um modelo": o editor recomeça (o seletor volta ao modelo), mas nunca enquanto se digita. */
  const [round, setRound] = useState(0);
  const [draft, setDraft] = useState<Draft>(() => draftOf(MODELS[0].doc));
  const doc = useMemo(() => docOf(draft), [draft]);
  const problems = useMemo(() => labelProblems(doc.labels, doc.texts), [doc]);
  const [applied, setApplied] = useState<HeadquartersLabelsDoc>(doc);
  useEffect(() => {
    if (problems.length === 0) setApplied(doc);
  }, [doc, problems]);
  const port = useMemo(() => new DocumentTenantLabels(applied), [applied]);

  const start = (id: Model['id']) => {
    setModel(id);
    setEdited(false);
    setRound((r) => r + 1);
    setDraft(draftOf(MODELS.find((m) => m.id === id)!.doc));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= MODELS.length) start(MODELS[n - 1].id);
      else if (e.key.toLowerCase() === 'l') setLocale((l) => (l === 'pt-BR' ? 'en-US' : 'pt-BR'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <TenantLabelsProvider port={port} locale={locale}>
      <Shell
        model={model}
        edited={edited}
        locale={locale}
        onLocale={() => setLocale((l) => (l === 'pt-BR' ? 'en-US' : 'pt-BR'))}
        onStart={start}
        editor={
          <Editor
            key={round}
            draft={draft}
            problems={problems}
            json={JSON.stringify(doc.labels ?? null, null, 2)}
            model={model}
            onChange={(d) => {
              setEdited(true);
              setDraft(d);
            }}
            onStart={start}
          />
        }
        stale={problems.length > 0}
      />
    </TenantLabelsProvider>
  );
}

interface ShellProps {
  readonly model: Model['id'];
  readonly edited: boolean;
  readonly locale: Locale;
  readonly stale: boolean;
  readonly editor: React.ReactNode;
  readonly onLocale: () => void;
  readonly onStart: (id: Model['id']) => void;
}

function Shell({ model, edited, locale, stale, editor, onLocale, onStart }: ShellProps) {
  const { t, labels } = useLabels();
  const names = { course: capitalize(labels.course.one), phase: labels.phase.one };
  return (
    <main className="page" lang={locale} data-testid="app" data-model={model} data-locale={locale}>
      <nav className="labs-nav">
        <a className="btn" href="../../">
          {t('ui.back')}
        </a>
      </nav>
      <header>
        <p className="eyebrow">{t('ui.eyebrow')}</p>
        <h1>{t('ui.title')}</h1>
        <p>{t('ui.intro')}</p>
        <div className="toolbar">
          <div role="group" aria-label={t('ui.models.label')} className="models">
            {MODELS.map((m, i) => (
              <button key={m.id} type="button" data-testid={`model-${m.id}`} aria-pressed={model === m.id && !edited} aria-keyshortcuts={String(i + 1)} onClick={() => onStart(m.id)}>
                <kbd>{i + 1}</kbd> {t(`ui.models.${m.id}`)}
              </button>
            ))}
          </div>
          <button type="button" data-testid="language" aria-keyshortcuts="L" aria-label={t('ui.languageLabel')} onClick={onLocale}>
            <kbd>L</kbd> {t('ui.language')}
          </button>
        </div>
        <p className="hint">{t('ui.keys')}</p>
        <p data-testid="status" role="status" aria-live="polite">
          {edited ? t('ui.models.custom', names) : t('ui.models.current', { name: t(`ui.models.${model}`), ...names })}
        </p>
      </header>
      <div className="columns">
        <Preview stale={stale} />
        {editor}
      </div>
    </main>
  );
}

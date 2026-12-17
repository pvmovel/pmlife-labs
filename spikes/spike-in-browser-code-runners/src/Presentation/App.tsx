// A página da demo: uma sala simulada com 3 exercícios (JS, SQL e Python), como o autor os poria no editor do mundo, e o
// painel do que já foi baixado (o editor e cada runner só vêm quando são usados).
import { useState } from 'react';
import { EXERCISES } from '../Content/exercises';
import type { Exercise, Language } from '../Domain/Exercise';
import { CodeExerciseLoader } from './HUD/CodeExerciseLoader';
import { Modal } from './HUD/Modal';
import { useI18n } from './i18n/I18n';
import { useMetrics } from './metrics';
import { clearAll } from './storage';

const ms = (value: number | undefined) => (value === undefined ? '—' : `${Math.round(value)} ms`);

function RunnerRow({ language }: { language: Language }) {
  const { t } = useI18n();
  const m = useMetrics().runners[language];
  return (
    <tr data-testid={`metrics-${language}`} data-loaded={String(m?.loadMs !== undefined)} data-runs={m?.runs ?? 0}>
      <th scope="row">{t(`languages.${language}`)}</th>
      <td>{language === 'javascript' ? t('status.noDownload') : ms(m?.loadMs)}</td>
      <td>{ms(m?.firstRunMs)}</td>
      <td>{ms(m?.lastRunMs)}</td>
      <td>{m?.runs ?? 0}</td>
    </tr>
  );
}

export function App() {
  const { t, language, setLanguage } = useI18n();
  const [open, setOpen] = useState<Exercise | null>(null);
  const [cleared, setCleared] = useState(false);
  const { editorLoaded } = useMetrics();

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1>{t('page.title')}</h1>
          <p className="muted">{t('page.subtitle')}</p>
        </div>
        <button type="button" className="ghost" onClick={() => setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR')}>
          {t('page.language')}
        </button>
      </header>

      <section className="room" aria-labelledby="room-title">
        <h2 id="room-title">{t('room.title')}</h2>
        <p className="muted">{t('room.intro')}</p>
        <ul className="objects">
          {EXERCISES.map((exercise) => (
            <li key={exercise.id} className="object">
              <h3>{t(`exercises.${exercise.id}.title`)}</h3>
              <p className="tag">{t(`languages.${exercise.language}`)}</p>
              <p className="muted small">{t(`exercises.${exercise.id}.description`)}</p>
              <button type="button" data-testid={`open-${exercise.language}`} onClick={() => setOpen(exercise)}>
                {t('room.open')}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="status" aria-labelledby="status-title">
        <h2 id="status-title">{t('status.title')}</h2>
        <p data-testid="editor-status" data-loaded={String(editorLoaded)}>
          {t(editorLoaded ? 'status.editorLoaded' : 'status.editorNotLoaded')}
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">{t('status.runner')}</th>
                <th scope="col">{t('status.load')}</th>
                <th scope="col">{t('status.firstRun')}</th>
                <th scope="col">{t('status.lastRun')}</th>
                <th scope="col">{t('status.runs')}</th>
              </tr>
            </thead>
            <tbody>
              <RunnerRow language="javascript" />
              <RunnerRow language="sql" />
              <RunnerRow language="python" />
            </tbody>
          </table>
        </div>
        <p className="muted small">{t('status.note')}</p>
        <div className="toolbar">
          <button type="button" data-testid="clear" onClick={() => (clearAll(localStorage), setCleared(true))}>
            {t('status.clear')}
          </button>
          {cleared && (
            <span className="muted small" role="status">
              {t('status.cleared')}
            </span>
          )}
        </div>
      </section>

      {open && (
        <Modal title={t(`exercises.${open.id}.title`)} onClose={() => setOpen(null)} className="code">
          <CodeExerciseLoader exercise={open} />
        </Modal>
      )}
    </main>
  );
}

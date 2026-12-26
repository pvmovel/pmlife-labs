// A tela do painel de engajamento (US80): o papel da demo, os filtros, os cartões, o funil por fase com o ponto de
// parada, as turmas, a lista por aluno (só para quem a recebe do servidor) e o CSV. Tudo pelo teclado; L troca o idioma.
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { momentMs, type Locale, type Report } from '../Domain/Engagement';
import { EngagementError, type DemoRole, type EngagementPort, type EngagementView } from '../Domain/EngagementPort';
import { csvFor, download } from './exportCsv';
import { formatNumber, translator, type Translate } from './i18n';

const ROLES: readonly DemoRole[] = ['master', 'author', 'tutor', 'student'];

const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export function App({ port, initialLocale = 'pt-BR', onDownload = download }: { port: EngagementPort; initialLocale?: Locale; onDownload?: (name: string, text: string) => void }) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [role, setRole] = useState<DemoRole>('master');
  const [course, setCourse] = useState<string | null>(null);
  const [cohort, setCohort] = useState<number | null>(null);
  const [view, setView] = useState<EngagementView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const t = useMemo(() => translator(locale), [locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = `${t('title')} · PMLife Labs`;
  }, [locale, t]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'l' || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      e.preventDefault();
      setLocale((l) => (l === 'pt-BR' ? 'en-US' : 'pt-BR'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let live = true;
    setError(null);
    port.load({ role, course, cohort }).then(
      (v) => {
        if (!live) return;
        setView(v);
      },
      (e: unknown) => {
        if (!live) return;
        setView(null);
        setError(e instanceof EngagementError ? e.code : 'other');
      },
    );
    return () => {
      live = false;
    };
  }, [port, role, course, cohort]);

  const exportCsv = () => {
    if (!view) return;
    const { name, text } = csvFor(view, locale, t);
    onDownload(name, text);
    setStatus(t('export.done', { file: name }));
  };

  return (
    <div className="page" data-testid="app">
      <header className="top">
        <div>
          <h1>{t('title')}</h1>
          <p className="lead">{t('lead', { institution: view?.institution[locale] ?? '…' })}</p>
          <p className="keys">{t('keys')}</p>
        </div>
        <button type="button" className="lang" lang={locale === 'pt-BR' ? 'en' : 'pt-BR'} aria-label={t('languageLabel')} aria-keyshortcuts="L" data-testid="lang" onClick={() => setLocale(locale === 'pt-BR' ? 'en-US' : 'pt-BR')}>
          {t('language')}
        </button>
      </header>

      <fieldset className="roles">
        <legend>{t('demo.legend')}</legend>
        {ROLES.map((r) => (
          <label key={r} className="role">
            <input type="radio" name="role" value={r} checked={role === r} data-testid={`role-${r}`} onChange={() => { setRole(r); setCourse(null); setCohort(null); }} />
            {t(`demo.roles.${r}`)}
          </label>
        ))}
        <p className="note">{t('demo.note')}</p>
      </fieldset>

      {error ? (
        <p className="error" role="alert" data-testid="error">
          {t(`errors.${error}`) === `errors.${error}` ? t('errors.other') : t(`errors.${error}`)}
        </p>
      ) : !view ? (
        <p role="status">{t('loading')}</p>
      ) : (
        <Dashboard view={view} locale={locale} t={t} onCourse={(c) => { setCourse(c); setCohort(null); }} onCohort={(c) => { setCourse(view.course.id); setCohort(c); }} onExport={exportCsv} />
      )}
      <p className="status" role="status" data-testid="status">{status}</p>
      <footer>{t('footer')}</footer>
    </div>
  );
}

function Dashboard({ view, locale, t, onCourse, onCohort, onExport }: { view: EngagementView; locale: Locale; t: Translate; onCourse: (c: string) => void; onCohort: (c: number | null) => void; onExport: () => void }) {
  const courseId = useId();
  const cohortId = useId();
  const r = view.report;
  const n = (x: number) => formatNumber(locale, x);
  return (
    <main data-testid="dashboard">
      <div className="filters">
        <label htmlFor={courseId}>{t('filters.course')}</label>
        <select id={courseId} data-testid="course" value={view.course.id} onChange={(e) => onCourse(e.target.value)}>
          {view.courses.map((c) => (
            <option key={c.id} value={c.id}>{c.title[locale]}</option>
          ))}
        </select>
        <label htmlFor={cohortId}>{t('filters.cohort')}</label>
        <select id={cohortId} data-testid="cohort" value={view.cohortId ?? ''} onChange={(e) => onCohort(e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">{t('filters.allCohorts')}</option>
          {view.cohorts.map((c) => (
            <option key={c.id} value={c.id}>{c.slug}</option>
          ))}
        </select>
        <button type="button" className="export" data-testid="export" onClick={onExport}>{t('export.button')}</button>
      </div>

      <section aria-label={t('cards.label')} className="cards">
        <Card label={t('cards.enrolled')} value={n(r.summary.enrolled)} hint={t('cards.pending', { n: n(r.summary.pending) })} id="enrolled" />
        <Card label={t('cards.active7')} value={n(r.summary.active7)} hint={t('cards.ofEnrolled', { p: percentOf(r.summary.active7, r.summary.enrolled) })} id="active7" />
        <Card label={t('cards.active30')} value={n(r.summary.active30)} hint={t('cards.ofEnrolled', { p: percentOf(r.summary.active30, r.summary.enrolled) })} id="active30" />
        <Card label={t('cards.completed')} value={n(r.summary.completed)} hint={t('cards.ofEnrolled', { p: r.summary.completedPercent })} id="completed" />
      </section>
      <p className="hint">{t('cards.activeHint')}</p>

      <Funnel view={view} locale={locale} t={t} />
      <Cohorts view={view} locale={locale} t={t} />
      {view.visibility === 'learners' ? <Learners report={r} view={view} locale={locale} t={t} /> : <p className="note" data-testid="aggregate-note">{t('learners.aggregate')}</p>}
    </main>
  );
}

const percentOf = (part: number, whole: number) => (whole <= 0 ? 0 : Math.floor((part * 100) / whole + 0.5));

function Card({ label, value, hint, id }: { label: string; value: string; hint: string; id: string }) {
  return (
    <div className="card" data-testid={`card-${id}`}>
      <span className="card-value">{value}</span>
      <span className="card-label">{label}</span>
      <span className="card-hint">{hint}</span>
    </div>
  );
}

/** A tabela larga rola de lado; a região rolável recebe o foco para o teclado (as setas). */
function Scroll({ name, t, children }: { name: string; t: Translate; children: ReactNode }) {
  return (
    <div className="scroll" role="region" tabIndex={0} aria-label={t('scroll', { name })}>
      {children}
    </div>
  );
}

function Funnel({ view, locale, t }: { view: EngagementView; locale: Locale; t: Translate }) {
  const { funnel, stop } = view.report;
  const caption = t('funnel.caption');
  return (
    <section>
      <Scroll name={caption} t={t}>
        <table data-testid="funnel">
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{t('funnel.phase')}</th>
              <th scope="col">{t('funnel.completed')}</th>
              <th scope="col">{t('funnel.percent')}</th>
              <th scope="col">{t('funnel.stop')}</th>
            </tr>
          </thead>
          <tbody>
            {view.course.phases.map((p, k) => {
              const isStop = stop?.phaseId === p.id;
              const mission = isStop && stop.mission ? p.missions.find((m) => m.id === stop.mission?.id) : undefined;
              return (
                <tr key={p.id} className={isStop ? 'stop' : undefined} data-testid={isStop ? 'stop-row' : undefined}>
                  <th scope="row">{p.title[locale]}</th>
                  <td>{formatNumber(locale, funnel[k].completed)}</td>
                  <td>
                    <span className="bar" aria-hidden="true"><span style={{ width: `${funnel[k].percent}%` }} /></span>
                    {funnel[k].percent}%
                  </td>
                  <td>
                    {isStop ? (
                      <span data-testid="stop">
                        <strong>
                          <span aria-hidden="true">⚠ </span>
                          {t('funnel.stopBadge', { p: stop.dropPercent, lost: stop.reached - stop.completed, reached: stop.reached })}
                        </strong>
                        {mission && stop.mission ? <span className="mission" data-testid="stop-mission">{t('funnel.mission', { mission: mission.title[locale], n: stop.mission.stuck })}</span> : null}
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Scroll>
      {stop === null ? <p className="note" data-testid="no-stop">{t('funnel.noStop')}</p> : null}
    </section>
  );
}

function Cohorts({ view, locale, t }: { view: EngagementView; locale: Locale; t: Translate }) {
  const caption = t('cohorts.caption');
  if (view.report.cohorts.length === 0) return <p className="note">{t('cohorts.none')}</p>;
  return (
    <section>
      <Scroll name={caption} t={t}>
        <table data-testid="cohorts">
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{t('cohorts.cohort')}</th>
              <th scope="col">{t('cohorts.enrolled')}</th>
              <th scope="col">{t('cohorts.active7')}</th>
              {view.course.phases.map((p) => (
                <th scope="col" key={p.id}>{p.title[locale]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.report.cohorts.map((c) => (
              <tr key={c.cohortId}>
                <th scope="row">{view.cohorts.find((x) => x.id === c.cohortId)?.slug ?? c.cohortId}</th>
                <td>{formatNumber(locale, c.enrolled)}</td>
                <td>{formatNumber(locale, c.active7)}</td>
                {c.completedByPhase.map((v, k) => (
                  <td key={view.course.phases[k].id}>{formatNumber(locale, v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
    </section>
  );
}

function Learners({ report, view, locale, t }: { report: Report; view: EngagementView; locale: Locale; t: Translate }) {
  const [query, setQuery] = useState('');
  const searchId = useId();
  const caption = t('learners.caption');
  const now = momentMs(view.now) ?? 0;
  const q = query.trim().toLocaleLowerCase(locale);
  const rows = report.learners.filter((l) => q === '' || l.name.toLocaleLowerCase(locale).includes(q));
  const ago = (m: string | null) => {
    if (m === null) return t('learners.never');
    const days = Math.floor((now - (momentMs(m) ?? now)) / 86_400_000);
    return days <= 0 ? t('learners.today') : days === 1 ? t('learners.oneDay') : t('learners.days', { n: days });
  };
  return (
    <section>
      <label htmlFor={searchId} className="search-label">{t('learners.search')}</label>
      <input id={searchId} type="search" data-testid="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      <Scroll name={caption} t={t}>
        <table data-testid="learners">
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{t('learners.name')}</th>
              <th scope="col">{t('learners.phase')}</th>
              <th scope="col">{t('learners.last')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.name}>
                <th scope="row">{l.name}</th>
                <td>{l.phase === null ? t('learners.done') : view.course.phases[l.phase].title[locale]}</td>
                <td>{l.lastActivity === null ? ago(null) : <time dateTime={`${l.lastActivity.replace(' ', 'T')}Z`}>{ago(l.lastActivity)}</time>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      {rows.length === 0 ? <p className="note" role="status">{t('learners.empty')}</p> : null}
    </section>
  );
}

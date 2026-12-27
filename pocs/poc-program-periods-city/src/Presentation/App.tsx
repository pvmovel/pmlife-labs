// A demo do programa: o "Ver como" (a Bia sem matrícula e o Caio matriculado), a situação no programa, a cidade em 3D e
// o mapa em lista (o mesmo layout, todo pelo teclado), o painel da disciplina com as missões e os certificados. A tela
// calcula o status com as regras do Domain para desenhar a cidade; quem decide é o servidor (a porta).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import school from '../Content/school.json';
import { cityLayout, moveSelection } from '../Domain/City';
import { programStatus, type DisciplineState, type Locale, type LocalizedText, type ProgramDocument } from '../Domain/Program';
import { PERSONAS, ProgramError, type LearnerState, type Persona, type ProgramPort } from '../Domain/ProgramPort';
import { translator } from './i18n';

const CityCanvas = lazy(() => import('./CityCanvas'));

const PROGRAM = school.program as ProgramDocument;
const MISSIONS = school.missions as Readonly<Record<string, readonly string[]>>;
const NAV_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'] as const;
type NavKey = (typeof NAV_KEYS)[number];

export function App({ port, initialLocale = 'pt-BR' }: { port: ProgramPort; initialLocale?: Locale }) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const t = useMemo(() => translator(locale), [locale]);
  const [persona, setPersona] = useState<Persona>('caio');
  const [learner, setLearner] = useState<LearnerState | null>(null);
  const [selected, setSelected] = useState<string>(PROGRAM.periods[0].required[0] ?? PROGRAM.periods[0].electives[0]);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const closeRef = useRef<HTMLButtonElement>(null);

  const layout = useMemo(() => cityLayout(PROGRAM), []);
  const status = useMemo(() => (learner ? programStatus(PROGRAM, learner.completed, learner.enrollment === 'active') : null), [learner]);
  const byCourse = useMemo(() => new Map((status?.disciplines ?? []).map((d) => [d.courseId, d])), [status]);
  const states = useMemo(() => Object.fromEntries((status?.disciplines ?? []).map((d) => [d.courseId, d.state])) as Record<string, DisciplineState>, [status]);

  const text = useCallback((v: LocalizedText) => v[locale], [locale]);
  const titleOf = useCallback((courseId: string) => {
    const d = PROGRAM.disciplines.find((x) => x.courseId === courseId);
    return d ? d.title[locale] : courseId;
  }, [locale]);
  const periodTitle = useCallback((periodId: string) => {
    const p = PROGRAM.periods.find((x) => x.id === periodId);
    return p ? p.title[locale] : periodId;
  }, [locale]);
  const list = useCallback((ids: readonly string[]) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(ids.map(titleOf)), [locale, titleOf]);

  const fail = useCallback((e: unknown) => {
    const code = e instanceof ProgramError ? e.code : 'UNAVAILABLE';
    setError(t(`errors.${code}`, { list: e instanceof ProgramError ? list(e.missing) : '' }));
  }, [t, list]);

  useEffect(() => {
    let alive = true;
    setError('');
    port.state(persona).then((s) => alive && setLearner(s), (e: unknown) => alive && fail(e));
    return () => {
      alive = false;
    };
    // O idioma não recarrega a situação: só o texto do erro muda.
  }, [port, persona]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // O foco acompanha a seleção no mapa (o tabindex itinerante) e volta ao prédio quando o painel fecha.
  const focusBuilding = (courseId: string) => requestAnimationFrame(() => buttons.current.get(courseId)?.focus());

  const select = (courseId: string) => {
    setSelected(courseId);
    focusBuilding(courseId);
  };

  const onMapKey = (e: KeyboardEvent<HTMLButtonElement>, courseId: string) => {
    if ((NAV_KEYS as readonly string[]).includes(e.key)) {
      e.preventDefault();
      const next = moveSelection(layout, courseId, e.key as NavKey);
      if (next) select(next);
    } else if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      openPanel(courseId);
    }
  };

  const openPanel = (courseId: string) => {
    setSelected(courseId);
    setOpen(true);
    setMessage('');
    setError('');
    requestAnimationFrame(() => closeRef.current?.focus());
  };

  const closePanel = () => {
    setOpen(false);
    focusBuilding(selected);
  };

  // Com o painel aberto, o Esc volta ao mapa de qualquer ponto (também quando o botão focado some).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        focusBuilding(selected);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, selected]);

  /** A missão concluída some da lista: o foco vai para a próxima por fazer, ou para o "Voltar ao mapa". */
  const focusAfterMission = (courseId: string, next: LearnerState) =>
    requestAnimationFrame(() => {
      const left = (MISSIONS[courseId] ?? []).find((m) => !next.missions[courseId]?.includes(m));
      (left ? document.querySelector<HTMLButtonElement>(`[data-testid="mission-${left}"]`) : closeRef.current)?.focus();
    });

  const run = async (action: () => Promise<LearnerState>, success: (next: LearnerState) => string) => {
    setError('');
    setMessage('');
    try {
      const before = learner?.certificates.length ?? 0;
      const next = await action();
      setLearner(next);
      const fresh = next.certificates.slice(before).map((c) => (c.kind === 'program' ? PROGRAM.title[locale] : titleOf(c.subjectId)));
      setMessage([success(next), ...fresh.map((title) => t('certificates.issued', { title }))].join(' '));
      return next;
    } catch (e) {
      fail(e);
      return null;
    }
  };

  const reset = async () => {
    setError('');
    try {
      await port.reset();
      setOpen(false);
      setLearner(await port.state(persona));
      setMessage(t('persona.resetDone'));
    } catch (e) {
      fail(e);
    }
  };

  const current = byCourse.get(selected);
  const sceneLabel = t('scene.label', { title: PROGRAM.title[locale], count: layout.neighborhoods.length, buildings: layout.buildings.length, selected: current ? titleOf(selected) : t('scene.none') });
  const program = learner?.certificates.find((c) => c.kind === 'program');

  return (
    <main className="page">
      <header className="top">
        <div>
          <p className="eyebrow">{t('app.eyebrow')}</p>
          <h1>{t('app.title')}</h1>
          <p className="institution">{text(school.institution)} · <strong data-testid="program-title">{PROGRAM.title[locale]}</strong></p>
        </div>
        <button type="button" className="lang" data-testid="lang" aria-label={t('app.languageLabel')} lang={locale === 'pt-BR' ? 'en-US' : 'pt-BR'} onClick={() => setLocale(locale === 'pt-BR' ? 'en-US' : 'pt-BR')}>
          {t('app.language')}
        </button>
      </header>
      <p className="lead">{t('app.lead')}</p>
      <p className="keys">{t('app.keys')}</p>

      <fieldset className="personas">
        <legend>{t('persona.legend')}</legend>
        {PERSONAS.map((p) => (
          <label key={p} className="persona">
            <input type="radio" name="persona" data-testid={`persona-${p}`} checked={persona === p} onChange={() => { setPersona(p); setOpen(false); setMessage(''); }} />
            {t(`persona.${p}`)}
          </label>
        ))}
        <button type="button" data-testid="reset" onClick={reset}>{t('persona.reset')}</button>
      </fieldset>

      <p className="status" role="status" data-testid="status">{message}</p>
      {error && <p className="error" role="alert" data-testid="error">{error}</p>}

      {!learner || !status ? (
        <p>{t('app.loading')}</p>
      ) : (
        <>
          <section className="summary" aria-labelledby="summary-h" data-testid="summary">
            <h2 id="summary-h">{t('summary.heading')}</h2>
            <p data-testid="enrollment">
              {t(`enrollment.${learner.enrollment ?? 'none'}`)}{' '}
              {learner.enrollment === null && (
                <button type="button" className="primary" data-testid="enroll" onClick={() => run(() => port.enroll(persona), () => t('enrollment.enrolled'))}>
                  {t('enrollment.enroll')}
                </button>
              )}
            </p>
            <p data-testid="hours"><strong>{t('summary.hours', { hours: status.hours, minimum: status.minimumHours })}</strong>{status.complete && ` ${t('summary.complete')}`}</p>
            <ul className="periods">
              {status.periods.map((p) => (
                <li key={p.id} data-testid={`period-${p.id}`}>
                  <strong>{periodTitle(p.id)}</strong>:{' '}
                  {p.complete ? t('summary.periodDone') : p.missingRequired.length ? t('summary.missingRequired', { list: list(p.missingRequired) }) : t('summary.requiredDone')}
                  {'; '}
                  {p.minElectives === 0 && p.electivesDone.length === 0 ? t('summary.noElectives') : t('summary.electives', { counted: p.electivesCounted, min: p.minElectives, done: p.electivesDone.length })}
                </li>
              ))}
            </ul>
          </section>

          <div className="city">
            <div className="scene" data-testid="scene" data-selected={selected}>
              <Suspense fallback={<p className="loader">{t('app.loadingCity')}</p>}>
                <CityCanvas
                  layout={layout}
                  states={states}
                  labelOf={titleOf}
                  periodLabelOf={periodTitle}
                  kindLabel={(k) => t(`scene.${k}`)}
                  selected={selected}
                  onPick={(id) => { setSelected(id); openPanel(id); }}
                  ariaLabel={sceneLabel}
                />
              </Suspense>
            </div>

            {open && current ? (
              <section className="panel" aria-labelledby="panel-h" data-testid="panel">
                <button type="button" ref={closeRef} data-testid="close" onClick={closePanel}>{t('panel.close')}</button>
                <h2 id="panel-h">{titleOf(current.courseId)}</h2>
                <p>{t('panel.kind', { kind: t(`map.${current.kind}`), period: periodTitle(current.periodId) })}</p>
                <p>{t('panel.hours', { hours: current.hours })}</p>
                {PROGRAM.disciplines.find((d) => d.courseId === current.courseId)?.phases && (
                  <p data-testid="phases">{t('panel.phases', { list: PROGRAM.disciplines.find((d) => d.courseId === current.courseId)!.phases!.map((ph) => `${ph.phaseId} ${ph.workloadHours} h`).join(', ') })}</p>
                )}
                {current.state === 'locked' && <p className="lock" data-testid="lock-note">🔒 {t('panel.lockedNote', { list: list(current.missing) })}</p>}
                {current.state === 'enroll' && <p className="lock">{t('panel.enrollNote')}</p>}
                <h3>{t('panel.missions')}</h3>
                <ul className="missions">
                  {(MISSIONS[current.courseId] ?? []).map((m) => {
                    const done = learner.missions[current.courseId]?.includes(m) ?? false;
                    const name = t(`missions.${current.courseId}.${m}`);
                    return (
                      <li key={m}>
                        {name}{' '}
                        {done ? (
                          <span className="done">✓ {t('panel.doneMission')}</span>
                        ) : (
                          <button type="button" data-testid={`mission-${m}`} onClick={async () => {
                            const next = await run(() => port.mission(persona, current.courseId, m), () => t('panel.missionDone', { mission: name }));
                            if (next) focusAfterMission(current.courseId, next);
                          }}>
                            {t('panel.complete')}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : (
              <nav className="map" aria-labelledby="map-h" data-testid="map">
                <h2 id="map-h">{t('map.heading')}</h2>
                <p className="hint">{t('map.hint')}</p>
                {layout.neighborhoods.map((n) => (
                  <div key={n.periodId} role="group" aria-label={t('map.neighborhood', { title: periodTitle(n.periodId) })} className="hood">
                    <h3>{t('map.neighborhood', { title: periodTitle(n.periodId) })}</h3>
                    <ul>
                      {layout.buildings.filter((b) => b.periodId === n.periodId).map((b) => {
                        const d = byCourse.get(b.courseId)!;
                        return (
                          <li key={b.courseId}>
                            <button
                              type="button"
                              ref={(el) => { if (el) buttons.current.set(b.courseId, el); else buttons.current.delete(b.courseId); }}
                              className={`building ${d.state} ${b.kind}`}
                              data-testid={`building-${b.courseId}`}
                              data-state={d.state}
                              tabIndex={b.courseId === selected ? 0 : -1}
                              aria-current={b.courseId === selected ? 'true' : undefined}
                              onFocus={() => setSelected(b.courseId)}
                              onKeyDown={(e) => onMapKey(e, b.courseId)}
                              onClick={() => openPanel(b.courseId)}
                            >
                              <span className="name">{d.state === 'locked' ? '🔒 ' : d.state === 'done' ? '✓ ' : ''}{titleOf(b.courseId)}</span>
                              <span className="meta">{t(`map.${b.kind}`)} · {t('map.hours', { hours: d.hours })} · {t(`map.state.${d.state}`, { list: list(d.missing) })}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </nav>
            )}
          </div>

          <section className="certificates" aria-labelledby="cert-h" data-testid="certificates">
            <h2 id="cert-h">{t('certificates.heading')}</h2>
            {learner.certificates.length === 0 ? (
              <p>{t('certificates.none')}</p>
            ) : (
              <ul>
                {program && (
                  <li className="program-cert" data-testid="program-certificate">
                    🎓 {t('certificates.program', { title: PROGRAM.title[locale], hours: program.hours, count: program.disciplines.length, list: list(program.disciplines), code: program.code })}
                  </li>
                )}
                {learner.certificates.filter((c) => c.kind === 'discipline').map((c) => (
                  <li key={c.code} data-testid={`certificate-${c.subjectId}`}>{t('certificates.discipline', { title: titleOf(c.subjectId), hours: c.hours, code: c.code })}</li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      <footer><p>{t('app.fictional')}</p></footer>
    </main>
  );
}

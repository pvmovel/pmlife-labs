// A demo do simulado (US99): a lista dos simulados, a prova, o resultado com as salas para revisar, a cidade (onde o
// "Ir para a sala" leva) e a tela do professor com os sinais. A tela só mostra o que o servidor mandou.
import { useCallback, useEffect, useRef, useState } from 'react';
import campus from '../Content/campus.json';
import type { AnswerValue, RoomRef, Signal } from '../Domain/Exam';
import type { AttemptView, ExamPort, ExamSummary, Outcome, TeacherRow } from '../Domain/ExamPort';
import { clock, translator, type Locale, type Translate } from './i18n';
import { ignoredKey, Runner } from './Runner';

type Screen =
  | { readonly kind: 'list' }
  | { readonly kind: 'run'; readonly first: Outcome }
  | { readonly kind: 'result'; readonly attempt: AttemptView }
  | { readonly kind: 'campus'; readonly attempt: AttemptView; readonly room: RoomRef };

interface Props {
  readonly port: ExamPort;
  /** O simulado a abrir já na entrada (a aba de "Abrir em outro aparelho"). */
  readonly autoStart?: string | null;
}

const roomName = (ref: RoomRef, lang: Locale) => {
  const room = campus.rooms.find((r) => r.phaseId === ref.phaseId && r.building === ref.building);
  return room ? { title: room.title[lang], phase: room.phase[lang] } : { title: ref.building, phase: ref.phaseId };
};

export function App({ port, autoStart = null }: Props) {
  const [lang, setLang] = useState<Locale>('pt-BR');
  const [role, setRole] = useState<'student' | 'teacher'>('student');
  const [exams, setExams] = useState<readonly ExamSummary[] | null>(null);
  const [screen, setScreen] = useState<Screen>({ kind: 'list' });
  const [error, setError] = useState(false);
  const t = translator(lang);
  const started = useRef(false);

  const load = useCallback(() => {
    setError(false);
    port.exams(lang).then(setExams, () => setError(true));
  }, [port, lang]);
  useEffect(load, [load]);

  const start = useCallback(
    (examId: string) => {
      port.start(examId, lang, 0).then(
        (first) => setScreen(first.attempt?.result ? { kind: 'result', attempt: first.attempt } : { kind: 'run', first }),
        () => setError(true),
      );
    },
    [port, lang],
  );
  useEffect(() => {
    if (autoStart && !started.current) {
      started.current = true;
      start(autoStart);
    }
  }, [autoStart, start]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ignoredKey(e) || e.key.toLowerCase() !== 'l') return;
      e.preventDefault();
      setLang((l) => (l === 'pt-BR' ? 'en-US' : 'pt-BR'));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const finished = useCallback((attempt: AttemptView) => setScreen({ kind: 'result', attempt }), []);

  return (
    <main>
      <header className="top">
        <h1>{t('app.title')}</h1>
        <button type="button" onClick={() => setLang(lang === 'pt-BR' ? 'en-US' : 'pt-BR')} aria-label={t('app.languageLabel')} data-testid="lang">
          {t('app.language')}
        </button>
      </header>
      <p>{t('app.intro')}</p>
      <div role="group" aria-label={t('app.view')} className="roles">
        <span>{t('app.view')}</span>
        <button type="button" aria-pressed={role === 'student'} onClick={() => setRole('student')} data-testid="role-student">
          {t('app.student')}
        </button>
        <button type="button" aria-pressed={role === 'teacher'} onClick={() => setRole('teacher')} data-testid="role-teacher">
          {t('app.teacher')}
        </button>
      </div>
      <p className="muted keys">{t('app.keys')}</p>
      {error && (
        <div role="alert" className="notice warn">
          <p>{t('app.error')}</p>
          <button type="button" onClick={load}>
            {t('app.retry')}
          </button>
        </div>
      )}
      {role === 'teacher' && exams && <Teacher port={port} exams={exams} lang={lang} t={t} />}
      {role === 'student' && screen.kind === 'list' && exams && <ExamList exams={exams} t={t} onStart={start} onReset={() => void port.reset().then(load)} />}
      {role === 'student' && screen.kind === 'run' && (
        <Runner key={screen.first.attempt?.id ?? 0} port={port} first={screen.first} lang={lang} t={t} onFinished={finished} onError={() => setError(true)} />
      )}
      {role === 'student' && screen.kind === 'result' && (
        <Result attempt={screen.attempt} lang={lang} t={t} onRoom={(room) => setScreen({ kind: 'campus', attempt: screen.attempt, room })} onBack={() => setScreen({ kind: 'list' })} />
      )}
      {role === 'student' && screen.kind === 'campus' && <Campus room={screen.room} lang={lang} t={t} onBack={() => setScreen({ kind: 'result', attempt: screen.attempt })} />}
    </main>
  );
}

function ExamList({ exams, t, onStart, onReset }: { exams: readonly ExamSummary[]; t: Translate; onStart: (id: string) => void; onReset: () => void }) {
  return (
    <section aria-labelledby="list-heading" data-testid="list">
      <h2 id="list-heading">{t('list.heading')}</h2>
      <ul className="cards">
        {exams.map((e) => (
          <li key={e.id} className="card">
            <h3>{e.title}</h3>
            <ul>
              <li>{t('list.questions', { n: e.questions })}</li>
              <li>{e.config.mode === 'study' ? t('list.modeStudy') : t('list.modeExam')}</li>
              <li>{e.config.totalSeconds === null ? t('list.noTotal') : t('list.total', { t: t('time.minutes', { m: e.config.totalSeconds / 60 }) })}</li>
              {e.config.perQuestionSeconds !== null && <li>{t('list.perQuestion', { s: e.config.perQuestionSeconds })}</li>}
              <li>{e.config.allowBack && e.config.allowEdit ? t('list.back') : t('list.noBack')}</li>
              {e.config.allowPause && <li>{t('list.pause', { n: e.config.maxPauses, m: e.config.maxPauseSeconds / 60 })}</li>}
              {e.config.blockCopy && <li>{t('list.copy')}</li>}
            </ul>
            <button type="button" className="primary" onClick={() => onStart(e.id)} data-testid={`start-${e.id}`}>
              {t('list.start', { title: e.title })}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onReset} data-testid="reset">
        {t('app.reset')}
      </button>
    </section>
  );
}

function Result({ attempt, lang, t, onRoom, onBack }: { attempt: AttemptView; lang: Locale; t: Translate; onRoom: (r: RoomRef) => void; onBack: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const r = attempt.result;
  if (!r) return null;
  const keyText = (qid: string, key: AnswerValue) => {
    const q = attempt.questions.find((x) => x.id === qid);
    return (Array.isArray(key) ? key : [key]).map((id) => q?.options.find((o) => o.id === id)?.text ?? id).join(', ');
  };
  return (
    <section aria-labelledby="result-heading" data-testid="result">
      <h2 id="result-heading" tabIndex={-1} ref={ref}>
        {t('result.heading', { title: attempt.title })}
      </h2>
      <p className="score" data-testid="score">
        {t('result.score', { correct: r.correct, total: r.total, score: r.score })} {r.passed ? t('result.passed') : t('result.failed')}
      </p>
      {r.autoSubmitted && (
        <p className="notice" data-testid="auto">
          {t('result.auto')}
        </p>
      )}
      <ol className="results">
        {r.results.map((item, i) => (
          <li key={item.id} className={item.correct ? 'right' : 'wrong'}>
            <strong>{t('result.item', { n: i + 1, verdict: item.correct ? t('result.right') : t('result.wrongItem') })}</strong> {attempt.questions[i]?.prompt} <span className="muted">{item.rationale}</span>
            {item.key !== undefined && !item.correct && <span> {t('result.key', { key: keyText(item.id, item.key) })}</span>}
          </li>
        ))}
      </ol>
      <h3>{t('result.rooms')}</h3>
      {r.rooms.length === 0 ? (
        <p>{t('result.noRooms')}</p>
      ) : (
        <ul className="rooms" data-testid="rooms">
          {r.rooms.map((room) => (
            <li key={`${room.phaseId}/${room.building}`}>
              <button type="button" onClick={() => onRoom(room)} data-testid={`room-${room.building}`}>
                {t('result.goTo', { room: roomName(room, lang).title })}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={onBack} data-testid="back-to-list">
        {t('result.again')}
      </button>
    </section>
  );
}

function Campus({ room, lang, t, onBack }: { room: RoomRef; lang: Locale; t: Translate; onBack: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const here = roomName(room, lang);
  return (
    <section aria-labelledby="campus-heading" data-testid="campus">
      <h2 id="campus-heading" tabIndex={-1} ref={ref}>
        {t('campus.heading')}
      </h2>
      <p role="status" data-testid="here">
        {t('campus.here', { room: here.title, phase: here.phase })}
      </p>
      <ol className="city">
        {campus.rooms.map((r) => {
          const active = r.phaseId === room.phaseId && r.building === room.building;
          return (
            <li key={r.building} className={active ? 'here' : undefined} aria-current={active ? 'location' : undefined}>
              <span className="muted">{r.phase[lang]}</span> {r.title[lang]}
              {active ? ' ◉' : ''}
            </li>
          );
        })}
      </ol>
      <p className="muted">{t('campus.note')}</p>
      <button type="button" onClick={onBack} data-testid="back-to-result">
        {t('campus.back')}
      </button>
    </section>
  );
}

const signalText = (s: Signal, t: Translate) => t(`signal.${s.code}`, { n: s.count });

function Teacher({ port, exams, lang, t }: { port: ExamPort; exams: readonly ExamSummary[]; lang: Locale; t: Translate }) {
  const [examId, setExamId] = useState(exams[0]?.id ?? '');
  const [rows, setRows] = useState<readonly TeacherRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setRows(null);
    port.teacher(examId, lang).then(setRows, () => setFailed(true));
  }, [port, examId, lang]);
  const fmt = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  return (
    <section aria-labelledby="teacher-heading" data-testid="teacher">
      <h2 id="teacher-heading">{t('teacher.heading')}</h2>
      <label>
        {t('teacher.exam')}{' '}
        <select value={examId} onChange={(e) => setExamId(e.currentTarget.value)} data-testid="teacher-exam">
          {exams.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title}
            </option>
          ))}
        </select>
      </label>
      <p className="notice">{t('teacher.note')}</p>
      {failed && <p role="alert">{t('app.error')}</p>}
      {rows && rows.length === 0 && <p>{t('teacher.empty')}</p>}
      {rows && rows.length > 0 && (
        <div className="table-scroll" role="region" aria-label={t('teacher.heading')} tabIndex={0}>
          <table data-testid="attempts">
            <thead>
              <tr>
                <th scope="col">{t('teacher.student')}</th>
                <th scope="col">{t('teacher.started')}</th>
                <th scope="col">{t('teacher.time')}</th>
                <th scope="col">{t('teacher.status')}</th>
                <th scope="col">{t('teacher.score')}</th>
                <th scope="col">{t('teacher.signals')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.student}-${r.startedAt}-${i}`}>
                  <th scope="row">{r.student}</th>
                  <td>{fmt.format(new Date(r.startedAt * 1000))}</td>
                  <td>{clock(r.seconds)}</td>
                  <td>{r.status === 'running' ? t('teacher.running') : r.autoSubmitted ? t('teacher.auto') : t('teacher.submitted')}</td>
                  <td>{r.score === null ? '—' : `${r.score}%`}</td>
                  <td data-testid="signals">{r.signals.length === 0 ? t('teacher.none') : r.signals.map((s) => signalText(s, t)).join('; ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

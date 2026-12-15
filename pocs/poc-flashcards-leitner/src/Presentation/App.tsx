// A página da demo: o calendário simulado, a sessão de hoje, as 5 caixas e os próximos dias. A regra toda vem do
// domínio (o agendador Leitner atrás da porta, a sessão e a previsão); aqui só se mostra e se guarda.
import { useEffect, useMemo, useRef, useState } from 'react';
import deckJson from '../Content/decks/git-terminal.json';
import { addDays, localDay } from '../Domain/Calendar';
import { parseDeck } from '../Domain/Deck';
import { BOXES, DEFAULT_INTERVALS, leitnerScheduler, type SchedulerPort } from '../Domain/Leitner';
import { answer, boxCounts, dailySession, DEFAULT_NEW_PER_DAY, forecast } from '../Domain/Session';
import { ReviewModal, type QueueItem } from './HUD/ReviewModal';
import { formatDay } from './format';
import { useI18n } from './i18n/I18n';
import { load, save, type KeyValue, type Saved } from './storage';

const DECK = parseDeck(deckJson);
const CARD_IDS = DECK.cards.map((c) => c.id);
const FORECAST_DAYS = 17;
const DAY_MS = 86_400_000;

interface Props {
  now?: () => Date;
  storage?: KeyValue;
  scheduler?: SchedulerPort;
}

export function App({ now = () => new Date(), storage = window.localStorage, scheduler = leitnerScheduler() }: Props) {
  const { t, language, setLanguage } = useI18n();
  const [saved, setSaved] = useState<Saved>(() => load(storage));
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [notice, setNotice] = useState('');
  const startRef = useRef<HTMLButtonElement>(null);
  const nextDayRef = useRef<HTMLButtonElement>(null);
  const [closed, setClosed] = useState(0);

  const today = addDays(localDay(now()), saved.offset);
  useEffect(() => save(storage, saved), [storage, saved]);

  const session = useMemo(() => dailySession(CARD_IDS, saved.progress, today, scheduler), [saved.progress, today, scheduler]);
  const counts = boxCounts(CARD_IDS, saved.progress);
  const days = forecast(CARD_IDS, saved.progress, today, FORECAST_DAYS);
  const pending = session.due.length + session.fresh.length;

  const open = () => {
    const byId = new Map(DECK.cards.map((c) => [c.id, c]));
    const items = [...session.due, ...session.fresh].map((id) => ({ card: byId.get(id)!, box: saved.progress[id]?.box }));
    setNotice('');
    setQueue(items);
  };

  // Cada resposta grava na hora (o aluno pode fechar no meio). O instante anda com o dia simulado, para a junção
  // entre aparelhos (a revisão mais recente vence) valer também na demo.
  const scoreRef = useRef({ right: 0, wrong: 0 });
  const progressRef = useRef(saved.progress);
  progressRef.current = saved.progress;
  const onAnswer = (cardId: string, correct: boolean) => {
    const at = now().getTime() + saved.offset * DAY_MS;
    const progress = answer(progressRef.current, scheduler, { cardId, correct, day: today, at });
    progressRef.current = progress;
    scoreRef.current = correct ? { ...scoreRef.current, right: scoreRef.current.right + 1 } : { ...scoreRef.current, wrong: scoreRef.current.wrong + 1 };
    setSaved((s) => ({ ...s, progress, last: { ...scoreRef.current, day: today } }));
    return { box: progress[cardId].box, due: progress[cardId].due };
  };
  const close = () => {
    setQueue(null);
    setClosed((n) => n + 1);
    scoreRef.current = { right: 0, wrong: 0 };
  };
  // Ao fechar, o foco volta para "Revisar agora"; sem nada para hoje, o botão fica desabilitado, e o foco vai para a
  // próxima ação útil ("Avançar 1 dia"), e não para o corpo da página.
  useEffect(() => {
    if (closed === 0) return;
    (startRef.current && !startRef.current.disabled ? startRef.current : nextDayRef.current)?.focus();
  }, [closed]);

  const nextDay = () => setSaved((s) => ({ ...s, offset: s.offset + 1 }));
  const reset = () => {
    setSaved({ offset: 0, progress: {} });
    setNotice(t('day.resetDone'));
    startRef.current?.focus();
  };

  return (
    <main className="page">
      <header className="top">
        <h1>{t('app.title')}</h1>
        <button type="button" className="ghost" aria-label={t('app.languageLabel')} onClick={() => setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR')}>
          {t('app.language')}
        </button>
      </header>
      <p className="muted">{t('app.intro')}</p>

      <section className="panel" aria-labelledby="day-h">
        <h2 id="day-h">{t('day.heading')}</h2>
        <p data-testid="today" data-day={today}>
          <strong>{t('day.today', { date: formatDay(today, language) })}</strong>{' '}
          {saved.offset > 0 && <span className="muted">{t('day.offset', { n: saved.offset })}</span>}
        </p>
        <div className="row">
          <button ref={nextDayRef} type="button" onClick={nextDay} data-testid="next-day">
            {t('day.next')}
          </button>
          <button type="button" className="ghost" onClick={reset}>
            {t('day.reset')}
          </button>
        </div>
        <p className="ok" role="status">
          {notice}
        </p>
      </section>

      <section className="panel" aria-labelledby="session-h">
        <h2 id="session-h">{t('session.heading')}</h2>
        <p data-testid="session" data-due={session.due.length} data-fresh={session.fresh.length}>
          {pending > 0 ? t('session.summary', { due: session.due.length, fresh: session.fresh.length }) : t('session.empty')}
        </p>
        <button ref={startRef} type="button" className="primary" disabled={pending === 0} onClick={open} data-testid="start">
          {t('session.start')}
        </button>
        <p className="muted small">
          {t('session.newLimit', { n: DEFAULT_NEW_PER_DAY })} {t('app.practice')}
        </p>
      </section>

      <section className="panel" aria-labelledby="boxes-h">
        <h2 id="boxes-h">{t('boxes.heading')}</h2>
        <ol className="boxes">
          <li data-testid="box-fresh" data-count={counts.fresh}>
            <span className="box-name">{t('boxes.fresh')}</span>
            <span className="box-count">{t('boxes.count', { n: counts.fresh })}</span>
          </li>
          {BOXES.map((b) => (
            <li key={b} data-testid={`box-${b}`} data-count={counts.boxes[b]}>
              <span className="box-name">{t('boxes.box', { n: b })}</span>
              <span className="box-count">{t('boxes.count', { n: counts.boxes[b] })}</span>
              <span className="muted small">
                {t(DEFAULT_INTERVALS[b - 1] === 1 ? 'boxes.every' : 'boxes.everyPlural', { n: DEFAULT_INTERVALS[b - 1] })}
                {b === BOXES[BOXES.length - 1] && ` · ${t('boxes.mastered')}`}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel" aria-labelledby="forecast-h">
        <h2 id="forecast-h">{t('forecast.heading')}</h2>
        <ol className="forecast" data-testid="forecast">
          {days.map((d, i) => (
            <li key={d.day} data-day={d.day} data-count={d.count}>
              <span className="fc-day">{i === 0 ? t('forecast.todayRow') : formatDay(d.day, language)}</span>
              <span className="bar" style={{ width: `${Math.min(100, d.count * 5)}%` }} aria-hidden="true" />
              <span className="fc-count">{d.count}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel" aria-labelledby="last-h">
        <h2 id="last-h">{t('last.heading')}</h2>
        <p data-testid="last">{saved.last ? t('last.text', { ...saved.last, date: formatDay(saved.last.day, language) }) : t('last.none')}</p>
      </section>

      {queue && <ReviewModal deckTitle={DECK.title[language]} queue={queue} onAnswer={onAnswer} onClose={close} />}
    </main>
  );
}

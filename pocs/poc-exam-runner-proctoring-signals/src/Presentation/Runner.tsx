// A tela da prova: uma questão por tela, o mapa, a marcação de dúvida, o riscador, a pausa e os dois relógios. Quem
// decide o tempo é o servidor: a tela conta só a partir do que ele mandou e, quando um relógio chega a zero, pergunta
// a ele (que fecha a questão e avança, ou envia a prova). As saídas da aba (visibilitychange) vão junto com o próximo
// pedido. 100% pelo teclado: N, B, F, X e P (nunca com Ctrl, Alt ou ⌘), além do Tab, das setas e do Espaço nativos.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type MouseEvent } from 'react';
import type { AnswerValue } from '../Domain/Exam';
import type { AttemptView, ExamAction, ExamPort, Outcome } from '../Domain/ExamPort';
import { clock, type Locale, type Translate } from './i18n';

interface Props {
  readonly port: ExamPort;
  readonly first: Outcome;
  readonly lang: Locale;
  readonly t: Translate;
  readonly onFinished: (attempt: AttemptView) => void;
  readonly onError: () => void;
}

/** O que é preciso para não reagir a uma tecla: com modificador, ou digitando num campo de texto. */
export function ignoredKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey) return true;
  const el = e.target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  return el.closest('textarea, select, [contenteditable="true"], input[type="text"], input[type="search"]') !== null;
}

export function Runner({ port, first, lang, t, onFinished, onError }: Props) {
  const [attempt, setAttempt] = useState<AttemptView | null>(first.attempt);
  const [receivedAt, setReceivedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [moved, setMoved] = useState(!first.ok && first.code === 'EXAM_MOVED');
  const [message, setMessage] = useState('');
  const [announce, setAnnounce] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [strikes, setStrikes] = useState<Record<string, readonly string[]>>({});
  const exits = useRef(0);
  const userNav = useRef(false);
  const announced = useRef<string>('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  const receive = useCallback(
    (out: Outcome, previous: AttemptView | null) => {
      if (!out.ok && out.code === 'EXAM_MOVED') {
        setMoved(true);
        return;
      }
      if (out.attempt) {
        const next = out.attempt;
        if (previous && next.progress.current !== previous.progress.current) {
          if (!userNav.current) setAnnounce(t('run.announceAdvanced', { n: next.progress.current + 1 }));
          headingRef.current?.focus();
        }
        userNav.current = false;
        setMoved(false);
        setAttempt(next);
        setReceivedAt(Date.now());
        if (next.result) onFinished(next);
      }
      setMessage(out.ok ? '' : t(`error.${out.code}`) !== `error.${out.code}` ? t(`error.${out.code}`) : t('error.generic', { code: out.code }));
    },
    [t, onFinished],
  );

  // Os pedidos vão em fila, um de cada vez: a ação do aluno que chega durante outro pedido espera e nunca se perde. Só
  // a conferência (view) fica de fora quando já há pedido na fila, porque a resposta dele já traz a tentativa nova.
  const latest = useRef<AttemptView | null>(first.attempt);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);
  const send = useCallback(
    (action: ExamAction): Promise<void> => {
      if (latest.current === null || (action.action === 'view' && pending.current > 0)) return queue.current;
      pending.current += 1;
      const run = async () => {
        const before = latest.current;
        const n = exits.current;
        exits.current = 0;
        try {
          if (before === null) return;
          const out = await port.act(before.id, action, lang, n);
          // O aparelho que perdeu a prova não grava nada: as saídas vão junto quando ele a retomar.
          if (!out.ok && out.code === 'EXAM_MOVED') exits.current += n;
          if (out.attempt) latest.current = out.attempt;
          receive(out, before);
        } catch {
          exits.current += n;
          onError();
        } finally {
          pending.current -= 1;
        }
      };
      queue.current = queue.current.then(run);
      return queue.current;
    },
    [port, lang, receive, onError],
  );

  // A prova abre com o foco no título da questão (o leitor de tela começa por ela).
  const attemptId = attempt?.id;
  useEffect(() => {
    if (attemptId !== undefined) headingRef.current?.focus();
  }, [attemptId]);

  // A saída da aba: contada aqui, enviada no próximo pedido (um sinal para o professor; nada bloqueia).
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') exits.current += 1;
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  // O relógio da tela (1 s) e a conferência com o servidor (5 s: a troca de aparelho e o envio automático).
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const poll = window.setInterval(() => void send({ action: 'view' }), 5000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [send]);

  const p = attempt?.progress;
  const running = p?.status === 'running' && !moved;
  const elapsed = running ? Math.floor((now - receivedAt) / 1000) : 0;
  const total = p?.remainingTotal == null ? null : Math.max(0, p.remainingTotal - elapsed);
  const question = p?.remainingQuestion == null ? null : Math.max(0, p.remainingQuestion - elapsed);
  const pauseLeft = p?.remainingPause == null ? null : Math.max(0, p.remainingPause - Math.floor((now - receivedAt) / 1000));

  // Um relógio chegou a zero: o servidor decide (fecha e avança, ou envia).
  useEffect(() => {
    if ((running && (total === 0 || question === 0)) || (p?.status === 'paused' && pauseLeft === 0)) void send({ action: 'view' });
  }, [running, total, question, pauseLeft, p?.status, send]);

  // O leitor de tela ouve o tempo total a cada minuto nos últimos 5, e aos 30 e 10 segundos, sem interromper.
  useEffect(() => {
    if (total === null || !running) return;
    const mark = total <= 10 ? '10s' : total <= 30 ? '30s' : total <= 300 && total % 60 === 0 ? `${total / 60}m` : '';
    if (mark === '' || mark === announced.current) return;
    announced.current = mark;
    setAnnounce(mark === '10s' || mark === '30s' ? t('run.announceSeconds', { n: mark === '10s' ? 10 : 30 }) : total === 60 ? t('run.announceOneMinute') : t('run.announceMinutes', { n: total / 60 }));
  }, [total, running, t]);

  const current = attempt ? attempt.questions[p?.current ?? 0] : undefined;
  const slot = p && current ? p.slots[p.current] : undefined;
  const answer: AnswerValue | undefined = current ? attempt?.answers[current.id] : undefined;
  const feedback = current ? attempt?.feedback[current.id] : undefined;
  const config = attempt?.config;
  const locked = !running || slot?.status === 'closed' || (answer !== undefined && config !== undefined && (!config.allowEdit || config.mode === 'study'));
  const canGo = (i: number): boolean => {
    if (!attempt || !p || !config || !running || i < 0 || i >= attempt.questions.length || i === p.current) return false;
    if (p.slots[i].status === 'closed') return false;
    return config.allowBack || i === p.current + 1;
  };
  const go = (i: number) => {
    if (!canGo(i)) return;
    userNav.current = true;
    void send({ action: 'goTo', index: i });
  };
  const choose = (optionId: string, checked: boolean) => {
    if (!current || locked) return;
    if (current.kind === 'single') return void send({ action: 'answer', questionId: current.id, value: optionId });
    const before = Array.isArray(answer) ? answer : [];
    const value = checked ? [...new Set([...before, optionId])] : before.filter((x) => x !== optionId);
    if (value.length > 0) void send({ action: 'answer', questionId: current.id, value });
  };
  const toggleStrike = (optionId: string) => {
    if (!current) return;
    const list = strikes[current.id] ?? [];
    setStrikes({ ...strikes, [current.id]: list.includes(optionId) ? list.filter((x) => x !== optionId) : [...list, optionId] });
  };
  const flag = () => {
    if (current && slot && p?.status !== 'submitted' && !moved) void send({ action: 'mark', questionId: current.id, flagged: !slot.flagged });
  };
  const pauseOrResume = () => {
    if (!config?.allowPause || moved) return;
    if (p?.status === 'paused') void send({ action: 'resume' });
    else if (running && (p?.pausesLeft ?? 0) > 0) void send({ action: 'pause' });
  };

  // As teclas leem a tela que está à vista: o atalho é trocado junto com a mudança da tela (useLayoutEffect), antes de
  // o navegador tratar a próxima tecla. Com o useEffect, o F logo depois do N ainda marcava a questão anterior.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ignoredKey(e) || confirming) return;
      const key = e.key.toLowerCase();
      if (key === 'n') go((p?.current ?? 0) + 1);
      else if (key === 'b') go((p?.current ?? 0) - 1);
      else if (key === 'f') flag();
      else if (key === 'p') pauseOrResume();
      else if (key === 'x') {
        const el = document.activeElement as HTMLElement | null;
        const id = el?.getAttribute('data-option');
        if (id) toggleStrike(id);
      } else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  if (!attempt || !p || !config || !current || !slot) {
    return (
      <section aria-labelledby="moved-heading">
        <p id="moved-heading" role="alert" data-testid="moved">
          {t('run.moved')}
        </p>
        <button type="button" onClick={() => void port.start(first.attempt?.examId ?? '', lang, 0).then((o) => receive(o, null), onError)}>
          {t('run.takeover')}
        </button>
      </section>
    );
  }

  const blockCopy = config.blockCopy ? { onCopy: (e: ClipboardEvent) => e.preventDefault(), onCut: (e: ClipboardEvent) => e.preventDefault(), onContextMenu: (e: MouseEvent) => e.preventDefault() } : {};
  const struck = strikes[current.id] ?? [];
  const keyText = (key: AnswerValue): string => (Array.isArray(key) ? key : [key]).map((id) => current.options.find((o) => o.id === id)?.text ?? id).join(', ');
  const openCount = p.slots.filter((s) => s.status === 'open').length;

  return (
    <section className="runner" aria-labelledby="exam-title" data-testid="runner">
      <p role="status" aria-live="polite" className="sr-only" data-testid="announce">
        {announce}
      </p>
      <header className="runner-bar">
        <h2 id="exam-title">{attempt.title}</h2>
        <dl className="clocks">
          {total !== null && (
            <div data-testid="clock-total">
              <dt>{t('run.totalTime')}</dt>
              <dd>{clock(total)}</dd>
            </div>
          )}
          {question !== null && (
            <div data-testid="clock-question">
              <dt>{t('run.questionTime')}</dt>
              <dd>{clock(question)}</dd>
            </div>
          )}
        </dl>
        {config.allowPause && (
          <button type="button" onClick={pauseOrResume} disabled={moved || (p.status === 'running' && p.pausesLeft === 0)} data-testid="pause">
            {p.status === 'paused' ? t('run.resume') : t('run.pause')}
          </button>
        )}
        {config.allowPause && <span className="muted">{t('run.pausesLeft', { n: p.pausesLeft })}</span>}
      </header>

      {moved && (
        <div className="notice" role="alert" data-testid="moved">
          <p>{t('run.moved')}</p>
          <button type="button" onClick={() => void send({ action: 'takeover' })} data-testid="takeover">
            {t('run.takeover')}
          </button>
        </div>
      )}
      {p.status === 'paused' && !moved && (
        <p className="notice" role="status" data-testid="paused">
          {t('run.paused', { t: clock(pauseLeft ?? 0) })}
        </p>
      )}
      {message !== '' && (
        <p className="notice warn" role="alert" data-testid="message">
          {message}
        </p>
      )}

      <nav aria-label={t('run.map')} className="map">
        <ol>
          {p.slots.map((s, i) => {
            const parts = [t(`run.status.${s.status}`), ...(s.flagged ? [t('run.status.flagged')] : []), ...(i === p.current ? [t('run.status.current')] : [])];
            return (
              <li key={attempt.questions[i].id}>
                <button
                  type="button"
                  className={`map-item ${s.status}${s.flagged ? ' flagged' : ''}`}
                  aria-current={i === p.current ? 'step' : undefined}
                  aria-label={t('run.mapItem', { n: i + 1, status: parts.join(', ') })}
                  disabled={i !== p.current && !canGo(i)}
                  onClick={() => go(i)}
                  data-testid={`map-${i + 1}`}
                >
                  {i + 1}
                  {s.flagged ? ' ⚑' : ''}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {!moved && (
        <article className="question" {...blockCopy} style={config.blockCopy ? { userSelect: 'none' } : undefined} data-testid="question">
          <h3 tabIndex={-1} ref={headingRef} data-testid="question-heading">
            {t('run.question', { n: p.current + 1, total: attempt.questions.length })}
          </h3>
          {config.blockCopy && <p className="muted">{t('run.copyBlocked')}</p>}
          <fieldset disabled={locked}>
            <legend>{current.prompt}</legend>
            <p className="muted">{current.kind === 'single' ? t('run.choose') : t('run.chooseMany')}</p>
            {current.options.map((o) => {
              const checked = current.kind === 'single' ? answer === o.id : Array.isArray(answer) && answer.includes(o.id);
              const isStruck = struck.includes(o.id);
              return (
                <div className={`option${isStruck ? ' struck' : ''}`} key={o.id}>
                  <label>
                    <input
                      type={current.kind === 'single' ? 'radio' : 'checkbox'}
                      name={current.id}
                      value={o.id}
                      checked={checked}
                      data-option={o.id}
                      data-testid={`option-${o.id}`}
                      onChange={(e) => choose(o.id, e.currentTarget.checked)}
                    />
                    <span>
                      {o.text}
                      {isStruck ? ` ${t('run.struck')}` : ''}
                    </span>
                  </label>
                  <button type="button" className="strike" aria-pressed={isStruck} aria-label={t('run.strikeLabel', { text: o.text })} onClick={() => toggleStrike(o.id)} data-testid={`strike-${o.id}`}>
                    {t('run.strike')}
                  </button>
                </div>
              );
            })}
          </fieldset>
          {feedback && (
            <p className={`feedback ${feedback.correct ? 'right' : 'wrong'}`} role="status" data-testid="feedback">
              {feedback.correct ? t('run.right') : t('run.wrong', { key: keyText(feedback.key) })} {feedback.rationale}
            </p>
          )}
          {!feedback && answer !== undefined && config.mode === 'exam' && <p className="muted" data-testid="saved">{t('run.saved')}</p>}
          <div className="actions">
            <button type="button" onClick={() => go(p.current - 1)} disabled={!canGo(p.current - 1)} data-testid="prev">
              {t('run.prev')}
            </button>
            <button type="button" onClick={() => go(p.current + 1)} disabled={!canGo(p.current + 1)} data-testid="next">
              {t('run.next')}
            </button>
            <button type="button" aria-pressed={slot.flagged} onClick={flag} disabled={p.status === 'submitted'} data-testid="flag">
              {t('run.flag')}
            </button>
          </div>
        </article>
      )}

      {!moved && (
        <div className="submit-area">
          {!confirming ? (
            <button type="button" className="primary" onClick={() => setConfirming(true)} disabled={!running} data-testid="submit">
              {t('run.submit')}
            </button>
          ) : (
            <div role="group" aria-label={t('run.confirmSubmit', { open: openCount })} data-testid="confirm">
              <p>{t('run.confirmSubmit', { open: openCount })}</p>
              <button
                type="button"
                className="primary"
                ref={confirmRef}
                onClick={() => {
                  setConfirming(false);
                  void send({ action: 'submit' });
                }}
                data-testid="confirm-yes"
              >
                {t('run.confirmYes')}
              </button>
              <button type="button" onClick={() => setConfirming(false)} data-testid="confirm-no">
                {t('run.confirmNo')}
              </button>
            </div>
          )}
          <p className="muted">
            <a href={`?aparelho=novo&simulado=${encodeURIComponent(attempt.examId)}`} target="_blank" rel="noopener" data-testid="other-device">
              {t('run.otherDevice')}
            </a>{' '}
            {t('run.otherDeviceHint')}
          </p>
        </div>
      )}
    </section>
  );
}

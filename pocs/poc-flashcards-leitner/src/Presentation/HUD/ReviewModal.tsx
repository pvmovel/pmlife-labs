// A janela da revisão, 100% pelo teclado: o Espaço vira o cartão; com o verso à mostra, a ← marca "errei" e a →
// "acertei". O clique e o toque nos botões fazem o mesmo. O verso é anunciado pela região viva (aria-live), e a
// resposta só vale depois de virar: a seta apertada sem querer na frente do cartão não conta.
//
// A fila é tirada quando a janela abre (a sessão do dia); quem decide a caixa e a data é o domínio, pelo `onAnswer`.
import { useEffect, useRef, useState } from 'react';
import type { Card } from '../../Domain/Deck';
import type { Box } from '../../Domain/Leitner';
import { useI18n } from '../i18n/I18n';
import { formatDay } from '../format';
import { Modal } from './Modal';

export interface QueueItem {
  card: Card;
  /** A caixa em que o cartão estava; sem ela, é novo. */
  box?: Box;
}

export interface Outcome {
  box: Box;
  due: string;
}

interface Props {
  deckTitle: string;
  queue: QueueItem[];
  onAnswer: (cardId: string, correct: boolean) => Outcome;
  onClose: () => void;
}

export function ReviewModal({ deckTitle, queue, onAnswer, onClose }: Props) {
  const { t, language } = useI18n();
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [score, setScore] = useState({ right: 0, wrong: 0 });
  const [moved, setMoved] = useState('');
  const cardRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const item = queue[index];
  const done = !item;
  // No fim da fila o cartão some: o foco vai para o "Fechar" do resumo, e não para o corpo da página.
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  const flip = () => setFlipped(true);
  const respond = (correct: boolean) => {
    if (!item || !flipped) return;
    const outcome = onAnswer(item.card.id, correct);
    setMoved(t('review.moved', { n: outcome.box, date: formatDay(outcome.due, language) }));
    setScore((s) => (correct ? { ...s, right: s.right + 1 } : { ...s, wrong: s.wrong + 1 }));
    setFlipped(false);
    setIndex((i) => i + 1);
    cardRef.current?.focus();
  };

  // As teclas da revisão. O Espaço num botão continua sendo o clique do botão (o "Fechar" não vira o cartão).
  const keys = useRef({ flip, respond, flipped, done });
  keys.current = { flip, respond, flipped, done };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || keys.current.done) return;
      const onButton = (e.target as HTMLElement | null)?.tagName === 'BUTTON';
      if (e.key === ' ' && !onButton && !keys.current.flipped) {
        e.preventDefault();
        keys.current.flip();
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && keys.current.flipped) {
        e.preventDefault();
        keys.current.respond(e.key === 'ArrowRight');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <Modal title={t('review.title', { deck: deckTitle })} onClose={onClose}>
      {done ? (
        <div className="done" data-testid="review-done">
          <h3>{t('review.doneTitle')}</h3>
          <p role="status">{t('review.done', score)}</p>
          <p className="muted small">{moved}</p>
          <button ref={doneRef} type="button" data-autofocus onClick={onClose}>
            {t('review.close')}
          </button>
        </div>
      ) : (
        <>
          <p className="review-meta">
            <span data-testid="review-progress">{t('review.progress', { i: index + 1, n: queue.length })}</span>
            <span className="tag" data-testid="review-box">{item.box ? t('review.box', { n: item.box }) : t('review.fresh')}</span>
          </p>
          <div
            ref={cardRef}
            className={`card${flipped ? ' flipped' : ''}`}
            tabIndex={0}
            data-autofocus
            role="group"
            aria-label={t('review.front')}
            data-testid="card"
            data-card={item.card.id}
          >
            <p className="face-label">{t('review.front')}</p>
            <p className="front">{item.card.front[language]}</p>
            <div aria-live="polite" data-testid="card-back">
              {flipped && (
                <>
                  <p className="face-label">{t('review.back')}</p>
                  <p className="back">{item.card.back[language]}</p>
                </>
              )}
            </div>
          </div>
          <div className="answers">
            {flipped ? (
              <>
                <button type="button" className="wrong" aria-keyshortcuts="ArrowLeft" onClick={() => respond(false)}>
                  <kbd className="keys-hint">←</kbd> {t('review.wrong')}
                </button>
                <button type="button" className="right" aria-keyshortcuts="ArrowRight" onClick={() => respond(true)}>
                  {t('review.right')} <kbd className="keys-hint">→</kbd>
                </button>
              </>
            ) : (
              <button type="button" aria-keyshortcuts="Space" onClick={flip}>
                {t('review.flip')} <kbd className="keys-hint">{t('review.space')}</kbd>
              </button>
            )}
          </div>
          <p className="muted small keys-hint">{t('review.hint')}</p>
          <p className="muted small" aria-live="polite" data-testid="moved">
            {moved}
          </p>
        </>
      )}
    </Modal>
  );
}

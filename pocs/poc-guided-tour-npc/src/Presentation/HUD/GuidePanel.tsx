// O painel da guia (US111): fica no canto e não é modal, então o visitante anda e olha em volta com o tour aberto.
// Mostra o retrato e o nome da guia, "Parada 3 de 6", o título e o texto da parada e os botões Anterior (B), Próxima
// (N) e Sair (R); no fim, Recomeçar e Sair. O texto fica numa região aria-live: o leitor de tela lê cada parada quando
// o visitante chega nela. O clique e o toque nos botões valem tanto quanto as teclas.
import { useId } from 'react';
import type { TourState } from '../../Domain/Tour';
import { useI18n } from '../i18n/I18n';
import { GuidePortrait } from './GuidePortrait';

interface Props {
  state: TourState;
  count: number;
  guideName: string;
  /** O título e o texto da parada `index`, no idioma da página. */
  stopText: (index: number) => { title: string; text: string };
  /** No toque, as teclas não aparecem nos botões. */
  touch: boolean;
  onPrev: () => void;
  onNext: () => void;
  onExit: () => void;
  onRestart: () => void;
}

export function GuidePanel({ state, count, guideName, stopText, touch, onPrev, onNext, onExit, onRestart }: Props) {
  const { t } = useI18n();
  const nameId = useId();
  if (state.status === 'off') return null;
  const index = state.status === 'end' ? null : state.index;
  const key = (k: string) => (touch ? null : <kbd>{k}</kbd>);
  const stop = index === null ? null : stopText(index);
  return (
    <aside className="guide" data-testid="guide-panel" data-status={state.status} aria-labelledby={nameId}>
      <div className="guide-head">
        <GuidePortrait />
        <div className="guide-who">
          <strong id={nameId}>
            {t('tour.region')} · {guideName}
          </strong>
          {index !== null && <span data-testid="tour-progress">{t('tour.progress', { n: index + 1, total: count })}</span>}
        </div>
      </div>
      <div className="guide-text" aria-live="polite" data-testid="guide-live">
        {state.status === 'traveling' && stop && <p className="muted">{t('tour.traveling', { n: state.index + 1, title: stop.title })}</p>}
        {state.status === 'at' && stop && (
          <>
            <h2>{stop.title}</h2>
            <p>{stop.text}</p>
          </>
        )}
        {state.status === 'end' && (
          <>
            <h2>{t('tour.endTitle')}</h2>
            <p>{t('tour.endText', { total: count })}</p>
          </>
        )}
      </div>
      <div className="guide-actions">
        {state.status === 'end' ? (
          <>
            <button type="button" onClick={onPrev}>
              {t('tour.prev')} {key('B')}
            </button>
            <button type="button" className="primary" onClick={onRestart}>
              {t('tour.restart')}
            </button>
            <button type="button" onClick={onExit}>
              {t('tour.finish')} {key('N')}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onPrev} disabled={index === 0}>
              {t('tour.prev')} {key('B')}
            </button>
            <button type="button" className="primary" onClick={onNext}>
              {t('tour.next')} {key('N')}
            </button>
            <button type="button" onClick={onExit}>
              {t('tour.exit')} {key('R')}
            </button>
            {index !== null && index > 0 && (
              <button type="button" className="link" onClick={onRestart}>
                {t('tour.restart')}
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

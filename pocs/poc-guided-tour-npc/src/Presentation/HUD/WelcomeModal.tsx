// A janela de boas-vindas da vitrine: oferece o tour ("Fazer o tour", ou "Continuar o tour" de onde o visitante parou)
// e "Explorar sozinho". É modal: o foco começa no tour, o Tab circula pelos botões e o Esc fecha.
import { useEffect, useId, useRef } from 'react';
import { useI18n } from '../i18n/I18n';

export function WelcomeModal({ count, resumeAt, onTour, onClose }: { count: number; resumeAt: number; onTour: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const buttons = () => [...(box.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    buttons()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab') {
        const list = buttons();
        const at = list.indexOf(document.activeElement as HTMLButtonElement);
        const next = (at + (e.shiftKey ? -1 : 1) + list.length) % list.length;
        e.preventDefault();
        list[next]?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop">
      <div ref={box} className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="welcome">
        <div className="modal-body">
          <h2 id={titleId}>{t('welcome.title')}</h2>
          <p>{t('welcome.text', { count })}</p>
          <div className="modal-actions">
            <button type="button" className="primary" onClick={onTour}>
              {resumeAt > 0 ? t('welcome.resume', { n: resumeAt + 1 }) : t('welcome.start')}
            </button>
            <button type="button" onClick={onClose}>
              {t('welcome.explore')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

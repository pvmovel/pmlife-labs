// A ajuda (H): as teclas da sala. Esc ou H fecham; o foco vai para o "Fechar".
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { useI18n } from '../i18n/I18n';

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key.toLowerCase() === 'h' || e.key === 'Tab') {
      e.preventDefault();
      if (e.key !== 'Tab') onClose();
    }
  };
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="help" onKeyDown={onKeyDown}>
        <div className="modal-head">
          <h2 id={titleId}>{t('help.title')}</h2>
          <button ref={close} type="button" className="modal-close" onClick={onClose}>
            {t('help.close')} <kbd>Esc</kbd>
          </button>
        </div>
        <div className="modal-body">
          <ul className="keys" data-testid="help-keys">
            <li>{t('help.move')}</li>
            <li>{t('help.use')}</li>
            <li>{t('help.help')}</li>
            <li>{t('help.click')}</li>
            <li>{t('help.touch')}</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

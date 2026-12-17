// A confirmação do Salvar quando a lista nova tira alunos do personagem deles (US91). O foco abre no "Voltar" (o caminho
// seguro), o Tab fica dentro da janela e o Esc volta.
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useI18n } from './I18n';

export function ConfirmDialog({ body, onConfirm, onCancel }: { body: string; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      (document.activeElement === cancelRef.current ? okRef : cancelRef).current?.focus();
    }
  };

  return (
    <div className="backdrop">
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body" className="dialog" onKeyDown={onKeyDown} data-testid="confirm">
        <h2 id="confirm-title">{t('confirm.title')}</h2>
        <p id="confirm-body">{body}</p>
        <div className="actions">
          <button ref={cancelRef} type="button" onClick={onCancel} data-testid="confirm-cancel">
            {t('confirm.cancel')}
          </button>
          <button ref={okRef} type="button" className="primary" onClick={onConfirm} data-testid="confirm-ok">
            {t('confirm.ok')}
          </button>
        </div>
      </div>
    </div>
  );
}

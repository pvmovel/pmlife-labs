// O aviso antes de sair do campus (US81): a placa com a ação "site" não abre o link direto. Primeiro, esta janela do
// próprio app (nunca o window.confirm, que trava a página) mostra o domínio em destaque; o foco começa em "Cancelar",
// Esc fecha, e o Tab circula só entre os dois botões. "Abrir" abre o site em outra aba com noopener e noreferrer: a
// página aberta não alcança o campus (window.opener) nem recebe o endereço de onde o aluno veio.
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { useI18n } from '../i18n/I18n';

export interface SiteNoticeProps {
  /** O endereço já conferido (checkSiteLink). */
  href: string;
  domain: string;
  /** O texto alternativo da placa, para o aluno saber de onde veio o link. */
  signName: string;
  onClose: () => void;
  /** Quem abre a aba (o window.open; os testes passam um falso). */
  openTab?: (href: string) => void;
}

export const openInNewTab = (href: string): void => void window.open(href, '_blank', 'noopener,noreferrer');

export function SiteNotice({ href, domain, signName, onClose, openTab = openInNewTab }: SiteNoticeProps) {
  const { t } = useI18n();
  const titleId = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      (document.activeElement === cancel.current ? confirm : cancel).current?.focus();
    }
  };
  return (
    <div className="modal-backdrop">
      <div className="modal notice" role="alertdialog" aria-modal="true" aria-labelledby={titleId} data-testid="site-notice" onKeyDown={onKeyDown}>
        <div className="modal-body">
          <h2 id={titleId}>{t('notice.title')}</h2>
          <p>{t('notice.from', { sign: signName })}</p>
          <p className="notice-domain">
            <strong data-testid="site-domain">{domain}</strong>
          </p>
          <p className="muted">{t('notice.body')}</p>
          <div className="group notice-actions">
            <button ref={cancel} type="button" onClick={onClose}>
              {t('notice.cancel')} <kbd>Esc</kbd>
            </button>
            <button
              ref={confirm}
              type="button"
              className="primary"
              onClick={() => {
                openTab(href);
                onClose();
              }}
            >
              {t('notice.open', { domain })}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

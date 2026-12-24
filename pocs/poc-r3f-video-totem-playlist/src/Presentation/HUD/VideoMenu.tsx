// O menu dos vídeos de um totem (US120), no padrão dos Portais e do elevador do PMLife: os números escolhem na hora
// (1 a 9, e o 0 para o 10º), as setas andam pela lista e o Enter escolhe; o clique e o toque também valem. Cada linha
// mostra o número, o título e o endereço do vídeo (a plataforma e o link), para o aluno saber o que vai abrir. O Esc
// fecha. Ao voltar do player, o foco fica no vídeo que acabou de tocar.
import { useEffect, useId, useRef } from 'react';
import { digitOf, indexOfDigit, type VideoChoice } from '../../Domain/Playlist';
import { sourceOf } from '../../Domain/VideoSource';
import { useI18n } from '../i18n/I18n';

/** O dígito de uma tecla, da fileira de cima ou do teclado numérico (pelo `code`, que não muda com o Shift). */
function digitOfKey(e: KeyboardEvent): string | null {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  if (m) return m[1];
  return /^[0-9]$/.test(e.key) ? e.key : null;
}

export function VideoMenu({
  title,
  choices,
  titleOf,
  last,
  onPick,
  onClose,
}: {
  /** O título do totem. */
  title: string;
  choices: readonly VideoChoice[];
  /** O texto de uma chave do documento. */
  titleOf: (key: string) => string;
  /** O vídeo que acabou de tocar (o foco volta para ele). */
  last: number | null;
  onPick: (index: number) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const items = () => [...(box.current?.querySelectorAll<HTMLButtonElement>('[data-testid="video-choice"]') ?? [])];

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    items()[last ?? 0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      const digit = digitOfKey(e);
      if (digit !== null) {
        const index = indexOfDigit(digit, choices.length);
        if (index !== null) {
          e.preventDefault();
          onPick(index);
        }
        return;
      }
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      const move = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key];
      if (move !== undefined) {
        e.preventDefault();
        const next = move === -Infinity ? 0 : move === Infinity ? list.length - 1 : (Math.max(at, 0) + move + list.length) % list.length;
        list[next]?.focus();
      } else if (e.key === 'Tab') {
        // O foco fica no menu: o Tab anda pela lista e dá a volta.
        e.preventDefault();
        list[(Math.max(at, 0) + (e.shiftKey ? -1 : 1) + list.length) % list.length]?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
    // O foco inicial só na abertura; as escolhas não mudam com o menu aberto.
  }, []);

  return (
    <div ref={box} className="menu-overlay" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="video-menu">
      <div className="menu-card">
        <header className="menu-head">
          <h2 id={titleId}>{t('menu.title', { title })}</h2>
          <button type="button" className="video-close" onClick={onClose}>
            {t('hud.close')} <kbd>Esc</kbd>
          </button>
        </header>
        <p className="muted">{t('menu.intro', { count: choices.length })}</p>
        <ol className="menu-list" aria-label={t('menu.title', { title })}>
          {choices.map((c, i) => {
            const source = sourceOf(c.video);
            return (
              <li key={i}>
                <button type="button" data-testid="video-choice" data-digit={digitOf(i)} data-provider={c.video.provider} onClick={() => onPick(i)}>
                  <kbd aria-hidden="true">{digitOf(i)}</kbd>
                  <span className="menu-text">
                    <strong>{titleOf(c.titleKey)}</strong>
                    <span className="menu-address">
                      {source.label} · {source.link(c.video)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <p className="muted small">{t('menu.keys')}</p>
      </div>
    </div>
  );
}

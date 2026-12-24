// A tela cheia do vídeo: por cima da cena, só o básico do PMLife (a marca, o título, o botão de voltar e a moldura); o
// resto é o player da plataforma, com o mínimo de rastreamento. Cada plataforma (VideoSource) sabe a origem do player,
// o que repetir enquanto o vídeo carrega e como ler o "pronto" e o erro; sem resposta a tempo, aparece o aviso, com o
// link da página do vídeo quando a plataforma tem. US120: vindo do menu do totem, o Esc e o botão voltam ao menu.
// O foco fica preso na janela e volta para onde estava ao fechar.
import { useEffect, useId, useRef } from 'react';
import type { PlaybackEvent, PlaybackState } from '../../Domain/Playback';
import { sourceOf, type VideoRef } from '../../Domain/VideoSource';
import { useI18n } from '../i18n/I18n';

const FOCUSABLE = 'a[href], button:not([disabled]), iframe';

export function VideoOverlay({
  playback,
  video,
  title,
  fromMenu,
  onPlayback,
  onBack,
  timeoutMs,
}: {
  playback: PlaybackState;
  video: VideoRef;
  title: string;
  /** O vídeo foi escolhido no menu do totem: o botão diz "Voltar aos vídeos". */
  fromMenu: boolean;
  onPlayback: (e: PlaybackEvent) => void;
  /** O Esc e o botão: voltam ao menu (vindo dele) ou à sala. */
  onBack: () => void;
  /** Quanto esperar o player responder antes do aviso. */
  timeoutMs: number;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const source = sourceOf(video);
  const src = source.embedUrl(video, window.location.origin);
  const origin = source.playerOrigin(video);
  const listen = source.listenMessage(video);

  // Ouve o player (só da origem dele e do iframe dele) e desiste depois do prazo.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow) return;
      const signal = source.read(e.data);
      if (signal) onPlayback(signal);
    };
    window.addEventListener('message', onMessage);
    const timer = window.setTimeout(() => onPlayback({ type: 'timeout' }), timeoutMs);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
    };
  }, [source, origin, onPlayback, timeoutMs, src]);

  // O pedido para o player avisar se repete enquanto o vídeo carrega (o primeiro pode chegar cedo demais).
  const loading = playback.status === 'loading';
  useEffect(() => {
    if (!loading || listen === null) return;
    const timer = window.setInterval(() => frame.current?.contentWindow?.postMessage(listen, origin), 250);
    return () => window.clearInterval(timer);
  }, [loading, listen, origin]);

  // Foco preso na janela; Esc volta; ao fechar, o foco volta para onde estava.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onBack();
        return;
      }
      if (e.key !== 'Tab' || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const [first, last] = [items[0], items[items.length - 1]];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [onBack]);

  const watch = source.watchUrl(video);
  return (
    <div ref={box} className="video-overlay" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="video-overlay" data-status={playback.status} data-provider={video.provider}>
      <header className="video-head">
        <span className="video-brand" aria-hidden="true">
          {t('player.brand')}
        </span>
        <h2 id={titleId}>{t('player.label', { title })}</h2>
        <button type="button" className="video-close" onClick={onBack} data-autofocus>
          {t(fromMenu ? 'player.backToMenu' : 'hud.close')} <kbd>Esc</kbd>
        </button>
      </header>
      <div className="video-frame">
        {playback.status === 'failed' ? (
          <div className="video-failed" role="alert">
            <p>{t(`player.failed.${playback.reason}`, { platform: source.label })}</p>
            {watch && (
              <a className="btn" href={watch} target="_blank" rel="noopener noreferrer">
                {t('player.openOn', { platform: source.label })}
              </a>
            )}
          </div>
        ) : (
          <>
            {playback.status === 'loading' && (
              <p className="video-loading" role="status">
                {t('player.loading')}
              </p>
            )}
            <iframe
              ref={frame}
              src={src}
              title={t('player.frameTitle', { platform: source.label, title })}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </>
        )}
      </div>
      <p className="video-privacy">{t('player.privacy')}</p>
    </div>
  );
}

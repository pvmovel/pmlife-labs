// A página da PoC (US81): a sala 3D com as placas de imagem (React.lazy). Perto de uma placa COM ação, o aviso oferece
// "Abrir" (E, clique ou toque): o arquivo da biblioteca abre em outra aba, e o site só depois do aviso com o domínio. A
// placa sem ação não oferece nada. O H abre a ajuda. Abaixo, o editor do admin: a placa na parede ou no chão, a imagem
// (enviada ou por link), o texto alternativo e a ação; a sala só muda se o domínio não achar problema.
import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { STILL } from '../Domain/TouchJoystick';
import type { MoveInput } from '../Domain/Movement';
import { actionOf, isActionSign, placementOf, toRoom, type Room, type RoomItem } from '../Domain/Room';
import { checkSiteLink } from '../Domain/SiteLink';
import roomData from '../Content/room.json';
import { useGameHotkeys } from './hooks/useGameHotkeys';
import { HelpDialog } from './HUD/HelpDialog';
import { SignEditor } from './HUD/SignEditor';
import { openInNewTab, SiteNotice } from './HUD/SiteNotice';
import { TouchJoystick } from './HUD/TouchJoystick';
import { textOf, useI18n, type Language } from './i18n/I18n';
import { asLibrary, SAMPLE_FILES, type LibraryEntry } from './library';

const RoomCanvas = lazy(() => import('./Engine3D/RoomCanvas'));

// A sala de exemplo é conferida ao abrir a página, contra a biblioteca: conteúdo inválido falha aqui, não na aula.
const SAMPLE = toRoom(roomData, asLibrary(SAMPLE_FILES));
const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'pt-BR', label: 'PT' },
  { id: 'en-US', label: 'EN' },
];
const isCoarsePointer = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

declare global {
  interface Window {
    /** Quadros desenhados pela cena (o e2e confere que ela para com uma janela aberta). */
    __frames?: number;
  }
}

type SiteTarget = { href: string; domain: string; signName: string };

export function App({ openTab = openInNewTab }: { openTab?: (href: string) => void } = {}) {
  const { language, setLanguage, t } = useI18n();
  const [room, setRoom] = useState<Room>(SAMPLE);
  const [files, setFiles] = useState<readonly LibraryEntry[]>(SAMPLE_FILES);
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const [site, setSite] = useState<SiteTarget | null>(null);
  const [help, setHelp] = useState(false);
  const [said, setSaid] = useState('');
  const paused = site !== null || help;
  const [touch] = useState(isCoarsePointer);
  const joystick = useRef<MoveInput>(STILL);
  const readJoystick = useCallback(() => joystick.current, []);
  const onFrame = useCallback(() => {
    window.__frames = (window.__frames ?? 0) + 1;
  }, []);

  const byId = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);
  const nameOf = useCallback((item: RoomItem) => (item.kind === 'sign' ? textOf(item.alt, language) : item.textKey ? t(item.textKey) : item.id), [language, t]);
  const nearby = room.items.find((i) => i.id === nearbyId && isActionSign(i)) ?? null;

  const use = useCallback(
    (id: string) => {
      const sign = room.items.find((i) => i.id === id);
      if (!sign || !isActionSign(sign)) return;
      const action = actionOf(sign);
      if (action.kind === 'file') {
        const file = byId.get(action.fileId);
        if (!file) return;
        openTab(file.url);
        setSaid(t('hud.fileOpened', { name: file.name }));
      } else if (action.kind === 'site') {
        // O link já foi conferido ao publicar; conferir de novo aqui custa nada e nunca abre um link fora da regra.
        const link = checkSiteLink(action.url);
        if (link.ok) setSite({ href: link.href, domain: link.domain, signName: nameOf(sign) });
      }
    },
    [room, byId, openTab, t, nameOf],
  );

  useGameHotkeys(
    useCallback(
      (key) => {
        if (key === 'help') setHelp(true);
        else if (nearbyId) use(nearbyId);
      },
      [nearbyId, use],
    ),
    !paused,
  );

  const onWall = room.items.filter((i) => placementOf(i) === 'wall').length;
  const nearbyAction = nearby ? actionOf(nearby).kind : null;

  return (
    <main className="page">
      <nav className="labs-nav" aria-label="PMLife Labs">
        <a className="btn" href="../../../">
          {t('nav.back')}
        </a>
        <a className="btn" href="../../../catalogo/poc-r3f-image-sign-action/">
          {t('nav.docs')}
        </a>
      </nav>
      <p className="eyebrow">{t('page.eyebrow')}</p>
      <h1>{t('page.title')}</h1>
      <p className="lead">{t('page.lead')}</p>
      <div className="controls">
        <div className="group" role="group" aria-label={t('page.language')}>
          {LANGUAGES.map((l) => (
            <button key={l.id} type="button" aria-pressed={language === l.id} onClick={() => setLanguage(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setHelp(true)}>
          {t('help.open')} {!touch && <kbd>H</kbd>}
        </button>
      </div>
      <div className="scene" data-testid="scene" data-paused={paused || undefined}>
        <Suspense fallback={<p className="loader" role="status">{t('page.loading')}</p>}>
          <RoomCanvas
            key={`${room.halfSize}:${room.doorX}`}
            room={room}
            files={byId}
            labelOf={t}
            ariaLabel={t('page.sceneLabel', { size: room.halfSize * 2, walls: onWall, floor: room.items.length - onWall, titles: room.items.map(nameOf).join('; ') })}
            paused={paused}
            nearbyId={nearbyId}
            onNearbyChange={setNearbyId}
            onPick={use}
            touchInput={readJoystick}
            onFrame={onFrame}
          />
        </Suspense>
        {nearby && !paused && (
          <div className="prompt-region" aria-live="polite">
            <div className="prompt" data-testid="sign-prompt">
              <strong>{t('hud.nearSign')}</strong>
              <span>{nameOf(nearby)}</span>
              <div className="prompt-actions">
                <button type="button" onClick={() => use(nearby.id)}>
                  {t(nearbyAction === 'site' ? 'hud.openSite' : 'hud.openFile')} {!touch && <kbd>E</kbd>}
                </button>
              </div>
            </div>
          </div>
        )}
        {touch && !paused && <TouchJoystick inputRef={joystick} />}
      </div>
      <p className="sr-only" role="status" aria-live="polite" data-testid="said">
        {said}
      </p>
      {site && <SiteNotice {...site} onClose={() => setSite(null)} openTab={openTab} />}
      {help && <HelpDialog onClose={() => setHelp(false)} />}
      <section className="card">
        <h2>{t('page.keysTitle')}</h2>
        <ul className="keys">
          <li>{t('help.move')}</li>
          <li>{t('help.use')}</li>
          <li>{t('help.help')}</li>
        </ul>
        <p className="muted">
          {t('page.nearby')}: <strong data-testid="nearby">{nearby ? nameOf(nearby) : t('page.nobody')}</strong>
        </p>
      </section>
      <SignEditor room={room} files={files} onPublish={setRoom} onAddFile={(f) => setFiles((all) => [...all, f])} />
    </main>
  );
}

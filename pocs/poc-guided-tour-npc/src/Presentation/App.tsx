// A página da PoC (US111): o mundo 3D (React.lazy), a janela de boas-vindas com "Fazer o tour", o painel da guia e o
// teleporte de parada em parada. O R abre e fecha o tour, o N vai à próxima parada, o B volta uma; o E entra na sala do
// prédio em foco e o Esc sai dela. O `?tour=1` começa o tour sozinho (o link que o Portal vai usar). A parada em que o
// visitante está fica no localStorage: o R reabre o tour nela.
import { lazy, Suspense, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { STILL } from '../Domain/TouchJoystick';
import type { MoveInput } from '../Domain/Movement';
import { resumeIndex, savedStop, stopArrival, stopIndex, toTour, tourOpen, tourReducer, TOUR_OFF, type TourEvent, type TourState } from '../Domain/Tour';
import { buildingOf, cityOf, enterRoom, leaveRoom, toWorld, type Place } from '../Domain/World';
import worldData from '../Content/world.json';
import tourData from '../Content/tour.json';
import type { Spawn } from './Engine3D/WorldCanvas';
import { useGameHotkeys, type GameHotkey } from './hooks/useGameHotkeys';
import { GuidePanel } from './HUD/GuidePanel';
import { TouchJoystick } from './HUD/TouchJoystick';
import { WelcomeModal } from './HUD/WelcomeModal';
import { useI18n, type Language } from './i18n/I18n';

const WorldCanvas = lazy(() => import('./Engine3D/WorldCanvas'));

// O mundo e o roteiro de exemplo são conferidos ao abrir a página: conteúdo inválido falha aqui, não no meio do tour.
const WORLD = toWorld(worldData);
const TOUR = toTour(tourData, WORLD);
const COUNT = TOUR.stops.length;
/** Onde a parada do tour fica guardada para retomar. */
export const STORAGE_KEY = 'pmlife-labs.tour.stop';
const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'pt-BR', label: 'PT' },
  { id: 'en-US', label: 'EN' },
];
const params = () => new URLSearchParams(window.location.search);
/** Quanto dura o escurecer da tela no teleporte. A demo aceita `?fade=` (o e2e usa um valor curto). */
const FADE_MS = Number(params().get('fade')) || 450;
const isCoarsePointer = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
const readSaved = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};
const writeSaved = (value: number | null) => {
  try {
    if (value === null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, String(value));
  } catch {
    // Sem localStorage (navegação privada restrita), o tour só não retoma.
  }
};
const reduce = (state: TourState, event: TourEvent) => tourReducer(state, event, COUNT);

declare global {
  interface Window {
    /** Quadros desenhados pela cena (o e2e confere que ela está viva). */
    __frames?: number;
  }
}

export function App({ fadeMs = FADE_MS }: { fadeMs?: number } = {}) {
  const { language, setLanguage, t } = useI18n();
  const [autoTour] = useState(() => params().get('tour') === '1');
  const [welcome, setWelcome] = useState(!autoTour);
  const [tour, send] = useReducer(reduce, TOUR_OFF);
  const [place, setPlace] = useState<Place>({ city: WORLD.cities[0].id, room: null });
  const [spawn, setSpawn] = useState<Spawn>({ at: WORLD.cities[0].start, key: 0 });
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const [touch] = useState(isCoarsePointer);
  const joystick = useRef<MoveInput>(STILL);
  const readJoystick = useCallback(() => joystick.current, []);
  const onFrame = useCallback(() => {
    window.__frames = (window.__frames ?? 0) + 1;
  }, []);

  const worldText = useCallback((key: string) => WORLD.texts[language][key] ?? key, [language]);
  const tourText = useCallback((key: string) => TOUR.texts[language][key] ?? key, [language]);
  const stopText = useCallback((i: number) => ({ title: tourText(TOUR.stops[i].titleKey), text: tourText(TOUR.stops[i].textKey) }), [tourText]);

  const go = useCallback((to: { place: Place; spawn: Spawn['at'] }) => {
    setPlace(to.place);
    setSpawn((s) => ({ at: to.spawn, key: s.key + 1 }));
  }, []);

  // O teleporte: a tela escurece, o avatar vai para a parada e a tela clareia com o painel no texto dela.
  useEffect(() => {
    if (tour.status !== 'traveling') return;
    const id = window.setTimeout(() => {
      go(stopArrival(WORLD, TOUR.stops[tour.index]));
      send({ type: 'arrived' });
    }, fadeMs);
    return () => window.clearTimeout(id);
  }, [tour, fadeMs, go]);

  // Onde parou: a parada em que o visitante está; no fim, nada (o próximo tour começa do início).
  useEffect(() => {
    const value = savedStop(tour);
    if (value !== undefined) writeSaved(value);
  }, [tour]);

  // O link com ?tour=1 começa o tour na 1ª parada.
  useEffect(() => {
    if (autoTour) send({ type: 'start', index: 0 });
  }, [autoTour]);

  const startTour = useCallback((index = resumeIndex(readSaved(), COUNT)) => {
    setWelcome(false);
    send({ type: 'start', index });
  }, []);
  const next = useCallback(() => send({ type: 'next' }), []);
  const prev = useCallback(() => send({ type: 'prev' }), []);
  const exit = useCallback(() => send({ type: 'exit' }), []);
  const restart = useCallback(() => send({ type: 'start', index: 0 }), []);
  const closeWelcome = useCallback(() => setWelcome(false), []);

  const city = cityOf(WORLD, place.city)!;
  const inRoom = buildingOf(city, place.room);
  const nearbyBuilding = !inRoom ? buildingOf(city, nearbyId) : undefined;
  const nearbyItem = inRoom?.room?.items.find((it) => it.id === nearbyId);
  const enter = useCallback(
    (buildingId: string) => {
      const to = enterRoom(WORLD, place.city, buildingId);
      if (to) go(to);
      return !!to;
    },
    [place.city, go],
  );
  const leave = useCallback(() => {
    const to = leaveRoom(WORLD, place);
    if (to) go(to);
    return !!to;
  }, [place, go]);

  const onHotkey = useCallback(
    (key: GameHotkey): boolean => {
      switch (key) {
        case 'tour':
          if (tourOpen(tour)) exit();
          else startTour();
          return true;
        case 'next':
          if (!tourOpen(tour)) return false;
          next();
          return true;
        case 'back':
          if (!tourOpen(tour)) return false;
          prev();
          return true;
        case 'enter':
          return !!nearbyBuilding && enter(nearbyBuilding.id);
        case 'leave':
          // O Esc dentro da sala sai da sala, e não do tour.
          return !!inRoom && leave();
      }
    },
    [tour, exit, startTour, next, prev, nearbyBuilding, enter, inRoom, leave],
  );
  useGameHotkeys(onHotkey, !welcome);

  // A parada destaca o prédio dela (na cidade) ou o objeto do recurso dela (na sala).
  const index = stopIndex(tour);
  const stop = index === null ? null : TOUR.stops[index];
  const highlightId =
    stop && stop.city === place.city ? (inRoom ? (inRoom.room?.items.find((it) => it.kind === stop.feature)?.id ?? null) : (stop.building ?? null)) : null;
  const placeName = inRoom ? t('page.inRoom', { city: worldText(city.nameKey), room: worldText(inRoom.labelKey) }) : worldText(city.nameKey);
  const ariaLabel = inRoom
    ? t('page.roomLabel', { place: placeName, names: (inRoom.room?.items ?? []).map((it) => worldText(it.labelKey)).join(', ') })
    : t('page.sceneLabel', { place: placeName, names: city.buildings.map((b) => worldText(b.labelKey)).join(', ') });
  const traveling = tour.status === 'traveling';

  return (
    <main className="page">
      <nav className="labs-nav">
        <a className="btn" href="../../">
          {t('nav.back')}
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
        {!tourOpen(tour) && (
          <button type="button" className="primary" data-testid="open-tour" onClick={() => startTour()}>
            {t('page.openTour')} {!touch && <kbd>R</kbd>}
          </button>
        )}
      </div>
      <div className="stage">
        <div className="scene" data-testid="scene">
          <p className="place" data-testid="place" data-city={place.city} data-room={place.room ?? ''}>
            {placeName}
          </p>
          <Suspense fallback={<p className="loader" role="status">{t('page.loading')}</p>}>
            <WorldCanvas
              world={WORLD}
              place={place}
              spawn={spawn}
              labelOf={worldText}
              ariaLabel={ariaLabel}
              highlightId={highlightId}
              nearbyId={nearbyId}
              onNearbyChange={setNearbyId}
              onPick={(id) => void enter(id)}
              active={!traveling && !welcome}
              touchInput={readJoystick}
              onFrame={onFrame}
            />
          </Suspense>
          <div className="fade" data-testid="fade" data-active={traveling || undefined} style={{ transitionDuration: `${fadeMs}ms` }} aria-hidden="true" />
          {!traveling && (nearbyBuilding || nearbyItem || inRoom) && (
            <div className="prompt-region" aria-live="polite">
              <div className="prompt" data-testid="prompt">
                {nearbyBuilding && (
                  <>
                    <strong>{t('hud.building')}</strong>
                    <span>{worldText(nearbyBuilding.labelKey)}</span>
                  </>
                )}
                {nearbyItem && (
                  <>
                    <strong>{t('hud.item')}</strong>
                    <span>{worldText(nearbyItem.labelKey)}</span>
                  </>
                )}
                <div className="prompt-actions">
                  {nearbyBuilding?.room && (
                    <button type="button" onClick={() => enter(nearbyBuilding.id)}>
                      {t('hud.enter')} {!touch && <kbd>E</kbd>}
                    </button>
                  )}
                  {inRoom && (
                    <button type="button" className="prompt-secondary" onClick={leave}>
                      {t('hud.leave')} {!touch && <kbd>Esc</kbd>}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          {touch && !traveling && <TouchJoystick inputRef={joystick} />}
        </div>
        <GuidePanel state={tour} count={COUNT} guideName={tourText(TOUR.guide.nameKey)} stopText={stopText} touch={touch} onPrev={prev} onNext={next} onExit={exit} onRestart={restart} />
      </div>
      <section className="card">
        <h2>{t('page.keysTitle')}</h2>
        <ul className="keys">
          <li>{t('page.keysMove')}</li>
          <li>{t('page.keysTour')}</li>
          <li>{t('page.keysRoom')}</li>
          <li>{t('page.keysTouch')}</li>
        </ul>
      </section>
      <section className="card">
        <label className="notes">
          <strong>{t('page.notes')}</strong>
          <span className="muted small">{t('page.notesHint')}</span>
          <textarea data-testid="notes" rows={3} />
        </label>
      </section>
      {welcome && <WelcomeModal count={COUNT} resumeAt={resumeIndex(readSaved(), COUNT)} onTour={() => startTour()} onClose={closeWelcome} />}
    </main>
  );
}

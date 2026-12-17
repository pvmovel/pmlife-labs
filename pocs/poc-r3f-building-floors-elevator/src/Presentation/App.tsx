// A página da PoC (US76): o prédio de 3 andares com o elevador (React.lazy). Perto do elevador, o E (ou o toque) abre o
// menu dos andares pela lista do teclado da US52; o andar bloqueado mostra o cadeado e o motivo; o andar aberto leva o
// aluno para a frente do elevador, com o mesmo escurecer e clarear da entrada no prédio. Esc ou V saem do prédio de
// qualquer andar. A Biblioteca é o prédio de antes: um andar só, sem elevador.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { STILL } from '../Domain/TouchJoystick';
import type { MoveInput } from '../Domain/Movement';
import { buildingEntry, buildingProblems, chooseFloor, floorStatuses, hasElevator, MAX_FLOORS, toCatalog, withFloors, type BuildingProblem } from '../Domain/Building';
import catalogData from '../Content/buildings.json';
import type { Spawn } from './Engine3D/RoomCanvas';
import { useGameHotkeys, type GameHotkey } from './hooks/useGameHotkeys';
import { KeyboardList, type ListItemView } from './HUD/KeyboardList';
import { Modal } from './HUD/Modal';
import { TouchJoystick } from './HUD/TouchJoystick';
import { useI18n, type Language } from './i18n/I18n';

const RoomCanvas = lazy(() => import('./Engine3D/RoomCanvas'));

// O catálogo de exemplo é conferido ao abrir a página: um prédio inválido falha aqui, não no meio da aula.
const CATALOG = toCatalog(catalogData);
const MISSION_IDS = new Set(CATALOG.missions.map((m) => m.id));
/** O escurecer (e depois o clarear) da troca de andar, como na entrada do prédio. */
export const FADE_MS = 250;
const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'pt-BR', label: 'PT' },
  { id: 'en-US', label: 'EN' },
];
const isCoarsePointer = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/** Onde o aluno está: na cidade (fora dos prédios) ou num andar de um prédio. */
type Where = { kind: 'outside' } | { kind: 'inside'; buildingId: string; floor: number };

declare global {
  interface Window {
    /** Quadros desenhados pela cena (o e2e confere que ela para com o menu aberto). */
    __frames?: number;
    /** Onde o aluno está (o e2e confere a troca de andar). */
    __where?: string;
  }
}

export function App() {
  const { language, setLanguage, t } = useI18n();
  const first = CATALOG.buildings[0];
  const [where, setWhere] = useState<Where>({ kind: 'inside', buildingId: first.id, floor: 0 });
  const [spawn, setSpawn] = useState<Spawn>({ at: buildingEntry(first).at, seq: 0 });
  const [completed, setCompleted] = useState<ReadonlySet<string>>(new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [fading, setFading] = useState(false);
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [problems, setProblems] = useState<BuildingProblem[] | null>(null);
  const [touch] = useState(isCoarsePointer);
  const joystick = useRef<MoveInput>(STILL);
  const timers = useRef<number[]>([]);
  const readJoystick = useCallback(() => joystick.current, []);
  const onFrame = useCallback(() => {
    window.__frames = (window.__frames ?? 0) + 1;
  }, []);
  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);

  const building = where.kind === 'inside' ? CATALOG.buildings.find((b) => b.id === where.buildingId) : undefined;
  const floorIndex = where.kind === 'inside' ? where.floor : 0;
  const floor = building?.floors[floorIndex];
  const elevator = building && hasElevator(building) ? floor?.elevator : undefined;
  const paused = menuOpen || fading;
  const floorName = useCallback((i: number) => (i === 0 ? t('floors.ground') : t('floors.nth', { n: i })), [t]);
  const missionTitle = (id: string) => t(CATALOG.missions.find((m) => m.id === id)?.titleKey ?? id);
  const whereText = building && floor ? t('hud.where', { building: t(building.titleKey), floor: floorName(floorIndex), title: t(floor.titleKey) }) : t('hud.outside');

  useEffect(() => {
    window.__where = where.kind === 'inside' ? `${where.buildingId}:${where.floor}` : 'outside';
  }, [where]);

  /** Escurece, troca o lugar e clareia: o mesmo efeito da entrada no prédio. */
  const travel = useCallback((next: Where, at: Spawn['at'] | null, say: string) => {
    setFading(true);
    setNearbyId(null);
    timers.current.push(
      window.setTimeout(() => {
        setWhere(next);
        if (at) setSpawn((s) => ({ at, seq: s.seq + 1 }));
        setNotice(say);
      }, FADE_MS),
      window.setTimeout(() => setFading(false), FADE_MS * 2),
    );
  }, []);

  const enter = (buildingId: string) => {
    const b = CATALOG.buildings.find((x) => x.id === buildingId);
    if (!b) return;
    travel({ kind: 'inside', buildingId, floor: 0 }, buildingEntry(b).at, t('hud.entered', { building: t(b.titleKey) }));
  };
  const leave = useCallback(() => {
    if (where.kind !== 'inside') return;
    travel({ kind: 'outside' }, null, t('hud.left'));
  }, [where, travel, t]);

  const openMenu = useCallback(() => {
    if (elevator && !fading) setMenuOpen(true);
  }, [elevator, fading]);

  const onHotkey = useCallback(
    (key: GameHotkey) => {
      if (key === 'leave') leave();
      else if (nearbyId) openMenu();
    },
    [leave, nearbyId, openMenu],
  );
  useGameHotkeys(onHotkey, !menuOpen && !fading && where.kind === 'inside');

  const statuses = building ? floorStatuses(building, floorIndex, completed) : [];
  const menuItems: ListItemView[] = (building?.floors ?? []).map((f, i) => {
    const locked = statuses[i] === 'locked';
    const mission = f.requires ? missionTitle(f.requires) : '';
    return {
      id: f.id,
      title: `${floorName(i)}: ${t(f.titleKey)}`,
      detail: i === floorIndex ? t('elevator.here') : locked ? t('elevator.lockedDetail', { mission }) : undefined,
      status: statuses[i],
      lockedSay: t('elevator.lockedSay', { floor: floorName(i), mission }),
      action: i === floorIndex ? '' : t('elevator.go'),
    };
  });
  const onChooseFloor = (index: number) => {
    if (!building) return;
    const choice = chooseFloor(building, floorIndex, index, completed);
    if (choice.kind === 'locked') return;
    setMenuOpen(false);
    if (choice.kind === 'go') travel({ kind: 'inside', buildingId: building.id, floor: choice.floor }, choice.at, t('elevator.arrived', { floor: floorName(choice.floor) }));
  };

  const toggleMission = () =>
    setCompleted((c) => {
      const next = new Set(c);
      if (next.has('montar-consultas')) next.delete('montar-consultas');
      else next.add('montar-consultas');
      return next;
    });

  const outsideItems: ListItemView[] = CATALOG.buildings.map((b) => ({
    id: b.id,
    title: t(b.titleKey),
    detail: b.floors.length > 1 ? t('city.floors', { count: b.floors.length }) : t('city.oneFloor'),
    status: 'open',
    action: t('city.enter'),
  }));

  return (
    <main className="page">
      <nav className="labs-nav" aria-label="PMLife Labs">
        <a className="btn" href="../../../">
          {t('nav.back')}
        </a>
        <a className="btn" href="../../../catalogo/poc-r3f-building-floors-elevator/">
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
        <div className="group">
          <button type="button" data-testid="mission" aria-pressed={completed.has('montar-consultas')} onClick={toggleMission}>
            {t('page.mission', { mission: missionTitle('montar-consultas') })}
          </button>
          <button type="button" data-testid="publish-11" onClick={() => setProblems(buildingProblems(withFloors(first, MAX_FLOORS + 1), MISSION_IDS))}>
            {t('page.publish11')}
          </button>
        </div>
      </div>
      {problems && (
        <div className="said-refused" data-testid="problems" role="status">
          <p>{problems.length > 0 ? t('page.refused') : t('page.published')}</p>
          <ul>
            {problems.map((p, i) => (
              <li key={i} data-code={p.code} data-building={p.buildingId}>
                {t(`problems.${p.code}`, { building: t(first.titleKey), max: MAX_FLOORS })}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="scene" data-testid="scene" data-paused={paused || undefined}>
        {where.kind === 'inside' && building && floor ? (
          <Suspense fallback={<p className="loader" role="status">{t('page.loading')}</p>}>
            <RoomCanvas
              key={building.id}
              room={floor.room}
              elevator={elevator}
              spawn={spawn}
              floorLabel={floorName(floorIndex)}
              labelOf={t}
              ariaLabel={t('page.sceneLabel', { where: whereText, elevator: elevator ? t('page.withElevator') : t('page.noElevator') })}
              paused={paused}
              nearbyId={nearbyId}
              onNearbyChange={setNearbyId}
              onPickElevator={openMenu}
              touchInput={readJoystick}
              onFrame={onFrame}
            />
          </Suspense>
        ) : (
          <div className="outside" data-testid="outside">
            <h2>{t('city.title')}</h2>
            <KeyboardList label={t('city.title')} items={outsideItems} onChoose={(i) => enter(CATALOG.buildings[i].id)} />
          </div>
        )}
        {where.kind === 'inside' && (
          <div className="where">
            <span data-testid="where">{whereText}</span>
            <button type="button" className="ghost" data-testid="leave" onClick={leave}>
              {t('hud.leave')} {!touch && <kbd>Esc</kbd>}
            </button>
          </div>
        )}
        {elevator && nearbyId && !paused && (
          <div className="prompt-region" aria-live="polite">
            <div className="prompt" data-testid="elevator-prompt">
              <strong>{t('hud.elevator')}</strong>
              <div className="prompt-actions">
                <button type="button" onClick={openMenu}>
                  {t('hud.callElevator')} {!touch && <kbd>E</kbd>}
                </button>
              </div>
            </div>
          </div>
        )}
        <div className={`fade${fading ? ' on' : ''}`} data-testid="fade" aria-hidden="true" />
        {touch && !paused && where.kind === 'inside' && <TouchJoystick inputRef={joystick} />}
      </div>
      <p className="sr-only" role="status" data-testid="notice">
        {notice}
      </p>
      {menuOpen && building && (
        <Modal title={t('elevator.title', { building: t(building.titleKey) })} onClose={() => setMenuOpen(false)}>
          <KeyboardList label={t('elevator.listLabel')} items={menuItems} onChoose={onChooseFloor} />
        </Modal>
      )}
      <section className="card">
        <h2>{t('page.keysTitle')}</h2>
        <ul className="keys">
          <li>{t('page.keysMove')}</li>
          <li>{t('page.keysElevator')}</li>
          <li>{t('page.keysMenu')}</li>
          <li>{t('page.keysLeave')}</li>
          <li>{t('page.keysTouch')}</li>
        </ul>
        <p className="muted">
          {t('page.nearby')}: <strong data-testid="nearby">{nearbyId ? t('hud.elevator') : t('page.nobody')}</strong>
        </p>
      </section>
    </main>
  );
}

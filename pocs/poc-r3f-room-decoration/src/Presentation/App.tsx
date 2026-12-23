// A página da PoC (US110): três salas no formato do PMLife, todas sem o campo `props`, então todas ganham a decoração
// automática (sem migration). F troca para a feita à mão (que começa da automática) ou para nenhuma. As teclas põem,
// giram e tiram móveis e penduram quadros; cada edição passa pelas regras do domínio antes de entrar, e a recusada mostra
// o código e o caminho do campo, como no editor do mundo. O painel mostra os draw calls, os triângulos, o peso e o FPS.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hangOnNearestWall, placeInFront, removeNearest, rotateNearest } from '../Domain/Editing';
import type { FollowConfig } from '../Domain/FollowCamera';
import { modelsOfKind, parseFurnitureCatalog } from '../Domain/Furniture';
import { DEFAULT_MOVEMENT, type AvatarState, type MoveInput } from '../Domain/Movement';
import { isFloorProp, spawnOf, wallHeightOf, type Room, type RoomProp } from '../Domain/Room';
import { autoRoomProps, baseObstacles, instancesByModel, propObstacles, resolvedProps, roomDecorProblems } from '../Domain/RoomDecor';
import { STILL } from '../Domain/TouchJoystick';
import furniture from '../Content/furniture.generated.json';
import rooms from '../Content/rooms.json';
import { KEY_OF, useGameHotkeys, type GameHotkey } from './hooks/useGameHotkeys';
import { TouchJoystick } from './HUD/TouchJoystick';
import { useI18n, type Language } from './i18n/I18n';
import type { AtlasQuality } from './Engine3D/furnitureAssets';

const RoomCanvas = lazy(() => import('./Engine3D/RoomCanvas'));

/** O catálogo dos móveis gerado pelo preparo, conferido ao abrir a página. */
export const CATALOG = parseFurnitureCatalog(furniture);
/** As salas de exemplo, sem decoração gravada. */
export const ROOMS = rooms.rooms as unknown as Room[];
/** Orçamento de draw calls no celular de referência (US56). */
export const DRAW_CALL_BUDGET = 100;
/** A decoração em uso: a automática (o padrão de toda sala), a feita à mão ou nenhuma. */
export type Mode = 'auto' | 'hand' | 'none';
const MODES: readonly Mode[] = ['auto', 'hand', 'none'];
const FLOOR = modelsOfKind(CATALOG, 'furniture');
const PICTURES = modelsOfKind(CATALOG, 'wall-decor');

// A sala de exemplo abre sem problema (a automática passa nas próprias regras).
for (const room of ROOMS) {
  const problems = roomDecorProblems({ ...room, props: autoRoomProps(room, CATALOG) }, CATALOG);
  if (problems.length) throw new Error(`${room.id}: ${problems.map((p) => `${p.code} em ${p.path}`).join(', ')}`);
}

const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'pt-BR', label: 'PT' },
  { id: 'en-US', label: 'EN' },
];
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const isCoarsePointer = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
const fmt = (n: number) => n.toFixed(1);
const short = (id: string) => id.split(':')[1];

declare global {
  interface Window {
    /** O avatar no último quadro (o e2e usa para mirar). */
    __avatar?: AvatarState;
  }
}

/** Os bytes baixados dos móveis e do atlas, pela Resource Timing do navegador. */
function downloadedBytes(): { glb: number; atlas: number } {
  if (typeof performance.getEntriesByType !== 'function') return { glb: 0, atlas: 0 };
  const list = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const sum = (ext: string) => list.filter((e) => e.name.endsWith(ext)).reduce((s, e) => s + (e.encodedBodySize || e.transferSize || 0), 0);
  return { glb: sum('.glb'), atlas: sum('.png') };
}

/** A sala como o produto a guardaria em cada modo. */
export function roomInMode(room: Room, mode: Mode, hand: readonly RoomProp[] | undefined): Room {
  if (mode === 'hand') return { ...room, props: hand ?? autoRoomProps(room, CATALOG) };
  if (mode === 'none') return { ...room, decor: 'none' };
  return room;
}

export function App() {
  const { language, setLanguage, t } = useI18n();
  const [roomIndex, setRoomIndex] = useState(0);
  const [modes, setModes] = useState<Record<string, Mode>>({});
  const [hand, setHand] = useState<Record<string, RoomProp[]>>({});
  const [touch] = useState(isCoarsePointer);
  const [atlas, setAtlas] = useState<AtlasQuality>(() => (isCoarsePointer() ? 512 : 1024));
  const [instanced, setInstanced] = useState(true);
  const [floorIndex, setFloorIndex] = useState(() => Math.max(0, FLOOR.findIndex((m) => m.id.endsWith(':cacto'))));
  const [pictureIndex, setPictureIndex] = useState(0);
  const [stats, setStats] = useState<{ calls: number; triangles: number; fps: number } | null>(null);
  const onStats = useCallback((calls: number, triangles: number, fps: number) => setStats((s) => ({ calls, triangles, fps: fps > 0 ? fps : (s?.fps ?? 0) })), []);
  const [said, setSaid] = useState('');
  const [weight, setWeight] = useState({ glb: 0, atlas: 0 });
  const lastHud = useRef(0);
  const joystick = useRef<MoveInput>(STILL);
  const readJoystick = useCallback(() => joystick.current, []);

  const base = ROOMS[roomIndex];
  const mode = modes[base.id] ?? 'auto';
  const room = useMemo(() => roomInMode(base, mode, hand[base.id]), [base, mode, hand]);
  const props = useMemo(() => resolvedProps(room, CATALOG), [room]);
  const groups = useMemo(() => instancesByModel(room, CATALOG, props), [room, props]);
  const obstacles = useMemo(() => [...baseObstacles(room), ...propObstacles(room, CATALOG, props)], [room, props]);
  const start = useMemo(() => spawnOf(base), [base]);
  const [avatar, setAvatar] = useState<AvatarState>(start);
  const follow = useMemo<FollowConfig>(() => ({ distance: 4.5, height: wallHeightOf(base) + 1.2, stiffness: 6, lookHeight: 0.9 }), [base]);
  const onFloor = props.filter(isFloorProp).length;
  const copies = [...groups.values()].reduce((s, l) => s + l.length, 0);
  const floorModel = FLOOR[floorIndex];
  const picture = PICTURES[pictureIndex];
  const name = useCallback((id: string) => t(`furniture.${short(id)}`), [t]);

  useEffect(() => {
    const id = window.setInterval(() => setWeight(downloadedBytes()), 500);
    return () => window.clearInterval(id);
  }, []);

  /** Aplica a edição só se a sala inteira continua dentro das regras; senão, nada muda e o aviso aponta o campo. */
  const apply = useCallback(
    (draft: RoomProp[], ok: string) => {
      const problems = roomDecorProblems({ ...base, props: draft }, CATALOG);
      if (problems.length) {
        setSaid(t('editor.refused', { list: problems.map((p) => `${p.code} ${t('editor.at')} ${p.path} (${t(`problems.${p.code}`)})`).join(' · ') }));
        return;
      }
      setHand((h) => ({ ...h, [base.id]: draft }));
      setModes((m) => ({ ...m, [base.id]: 'hand' }));
      setSaid(ok);
    },
    [base, t],
  );

  const onHotkey = useCallback(
    (key: GameHotkey) => {
      const a = window.__avatar ?? start;
      const h = base.halfSize;
      if (key.startsWith('room-')) {
        setRoomIndex(Number(key.slice(-1)) - 1);
        return setSaid('');
      }
      if (key === 'mode') {
        const next = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
        setModes((m) => ({ ...m, [base.id]: next }));
        return setSaid(t('editor.mode', { mode: t(`modes.${next}`) }));
      }
      if (key === 'quality') {
        const q: AtlasQuality = atlas === 1024 ? 512 : 1024;
        setAtlas(q);
        return setSaid(t('editor.quality', { px: q }));
      }
      if (key === 'instancing') {
        setInstanced(!instanced);
        return setSaid(t(instanced ? 'editor.instancingOff' : 'editor.instancingOn'));
      }
      if (key === 'model') {
        const next = (floorIndex + 1) % FLOOR.length;
        setFloorIndex(next);
        return setSaid(t('editor.model', { model: name(FLOOR[next].id) }));
      }
      if (key === 'picture') {
        const next = (pictureIndex + 1) % PICTURES.length;
        setPictureIndex(next);
        return setSaid(t('editor.picture', { model: name(PICTURES[next].id) }));
      }
      const current = [...props];
      if (key === 'place') return apply(placeInFront(current, floorModel.id, a), t('editor.placed', { model: name(floorModel.id) }));
      if (key === 'hang') return apply(hangOnNearestWall(h, current, picture.id, a), t('editor.hung', { model: name(picture.id) }));
      if (key === 'rotate') {
        const r = rotateNearest(h, current, a.x, a.z);
        if (!r.rotated) return setSaid(t('editor.nothing'));
        return apply(r.props, t('editor.rotated', { model: name(r.rotated.model), degrees: r.rotated.rotation ?? 0 }));
      }
      const r = removeNearest(h, current, a.x, a.z);
      if (!r.removed) return setSaid(t('editor.nothing'));
      apply(r.props, t('editor.removed', { model: name(r.removed.model) }));
    },
    [apply, atlas, base, floorIndex, floorModel, instanced, mode, name, picture, pictureIndex, props, start, t],
  );
  useGameHotkeys(onHotkey);

  // As setas andam com o avatar em vez de rolar a página (fora de campos de texto).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
      if (ARROWS.has(e.key) && !typing) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onMove = useCallback((s: AvatarState) => {
    window.__avatar = s; // a cada quadro, sem re-render: o e2e mira o avatar
    const now = performance.now();
    if (now - lastHud.current < 100) return;
    lastHud.current = now;
    setAvatar(s);
  }, []);

  const kb = (bytes: number) => Math.round(bytes / 1024);
  const button = (hotkey: GameHotkey, label: string) => (
    <button key={hotkey} type="button" data-testid={hotkey} aria-keyshortcuts={KEY_OF[hotkey]} onClick={() => onHotkey(hotkey)}>
      {!touch && <kbd>{KEY_OF[hotkey]}</kbd>} {label}
    </button>
  );

  return (
    <main className="page">
      <nav className="labs-nav" aria-label="PMLife Labs">
        <a className="btn" href="../../../">
          {t('nav.back')}
        </a>
        <a className="btn" href="../../../catalogo/poc-r3f-room-decoration/">
          {t('nav.docs')}
        </a>
      </nav>
      <p className="eyebrow">{t('page.eyebrow')}</p>
      <h1>{t('page.title')}</h1>
      <p className="lead">{t('page.lead')}</p>

      <div className="controls">
        <div className="group" role="group" aria-label={t('page.room')}>
          {ROOMS.map((r, i) => (
            <button key={r.id} type="button" aria-pressed={i === roomIndex} data-room={r.id} aria-keyshortcuts={String(i + 1)} onClick={() => onHotkey(`room-${i + 1}` as GameHotkey)}>
              {!touch && <kbd>{i + 1}</kbd>} {t(`rooms.${r.id}`)}
            </button>
          ))}
        </div>
        <div className="group" role="group" aria-label={t('page.language')}>
          {LANGUAGES.map((l) => (
            <button key={l.id} type="button" lang={l.id} aria-pressed={l.id === language} onClick={() => setLanguage(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div className="controls">
        <div className="group" role="group" aria-label={t('page.editor')}>
          {button('mode', t('editor.modeButton', { mode: t(`modes.${mode}`) }))}
          {button('model', t('editor.modelButton', { model: name(floorModel.id) }))}
          {button('place', t('editor.placeButton'))}
          {button('rotate', t('editor.rotateButton'))}
          {button('remove', t('editor.removeButton'))}
          {button('picture', t('editor.pictureButton', { model: name(picture.id) }))}
          {button('hang', t('editor.hangButton'))}
        </div>
        <div className="group">
          {button('instancing', t(instanced ? 'editor.instancingButtonOff' : 'editor.instancingButtonOn'))}
          {button('quality', t('editor.qualityButton', { px: atlas === 1024 ? 512 : 1024 }))}
        </div>
      </div>

      <section className="scene" data-testid="scene" data-room={base.id} data-mode={mode} data-atlas={atlas} data-instanced={instanced} data-props={props.length}>
        <Suspense fallback={<p className="loader" role="status">{t('page.loading')}</p>}>
          <RoomCanvas
            key={base.id}
            room={room}
            ariaLabel={t('page.sceneLabel', { room: t(`rooms.${base.id}`), stations: base.stations.length, props: props.length })}
            start={start}
            onMove={onMove}
            onStats={onStats}
            movement={DEFAULT_MOVEMENT}
            follow={follow}
            touchInput={readJoystick}
            catalog={CATALOG}
            groups={groups}
            atlas={atlas}
            instanced={instanced}
            obstacles={obstacles}
          />
        </Suspense>
        {touch && <TouchJoystick inputRef={joystick} />}
      </section>
      <p className="game-said" role="status" data-testid="game-said">
        {said}
      </p>

      <section className="card info">
        <dl className="pairs">
          <dt>{t('page.decor')}</dt>
          <dd data-testid="decor-info">{t('page.decorInfo', { mode: t(`modes.${mode}`), floor: onFloor, wall: props.length - onFloor, models: groups.size, copies })}</dd>
          <dt>{t('page.drawing')}</dt>
          <dd data-testid="drawing">{t(instanced ? 'page.drawingInstanced' : 'page.drawingSeparate')}</dd>
          <dt>{t('page.triangles')}</dt>
          <dd data-testid="triangles">{stats ? t('page.trianglesInfo', { n: stats.triangles.toLocaleString(language) }) : '…'}</dd>
          <dt>{t('page.weight')}</dt>
          <dd data-testid="weight">{t('page.weightInfo', { glb: kb(weight.glb), atlas: kb(weight.atlas), px: atlas })}</dd>
          <dt>{t('page.drawCalls')}</dt>
          <dd data-testid="draw-calls">{stats ? t('page.drawCallsInfo', { calls: stats.calls, budget: DRAW_CALL_BUDGET }) : '…'}</dd>
          <dt>{t('page.fps')}</dt>
          <dd data-testid="fps">{stats?.fps ? t('page.fpsInfo', { fps: stats.fps }) : '…'}</dd>
          <dt>{t('page.position')}</dt>
          <dd data-testid="position">
            x {fmt(avatar.x)} · z {fmt(avatar.z)}
          </dd>
        </dl>
        <h2>{t('page.keysTitle')}</h2>
        <ul className="keys">
          <li>{t('page.keysMove')}</li>
          <li>{t('page.keysRoom')}</li>
          <li>{t('page.keysMode')}</li>
          <li>{t('page.keysFloor')}</li>
          <li>{t('page.keysWall')}</li>
          <li>{t('page.keysCompare')}</li>
          <li>{t('page.keysTouch')}</li>
        </ul>
      </section>
    </main>
  );
}

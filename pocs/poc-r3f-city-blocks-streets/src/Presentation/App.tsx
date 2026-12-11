// A página da PoC (US79): a mesma cidade de 30 m em quatro traçados (sem ruas, grade 3×3, grade 5×5 e radial), o avatar
// na escala de antes ou na nova, a medida dos draw calls e o editor mínimo que tenta pôr um prédio sobre a rua.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toCampus, type Campus } from '../Domain/Campus';
import { buildingOntoStreet, publish } from '../Domain/Editing';
import type { AvatarState, MoveInput } from '../Domain/Movement';
import { startIsFree } from '../Domain/Movement';
import { AVATAR_SCALE, followAt, LEGACY_SCALE, movementAt } from '../Domain/Scale';
import { blocksOf, streetProblems, streetSegments } from '../Domain/Streets';
import { STILL } from '../Domain/TouchJoystick';
import none from '../Content/cities/none.json';
import grid3 from '../Content/cities/grid3.json';
import grid5 from '../Content/cities/grid5.json';
import radial from '../Content/cities/radial.json';
import { useGameHotkeys, type GameHotkey } from './hooks/useGameHotkeys';
import { TouchJoystick } from './HUD/TouchJoystick';
import { useI18n, type Language } from './i18n/I18n';

const CampusCanvas = lazy(() => import('./Engine3D/CampusCanvas'));

export type LayoutId = 'none' | 'grid3' | 'grid5' | 'radial';
export const LAYOUTS: readonly LayoutId[] = ['none', 'grid3', 'grid5', 'radial'];

// As cidades são conferidas ao abrir a página, nas duas escalas: um prédio sobre a rua falha aqui, não no meio da aula.
export const CITIES: Record<LayoutId, Campus> = { none: toCampus(none), grid3: toCampus(grid3), grid5: toCampus(grid5), radial: toCampus(radial) };
for (const id of LAYOUTS) {
  const problems = streetProblems(CITIES[id]);
  if (problems.length) throw new Error(`cities/${id}.json: ${problems.map((p) => `${p.code} em ${p.path}`).join(', ')}`);
  for (const s of [LEGACY_SCALE, AVATAR_SCALE]) if (!startIsFree(CITIES[id], movementAt(s))) throw new Error(`cities/${id}.json: o ponto de partida não está livre`);
}

/** Orçamento de draw calls no celular de referência (US56). */
export const DRAW_CALL_BUDGET = 100;

const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'pt-BR', label: 'PT' },
  { id: 'en-US', label: 'EN' },
];
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const isCoarsePointer = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
const fmt = (n: number) => n.toFixed(1);

declare global {
  interface Window {
    /** O avatar no último quadro (o e2e usa para virar na direção de um prédio). */
    __avatar?: AvatarState;
  }
}

export function App() {
  const { language, setLanguage, t } = useI18n();
  const [layout, setLayout] = useState<LayoutId>('grid5');
  const [scale, setScale] = useState(AVATAR_SCALE);
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const [drawCalls, setDrawCalls] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const [avatar, setAvatar] = useState<AvatarState>(CITIES.grid5.start);
  const lastHud = useRef(0);
  const [touch] = useState(isCoarsePointer);
  const joystick = useRef<MoveInput>(STILL);
  const readJoystick = useCallback(() => joystick.current, []);

  const campus = CITIES[layout];
  const movement = useMemo(() => movementAt(scale), [scale]);
  const follow = useMemo(() => followAt(scale), [scale]);
  const segments = streetSegments(campus).length;
  const blocks = blocksOf(campus).length;
  const nearby = campus.buildings.find((b) => b.id === nearbyId) ?? null;
  const nameOf = useCallback((i: number) => t(campus.buildings[i]?.labelKey ?? ''), [campus, t]);

  const choose = useCallback((id: LayoutId) => {
    setLayout(id);
    setNearbyId(null);
    setSaid('');
  }, []);
  const toggleScale = useCallback(() => setScale((s) => (s === AVATAR_SCALE ? LEGACY_SCALE : AVATAR_SCALE)), []);
  const misplace = useCallback(() => {
    const draft = buildingOntoStreet(campus);
    if (!draft) {
      setSaid(t('editor.noStreets'));
      return;
    }
    const result = publish(draft);
    if (result.ok) return; // não acontece: o rascunho sempre tem um prédio sobre a rua
    const list = result.problems.map((p) => t('editor.problem', { building: nameOf(Number(p.path.split('/')[2])), code: p.code, path: p.path })).join(' · ');
    setSaid(t('editor.refused', { list }));
  }, [campus, nameOf, t]);

  const onHotkey = useCallback(
    (key: GameHotkey) => {
      if (key === 'scale') toggleScale();
      else if (key === 'misplace') misplace();
      else choose(LAYOUTS[Number(key.slice(-1)) - 1]);
    },
    [choose, misplace, toggleScale],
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
    window.__avatar = s; // a cada quadro, sem re-render: o e2e mira o avatar nos prédios
    const now = performance.now();
    if (now - lastHud.current < 100) return;
    lastHud.current = now;
    setAvatar(s);
  }, []);

  return (
    <main className="page">
      <nav className="labs-nav" aria-label="PMLife Labs">
        <a className="btn" href="../../../">
          {t('nav.back')}
        </a>
        <a className="btn" href="../../../catalogo/poc-r3f-city-blocks-streets/">
          {t('nav.docs')}
        </a>
      </nav>
      <p className="eyebrow">{t('page.eyebrow')}</p>
      <h1>{t('page.title')}</h1>
      <p className="lead">{t('page.lead')}</p>

      <div className="controls">
        <div className="group" role="group" aria-label={t('page.layout')}>
          {LAYOUTS.map((id, i) => (
            <button key={id} type="button" aria-pressed={id === layout} data-layout={id} aria-keyshortcuts={String(i + 1)} onClick={() => choose(id)}>
              {!touch && <kbd>{i + 1}</kbd>} {t(`layouts.${id}`)}
            </button>
          ))}
        </div>
        <div className="group">
          <button type="button" data-testid="scale" aria-pressed={scale === AVATAR_SCALE} aria-keyshortcuts="K" onClick={toggleScale}>
            {!touch && <kbd>K</kbd>} {t('page.scaleNew')}
          </button>
          <button type="button" data-testid="misplace" aria-keyshortcuts="P" onClick={misplace}>
            {!touch && <kbd>P</kbd>} {t('editor.misplace')}
          </button>
          <div className="group" role="group" aria-label={t('page.language')}>
            {LANGUAGES.map((l) => (
              <button key={l.id} type="button" lang={l.id} aria-pressed={l.id === language} onClick={() => setLanguage(l.id)}>
                {l.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <section className="scene" data-testid="scene" data-layout={layout} data-scale={scale}>
        <Suspense fallback={<p className="loader" role="status">{t('page.loading')}</p>}>
          <CampusCanvas
            key={layout}
            campus={campus}
            labelOf={t}
            ariaLabel={t('page.sceneLabel', { layout: t(`layouts.${layout}`), count: campus.buildings.length, streets: segments })}
            nearbyId={nearbyId}
            onNearbyChange={setNearbyId}
            onMove={onMove}
            onDrawCalls={setDrawCalls}
            scale={scale}
            movement={movement}
            follow={follow}
            touchInput={readJoystick}
          />
        </Suspense>
        <div className="prompt-region" aria-live="polite">
          {nearby && (
            <div className="prompt" data-testid="building-prompt">
              <strong>{t('page.nearby')}</strong>
              <span>{t(nearby.labelKey)}</span>
            </div>
          )}
        </div>
        {touch && <TouchJoystick inputRef={joystick} />}
      </section>
      <p className="game-said" role="status" data-testid="game-said">
        {said}
      </p>

      <section className="card info">
        <dl className="pairs">
          <dt>{t('page.layout')}</dt>
          <dd data-testid="layout-info">{t('page.layoutInfo', { buildings: campus.buildings.length, streets: segments, blocks })}</dd>
          <dt>{t('page.scale')}</dt>
          <dd data-testid="scale-info">{t('page.scaleInfo', { scale: String(scale).replace('.', language === 'pt-BR' ? ',' : '.'), speed: fmt(movement.speed), radius: movement.radius.toFixed(2) })}</dd>
          <dt>{t('page.drawCalls')}</dt>
          <dd data-testid="draw-calls">{drawCalls === null ? '…' : t('page.drawCallsInfo', { calls: drawCalls, budget: DRAW_CALL_BUDGET })}</dd>
          <dt>{t('page.nearby')}</dt>
          <dd data-testid="nearby">
            {nearby ? t(nearby.labelKey) : t('page.nobody')} · x {fmt(avatar.x)} · z {fmt(avatar.z)}
          </dd>
        </dl>
        <h2>{t('page.keysTitle')}</h2>
        <ul className="keys">
          <li>{t('page.keysMove')}</li>
          <li>{t('page.keysLayout')}</li>
          <li>{t('page.keysScale')}</li>
          <li>{t('page.keysMisplace')}</li>
          <li>{t('page.keysTouch')}</li>
        </ul>
      </section>
    </main>
  );
}

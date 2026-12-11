// A página da PoC (US90): as quatro cidades da US79, publicadas SEM nenhum campo de textura, abrem no padrão do catálogo
// (grama, asfalto, calçada de concreto e a fachada de concreto na cor de cada prédio). As teclas trocam a textura de
// cada parte, de uma quadra e de um prédio, voltam ao padrão, trocam a resolução e tentam publicar uma textura fora do
// catálogo (recusada). O painel mostra os draw calls e o peso das texturas, contra o orçamento da US56.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toCampus, type Campus } from '../Domain/Campus';
import { cycleBlockSurface, cycleBuildingSurface, cycleCitySurface, FIELD_OF, publish, resetSurfaces, showcaseFacades, withUnknownSurface } from '../Domain/Editing';
import type { AvatarState, MoveInput } from '../Domain/Movement';
import { startIsFree } from '../Domain/Movement';
import { AVATAR_SCALE, followAt, movementAt } from '../Domain/Scale';
import { blocksOf, streetProblems, streetSegments } from '../Domain/Streets';
import { blockAt, defaultOf, filesInUse, resolveSurfaces, SURFACE_KINDS, surfaceProblems, toCatalog, type Surface, type SurfaceKind } from '../Domain/Surfaces';
import { STILL } from '../Domain/TouchJoystick';
import none from '../Content/cities/none.json';
import grid3 from '../Content/cities/grid3.json';
import grid5 from '../Content/cities/grid5.json';
import radial from '../Content/cities/radial.json';
import surfaces from '../Content/surfaces.json';
import { KEY_OF, useGameHotkeys, type GameHotkey } from './hooks/useGameHotkeys';
import { TouchJoystick } from './HUD/TouchJoystick';
import { useI18n, type Language } from './i18n/I18n';
import type { TextureQuality } from './Engine3D/surfaceTextures';

const CampusCanvas = lazy(() => import('./Engine3D/CampusCanvas'));

export type LayoutId = 'none' | 'grid3' | 'grid5' | 'radial';
export const LAYOUTS: readonly LayoutId[] = ['none', 'grid3', 'grid5', 'radial'];

/** O catálogo de texturas, conferido ao abrir a página (um padrão por parte, ids sem repetição). */
export const CATALOG: readonly Surface[] = toCatalog(surfaces);

// As cidades são as da US79, sem nenhum campo de textura: as publicadas antes da US90. Conferidas ao abrir a página.
export const CITIES: Record<LayoutId, Campus> = { none: toCampus(none), grid3: toCampus(grid3), grid5: toCampus(grid5), radial: toCampus(radial) };
for (const id of LAYOUTS) {
  const problems = [...streetProblems(CITIES[id]), ...surfaceProblems(CITIES[id], CATALOG)];
  if (problems.length) throw new Error(`cities/${id}.json: ${problems.map((p) => `${p.code} em ${p.path}`).join(', ')}`);
  if (!startIsFree(CITIES[id], movementAt(AVATAR_SCALE))) throw new Error(`cities/${id}.json: o ponto de partida não está livre`);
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
const KIND_HOTKEY: Record<SurfaceKind, GameHotkey> = { ground: 'ground', street: 'street', sidewalk: 'sidewalk', facade: 'facade' };

declare global {
  interface Window {
    /** O avatar no último quadro (o e2e usa para virar na direção de um prédio). */
    __avatar?: AvatarState;
  }
}

/** Os bytes baixados das texturas, pela Resource Timing do navegador. */
function downloadedBytes(): number {
  if (typeof performance.getEntriesByType !== 'function') return 0;
  return (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
    .filter((e) => e.name.endsWith('.webp'))
    .reduce((sum, e) => sum + (e.encodedBodySize || e.transferSize || 0), 0);
}

export function App() {
  const { language, setLanguage, t } = useI18n();
  const [layout, setLayout] = useState<LayoutId>('grid3');
  const [drafts, setDrafts] = useState<Record<LayoutId, Campus>>(CITIES);
  const [touch] = useState(isCoarsePointer);
  const [quality, setQuality] = useState<TextureQuality>(() => (isCoarsePointer() ? 256 : 512));
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const [drawCalls, setDrawCalls] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const [avatar, setAvatar] = useState<AvatarState>(CITIES.grid3.start);
  const [weight, setWeight] = useState({ count: 0, gpuBytes: 0, downloaded: 0 });
  const lastHud = useRef(0);
  const joystick = useRef<MoveInput>(STILL);
  const readJoystick = useCallback(() => joystick.current, []);

  const campus = drafts[layout];
  const movement = useMemo(() => movementAt(AVATAR_SCALE), []);
  const follow = useMemo(() => followAt(AVATAR_SCALE), []);
  const resolved = useMemo(() => resolveSurfaces(campus, CATALOG), [campus]);
  const segments = streetSegments(campus).length;
  const blocks = blocksOf(campus).length;
  const nearby = campus.buildings.find((b) => b.id === nearbyId) ?? null;
  const name = useCallback((s: Surface) => t(`surfaces.${s.id}`), [t]);
  const isDefault = useCallback((kind: SurfaceKind) => campus.surfaces?.[FIELD_OF[kind]] === undefined, [campus]);
  const cityChoice = (kind: SurfaceKind): Surface => ({ ground: resolved.ground, street: resolved.streets, sidewalk: resolved.sidewalks, facade: CATALOG.find((s) => s.id === campus.surfaces?.buildings) ?? defaultOf(CATALOG, 'facade') })[kind];

  // O peso das texturas carregadas, lido duas vezes por segundo (o 3D publica em window.__textures).
  useEffect(() => {
    const id = window.setInterval(() => {
      const w = window.__textures;
      setWeight({ count: w?.count ?? 0, gpuBytes: w?.gpuBytes ?? 0, downloaded: downloadedBytes() });
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  /** Aplica um rascunho só se ele passa nas regras (como publicar no produto); senão, nada muda e o aviso aponta o campo. */
  const apply = useCallback(
    (draft: Campus, ok: string) => {
      const result = publish(draft, CATALOG);
      if (!result.ok) {
        setSaid(t('editor.refused', { list: result.problems.map((p) => `${p.code} ${t('editor.at')} ${p.path}`).join(' · ') }));
        return;
      }
      setDrafts((d) => ({ ...d, [layout]: result.campus }));
      setSaid(ok);
    },
    [layout, t],
  );

  const choose = useCallback((id: LayoutId) => {
    setLayout(id);
    setNearbyId(null);
    setSaid('');
  }, []);

  const onHotkey = useCallback(
    (key: GameHotkey) => {
      if (key.startsWith('layout-')) return choose(LAYOUTS[Number(key.slice(-1)) - 1]);
      if (key === 'quality') {
        const q: TextureQuality = quality === 512 ? 256 : 512;
        setQuality(q);
        return setSaid(t('editor.quality', { px: q }));
      }
      if (key === 'reset') return apply(resetSurfaces(campus), t('editor.reset'));
      if (key === 'unknown') return apply(withUnknownSurface(campus), '');
      if (key === 'block') {
        const a = window.__avatar ?? campus.start;
        const r = cycleBlockSurface(campus, CATALOG, a.x, a.z);
        if (!r) return setSaid(t('editor.noBlocks'));
        const own = (r.campus.blocks ?? []).find((b) => blockAt(r.campus, b.at[0], b.at[1]) === r.block)?.surface;
        return apply(r.campus, t('editor.block', { n: r.block + 1, surface: own ? name(CATALOG.find((s) => s.id === own)!) : t('editor.likeGround') }));
      }
      if (key === 'showcase') {
        const draft = showcaseFacades(campus, CATALOG);
        const list = draft.buildings.map((b) => `${t(b.labelKey)}: ${name(CATALOG.find((s) => s.id === b.surface)!)}`).join(' · ');
        return apply(draft, t('editor.showcase', { list }));
      }
      if (key === 'building') {
        if (!nearby) return setSaid(t('editor.noBuilding'));
        const draft = cycleBuildingSurface(campus, CATALOG, nearby.id);
        const own = draft.buildings.find((b) => b.id === nearby.id)?.surface;
        return apply(draft, t('editor.building', { building: t(nearby.labelKey), surface: own ? name(CATALOG.find((s) => s.id === own)!) : t('editor.likeCity') }));
      }
      const kind = (Object.keys(KIND_HOTKEY) as SurfaceKind[]).find((k) => KIND_HOTKEY[k] === key)!;
      const draft = cycleCitySurface(campus, CATALOG, kind);
      const id = draft.surfaces?.[FIELD_OF[kind]];
      apply(draft, t('editor.city', { part: t(`kinds.${kind}`), surface: name(CATALOG.find((s) => s.id === id)!) }));
    },
    [apply, campus, choose, name, nearby, quality, t],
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

  const kb = (bytes: number) => Math.round(bytes / 1024);
  const button = (hotkey: GameHotkey, label: string, testId: string) => (
    <button key={hotkey} type="button" data-testid={testId} aria-keyshortcuts={KEY_OF[hotkey]} onClick={() => onHotkey(hotkey)}>
      {!touch && <kbd>{KEY_OF[hotkey]}</kbd>} {label}
    </button>
  );

  return (
    <main className="page">
      <nav className="labs-nav" aria-label="PMLife Labs">
        <a className="btn" href="../../../">
          {t('nav.back')}
        </a>
        <a className="btn" href="../../../catalogo/poc-r3f-city-terrain-textures/">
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
        <div className="group" role="group" aria-label={t('page.language')}>
          {LANGUAGES.map((l) => (
            <button key={l.id} type="button" lang={l.id} aria-pressed={l.id === language} onClick={() => setLanguage(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div className="controls">
        <div className="group" role="group" aria-label={t('page.surfaces')}>
          {SURFACE_KINDS.map((k) => button(KIND_HOTKEY[k], t(`kinds.${k}`), `kind-${k}`))}
          {button('block', t('editor.blockButton'), 'block')}
          {button('building', t('editor.buildingButton'), 'building')}
          {button('showcase', t('editor.showcaseButton'), 'showcase')}
        </div>
        <div className="group">
          {button('reset', t('editor.resetButton'), 'reset')}
          {button('quality', t('editor.qualityButton', { px: quality === 512 ? 256 : 512 }), 'quality')}
          {button('unknown', t('editor.unknownButton'), 'unknown')}
        </div>
      </div>

      <section className="scene" data-testid="scene" data-layout={layout} data-quality={quality}>
        <Suspense fallback={<p className="loader" role="status">{t('page.loading')}</p>}>
          <CampusCanvas
            key={layout}
            campus={campus}
            labelOf={t}
            ariaLabel={t('page.sceneLabel', { layout: t(`layouts.${layout}`), count: campus.buildings.length, streets: segments, ground: name(resolved.ground) })}
            nearbyId={nearbyId}
            onNearbyChange={setNearbyId}
            onMove={onMove}
            onDrawCalls={setDrawCalls}
            scale={AVATAR_SCALE}
            movement={movement}
            follow={follow}
            touchInput={readJoystick}
            resolved={resolved}
            quality={quality}
          />
        </Suspense>
        <div className="prompt-region" aria-live="polite">
          {nearby && (
            <div className="prompt" data-testid="building-prompt">
              <strong>{t('page.nearby')}</strong>
              <span>{t(nearby.labelKey)}</span>
              <span>{name(resolved.facades[nearby.id])}</span>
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
          {SURFACE_KINDS.map((k) => (
            <div key={k} className="pair">
              <dt>{t(`kinds.${k}`)}</dt>
              <dd data-testid={`surface-${k}`}>
                {name(cityChoice(k))} {isDefault(k) ? t('page.default') : t('page.chosen')}
              </dd>
            </div>
          ))}
          <dt>{t('page.own')}</dt>
          <dd data-testid="own-info">{t('page.ownInfo', { blocks: resolved.blocks.length, total: blocks, buildings: campus.buildings.filter((b) => b.surface).length })}</dd>
          <dt>{t('page.weight')}</dt>
          <dd data-testid="weight">
            {t('page.weightInfo', { files: filesInUse(resolved, !!campus.streets).length, count: weight.count, px: quality, kb: kb(weight.downloaded), gpu: fmt(weight.gpuBytes / 1024 / 1024) })}
          </dd>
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
          <li>{t('page.keysCity')}</li>
          <li>{t('page.keysOwn')}</li>
          <li>{t('page.keysReset')}</li>
          <li>{t('page.keysUnknown')}</li>
          <li>{t('page.keysTouch')}</li>
        </ul>
      </section>
    </main>
  );
}

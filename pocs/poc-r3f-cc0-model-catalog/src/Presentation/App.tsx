// A página da PoC (US68): quatro cenas a partir das cidades da US79. A primeira é a cidade publicada só com caixas, que
// tem de continuar igual. A segunda põe um modelo do catálogo em cada prédio (cabendo na caixa dele) e decora as quadras.
// A terceira tem 50 árvores do mesmo modelo, para mostrar que elas são 1 draw call. A quarta é a cidade cheia, com 300
// objetos. As teclas trocam o modelo de um prédio, põem e tiram decoração, ligam e desligam a malha instanciada e tentam
// publicar um modelo fora do catálogo. O painel mostra os draw calls, os triângulos e o peso, contra o orçamento da US56.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toCampus, type Campus } from '../Domain/Campus';
import { cycleBuildingModel, placeProp, publish, removeNearestProp, resetModels, rotateBuildingModel, scatterProps, withBuildingModels, withUnknownModel } from '../Domain/Editing';
import { boxBuildings, instancesByModel, modelOf, modelsOfKind, propObstacles, toModelCatalog, trianglesOf, type FitMode } from '../Domain/Models';
import type { AvatarState, MoveInput } from '../Domain/Movement';
import { startIsFree } from '../Domain/Movement';
import { AVATAR_SCALE, followAt, movementAt } from '../Domain/Scale';
import { streetSegments } from '../Domain/Streets';
import { resolveSurfaces, toCatalog, type Surface } from '../Domain/Surfaces';
import { STILL } from '../Domain/TouchJoystick';
import grid3 from '../Content/cities/grid3.json';
import grid5 from '../Content/cities/grid5.json';
import surfaces from '../Content/surfaces.json';
import models from '../Content/models.generated.json';
import { KEY_OF, useGameHotkeys, type GameHotkey } from './hooks/useGameHotkeys';
import { TouchJoystick } from './HUD/TouchJoystick';
import { useI18n, type Language } from './i18n/I18n';
import type { AtlasQuality } from './Engine3D/modelAssets';

const CampusCanvas = lazy(() => import('./Engine3D/CampusCanvas'));

export type SceneId = 'boxes' | 'models' | 'trees' | 'full';
export const SCENES: readonly SceneId[] = ['boxes', 'models', 'trees', 'full'];

/** O catálogo de texturas da US90 (o chão, as ruas e as calçadas no padrão). */
export const SURFACES: readonly Surface[] = toCatalog(surfaces);
/** O catálogo de modelos gerado pelo preparo, conferido ao abrir a página. */
export const CATALOG = toModelCatalog(models);
/** A caixa de colisão do avatar na escala da cidade (US79). */
export const MOVEMENT = movementAt(AVATAR_SCALE);

/** A árvore das 50 árvores (o Gherkin "Modelo repetido em um draw call"). */
export const TREE = 'kenney-nature:arvore';
const STREET_PROPS = ['kenney-nature:arvore', 'kaykit-city:poste', 'kaykit-city:banco', 'kenney-nature:arbusto', 'kenney-nature:flores', 'kenney-nature:arvore-carvalho', 'kenney-suburban:floreira', 'kaykit-city:hidrante'];

/**
 * As cenas: a cidade da US79 só com caixas (publicada antes da US68) e três variações dela, montadas pelo domínio de forma
 * determinística. Cada uma passa pelas regras de publicação ao abrir a página.
 */
export const CITIES: Record<SceneId, Campus> = {
  boxes: toCampus(grid3),
  models: scatterProps(withBuildingModels(toCampus(grid3), CATALOG), CATALOG, STREET_PROPS, 40, 7, MOVEMENT.radius),
  trees: scatterProps(toCampus(grid3), CATALOG, [TREE], 50, 11, MOVEMENT.radius),
  full: scatterProps(withBuildingModels(toCampus(grid5), CATALOG, 4), CATALOG, modelsOfKind(CATALOG, 'prop').map((m) => m.id), 300, 23, MOVEMENT.radius),
};
for (const id of SCENES) {
  const r = publish(CITIES[id], SURFACES, CATALOG, MOVEMENT.radius);
  if (!r.ok) throw new Error(`cena ${id}: ${r.problems.map((p) => `${p.code} em ${p.path}`).join(', ')}`);
  if (!startIsFree(CITIES[id], MOVEMENT)) throw new Error(`cena ${id}: o ponto de partida não está livre`);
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
const PROPS = modelsOfKind(CATALOG, 'prop');

declare global {
  interface Window {
    /** O avatar no último quadro (o e2e usa para virar na direção de um prédio). */
    __avatar?: AvatarState;
  }
}

/** Os bytes baixados dos modelos e do atlas, pela Resource Timing do navegador. */
function downloadedBytes(): { glb: number; atlas: number } {
  if (typeof performance.getEntriesByType !== 'function') return { glb: 0, atlas: 0 };
  const list = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const sum = (ext: string) => list.filter((e) => e.name.endsWith(ext)).reduce((s, e) => s + (e.encodedBodySize || e.transferSize || 0), 0);
  return { glb: sum('.glb'), atlas: sum('.png') };
}

export function App() {
  const { language, setLanguage, t } = useI18n();
  const [scene, setScene] = useState<SceneId>('models');
  const [drafts, setDrafts] = useState<Record<SceneId, Campus>>(CITIES);
  const [touch] = useState(isCoarsePointer);
  const [atlas, setAtlas] = useState<AtlasQuality>(() => (isCoarsePointer() ? 512 : 1024));
  const [instanced, setInstanced] = useState(true);
  const [fit, setFit] = useState<FitMode>('stretch');
  const [propIndex, setPropIndex] = useState(0);
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const [drawCalls, setDrawCalls] = useState<number | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const onDrawCalls = useCallback((calls: number, perSecond: number) => {
    setDrawCalls(calls);
    if (perSecond > 0) setFps(perSecond);
  }, []);
  const [said, setSaid] = useState('');
  const [avatar, setAvatar] = useState<AvatarState>(CITIES.models.start);
  const [weight, setWeight] = useState({ glb: 0, atlas: 0 });
  const lastHud = useRef(0);
  const joystick = useRef<MoveInput>(STILL);
  const readJoystick = useCallback(() => joystick.current, []);

  const campus = drafts[scene];
  const follow = useMemo(() => followAt(AVATAR_SCALE), []);
  const resolved = useMemo(() => resolveSurfaces(campus, SURFACES), [campus]);
  const groups = useMemo(() => instancesByModel(campus, CATALOG, fit, 0.35), [campus, fit]);
  const obstacles = useMemo(() => propObstacles(campus, CATALOG), [campus]);
  const modeled = useMemo(() => new Set(campus.buildings.filter((b) => !boxBuildings(campus, CATALOG).includes(b)).map((b) => b.id)), [campus]);
  const copies = [...groups.values()].reduce((s, l) => s + l.length, 0);
  const triangles = trianglesOf(groups, CATALOG);
  const nearby = campus.buildings.find((b) => b.id === nearbyId) ?? null;
  const prop = PROPS[propIndex];
  const modelName = useCallback((id: string | undefined) => (id ? t(`models.${id}`) : t('page.box')), [t]);

  // O peso baixado, lido duas vezes por segundo.
  useEffect(() => {
    const id = window.setInterval(() => setWeight(downloadedBytes()), 500);
    return () => window.clearInterval(id);
  }, []);

  /** Aplica um rascunho só se ele passa nas regras (como publicar no produto); senão, nada muda e o aviso aponta o campo. */
  const apply = useCallback(
    (draft: Campus, ok: string) => {
      const result = publish(draft, SURFACES, CATALOG, MOVEMENT.radius);
      if (!result.ok) {
        setSaid(t('editor.refused', { list: result.problems.map((p) => `${p.code} ${t('editor.at')} ${p.path}`).join(' · ') }));
        return;
      }
      setDrafts((d) => ({ ...d, [scene]: result.campus }));
      setSaid(ok);
    },
    [scene, t],
  );

  const choose = useCallback((id: SceneId) => {
    setScene(id);
    setNearbyId(null);
    setSaid('');
  }, []);

  const onHotkey = useCallback(
    (key: GameHotkey) => {
      const a = window.__avatar ?? campus.start;
      if (key.startsWith('scene-')) return choose(SCENES[Number(key.slice(-1)) - 1]);
      if (key === 'quality') {
        const q: AtlasQuality = atlas === 1024 ? 512 : 1024;
        setAtlas(q);
        return setSaid(t('editor.quality', { px: q }));
      }
      if (key === 'instancing') {
        setInstanced(!instanced);
        return setSaid(t(instanced ? 'editor.instancingOff' : 'editor.instancingOn'));
      }
      if (key === 'fit') {
        const f: FitMode = fit === 'stretch' ? 'keep' : 'stretch';
        setFit(f);
        return setSaid(t(`editor.fit.${f}`));
      }
      if (key === 'prop') {
        const next = (propIndex + 1) % PROPS.length;
        setPropIndex(next);
        return setSaid(t('editor.prop', { model: modelName(PROPS[next].id) }));
      }
      if (key === 'reset') return apply(resetModels(campus), t('editor.reset'));
      if (key === 'unknown') return apply(withUnknownModel(campus), '');
      if (key === 'place') return apply(placeProp(campus, prop.id, a), t('editor.placed', { model: modelName(prop.id) }));
      if (key === 'remove') {
        const r = removeNearestProp(campus, a.x, a.z);
        if (!r.removed) return setSaid(t('editor.noProp'));
        return apply(r.campus, t('editor.removed', { model: modelName(r.removed.model) }));
      }
      if (!nearby) return setSaid(t('editor.noBuilding'));
      if (key === 'model') {
        const draft = cycleBuildingModel(campus, CATALOG, nearby.id);
        return apply(draft, t('editor.model', { building: t(nearby.labelKey), model: modelName(draft.buildings.find((b) => b.id === nearby.id)?.model) }));
      }
      if (!nearby.model) return setSaid(t('editor.noModel'));
      const draft = rotateBuildingModel(campus, nearby.id);
      apply(draft, t('editor.rotated', { building: t(nearby.labelKey), degrees: draft.buildings.find((b) => b.id === nearby.id)?.modelRotation ?? 0 }));
    },
    [apply, atlas, campus, choose, fit, instanced, modelName, nearby, prop, propIndex, t],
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
        <a className="btn" href="../../../catalogo/poc-r3f-cc0-model-catalog/">
          {t('nav.docs')}
        </a>
      </nav>
      <p className="eyebrow">{t('page.eyebrow')}</p>
      <h1>{t('page.title')}</h1>
      <p className="lead">{t('page.lead')}</p>

      <div className="controls">
        <div className="group" role="group" aria-label={t('page.scene')}>
          {SCENES.map((id, i) => (
            <button key={id} type="button" aria-pressed={id === scene} data-scene={id} aria-keyshortcuts={String(i + 1)} onClick={() => choose(id)}>
              {!touch && <kbd>{i + 1}</kbd>} {t(`scenes.${id}`)}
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
          {button('model', t('editor.modelButton'), 'model')}
          {button('rotate', t('editor.rotateButton'), 'rotate')}
          {button('prop', t('editor.propButton', { model: modelName(prop.id) }), 'prop')}
          {button('place', t('editor.placeButton'), 'place')}
          {button('remove', t('editor.removeButton'), 'remove')}
        </div>
        <div className="group">
          {button('instancing', t(instanced ? 'editor.instancingButtonOff' : 'editor.instancingButtonOn'), 'instancing')}
          {button('fit', t(`editor.fitButton.${fit === 'stretch' ? 'keep' : 'stretch'}`), 'fit')}
          {button('quality', t('editor.qualityButton', { px: atlas === 1024 ? 512 : 1024 }), 'quality')}
          {button('unknown', t('editor.unknownButton'), 'unknown')}
          {button('reset', t('editor.resetButton'), 'reset')}
        </div>
      </div>

      <section className="scene" data-testid="scene" data-scene={scene} data-atlas={atlas} data-instanced={instanced} data-fit={fit}>
        <Suspense fallback={<p className="loader" role="status">{t('page.loading')}</p>}>
          <CampusCanvas
            key={scene}
            campus={campus}
            labelOf={t}
            ariaLabel={t('page.sceneLabel', { scene: t(`scenes.${scene}`), count: campus.buildings.length, modeled: modeled.size, props: campus.props?.length ?? 0, streets: streetSegments(campus).length })}
            nearbyId={nearbyId}
            onNearbyChange={setNearbyId}
            onMove={onMove}
            onDrawCalls={onDrawCalls}
            scale={AVATAR_SCALE}
            movement={MOVEMENT}
            follow={follow}
            touchInput={readJoystick}
            resolved={resolved}
            quality={512}
            catalog={CATALOG}
            groups={groups}
            atlas={atlas}
            instanced={instanced}
            obstacles={obstacles}
            modeled={modeled}
          />
        </Suspense>
        <div className="prompt-region" aria-live="polite">
          {nearby && (
            <div className="prompt" data-testid="building-prompt">
              <strong>{t('page.nearby')}</strong>
              <span>{t(nearby.labelKey)}</span>
              <span>{modelName(modelOf(CATALOG, nearby.model ?? '')?.kind === 'building' ? nearby.model : undefined)}</span>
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
          <dt>{t('page.models')}</dt>
          <dd data-testid="models-info">{t('page.modelsInfo', { models: groups.size, copies, modeled: modeled.size, total: campus.buildings.length, props: campus.props?.length ?? 0 })}</dd>
          <dt>{t('page.drawing')}</dt>
          <dd data-testid="drawing">{t(instanced ? 'page.drawingInstanced' : 'page.drawingSeparate', { fit: t(`editor.fitName.${fit}`) })}</dd>
          <dt>{t('page.triangles')}</dt>
          <dd data-testid="triangles">{t('page.trianglesInfo', { n: triangles.toLocaleString(language) })}</dd>
          <dt>{t('page.weight')}</dt>
          <dd data-testid="weight">{t('page.weightInfo', { glb: kb(weight.glb), atlas: kb(weight.atlas), px: atlas })}</dd>
          <dt>{t('page.drawCalls')}</dt>
          <dd data-testid="draw-calls">{drawCalls === null ? '…' : t('page.drawCallsInfo', { calls: drawCalls, budget: DRAW_CALL_BUDGET })}</dd>
          <dt>{t('page.fps')}</dt>
          <dd data-testid="fps">{fps === null ? '…' : t('page.fpsInfo', { fps })}</dd>
          <dt>{t('page.nearby')}</dt>
          <dd data-testid="nearby">
            {nearby ? t(nearby.labelKey) : t('page.nobody')} · x {fmt(avatar.x)} · z {fmt(avatar.z)}
          </dd>
        </dl>
        <h2>{t('page.keysTitle')}</h2>
        <ul className="keys">
          <li>{t('page.keysMove')}</li>
          <li>{t('page.keysScene')}</li>
          <li>{t('page.keysModel')}</li>
          <li>{t('page.keysProps')}</li>
          <li>{t('page.keysCompare')}</li>
          <li>{t('page.keysUnknown')}</li>
          <li>{t('page.keysTouch')}</li>
        </ul>
      </section>
    </main>
  );
}

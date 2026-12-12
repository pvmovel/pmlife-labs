// A página da PoC (US65): o avatar do aluno, escolhido entre 44 personagens CC0 de 4 pacotes, com as cores da pele e
// da roupa, e até 24 colegas andando pela praça com os personagens deles. As teclas abrem a janela "Meu avatar", trocam
// quantos colegas aparecem, a lista liberada pela instituição (o gancho da US91), simulam uma escolha quebrada vinda do
// servidor e trocam o modo celular. O painel mostra os draw calls, o FPS e o peso, contra o orçamento da US56.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { availableModels, encodeLook, fitLook, lookProblems, resolveLook, type AvatarLook } from '../Domain/AvatarLook';
import { createCrowd, random } from '../Domain/Crowd';
import type { MoveInput } from '../Domain/Movement';
import { AVATAR_SCALE, followAt, movementAt } from '../Domain/Scale';
import { STILL } from '../Domain/TouchJoystick';
import { CATALOG, MODEL_BYTES, type TextureQuality } from './avatarCatalog';
import type { SceneStats } from './Engine3D/SceneCanvas';
import { KEY_OF, useGameHotkeys, type GameHotkey } from './hooks/useGameHotkeys';
import { AvatarPicker } from './HUD/AvatarPicker';
import { TouchJoystick } from './HUD/TouchJoystick';
import { useI18n, type Language } from './i18n/I18n';

const SceneCanvas = lazy(() => import('./Engine3D/SceneCanvas'));

/** Orçamento de draw calls no celular de referência (US56). */
export const DRAW_CALL_BUDGET = 100;
export const ARENA = { halfSize: 14 };
/** Quantos colegas aparecem, em ordem (a tecla N passa para o próximo). */
export const CROWD_SIZES = [24, 8, 0] as const;
/** As listas que a instituição poderia liberar (a tecla J passa para a próxima): todos, só pessoas modernas, só fantasia. */
export const INSTITUTION_LISTS: readonly (readonly string[] | undefined)[] = [undefined, ['kenney'], ['kenney', 'gobkit'], ['kaykit', 'vuena']];
export const STORAGE_KEY = 'pmlife-labs:avatar';
/** A escolha quebrada que a tecla X simula ter chegado do servidor (um pacote que não existe e uma cor fora da paleta). */
export const BROKEN_CODE = 'pacote-x:nada|99||';

const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'pt-BR', label: 'PT' },
  { id: 'en-US', label: 'EN' },
];
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const isCoarsePointer = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/**
 * A escolha de cada colega, como chegaria da presença (o texto curto): personagens espalhados pelos 4 pacotes e cores
 * sorteadas (às vezes a original). Determinístico, para o e2e conferir.
 */
export function colleagueCodes(count: number): string[] {
  let seed = 452;
  const rnd = (n: number) => { const [v, next] = random(seed); seed = next; return Math.floor(v * n); };
  const pick = (size: number) => (rnd(3) === 0 ? null : rnd(size));
  return Array.from({ length: count }, (_, i) => {
    const model = CATALOG.models[(i * 7 + 5) % CATALOG.models.length];
    return encodeLook({ model: model.id, skin: pick(CATALOG.palettes.skin.length), top: pick(CATALOG.palettes.clothes.length), bottom: pick(CATALOG.palettes.clothes.length) });
  });
}
const CODES = colleagueCodes(CROWD_SIZES[0]);

function readSaved(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function App() {
  const { language, setLanguage, t } = useI18n();
  const [touch] = useState(isCoarsePointer);
  const [quality, setQuality] = useState<TextureQuality>(() => (isCoarsePointer() ? 256 : 512));
  const [listIndex, setListIndex] = useState(0);
  const enabled = INSTITUTION_LISTS[listIndex];
  // O que está salvo (no aparelho, como o visitante do produto): o texto curto, resolvido pelo domínio.
  const [savedCode, setSavedCode] = useState<string | null>(readSaved);
  const look = useMemo(() => resolveLook(CATALOG, savedCode, enabled), [savedCode, enabled]);
  const [draft, setDraft] = useState<AvatarLook | null>(null);
  const [crowdIndex, setCrowdIndex] = useState(0);
  const crowdSize = CROWD_SIZES[crowdIndex];
  const [lineup, setLineup] = useState(false);
  const crowdRef = useRef(createCrowd(CROWD_SIZES[0], ARENA.halfSize));
  const colleagues = useMemo(
    () =>
      lineup
        ? availableModels(CATALOG, enabled).map((m) => ({ model: m.id, skin: null, top: null, bottom: null }))
        : CODES.slice(0, crowdSize).map((c) => resolveLook(CATALOG, c, enabled)),
    [crowdSize, enabled, lineup],
  );
  const [showParts, setShowParts] = useState(false);
  const [stats, setStats] = useState<SceneStats | null>(null);
  const [said, setSaid] = useState('');
  const joystick = useRef<MoveInput>(STILL);
  const readJoystick = useCallback(() => joystick.current, []);
  const movement = useMemo(() => movementAt(AVATAR_SCALE), []);
  const follow = useMemo(() => followAt(AVATAR_SCALE), []);

  const listName = useCallback((i: number) => t(`institution.list${i}`), [t]);
  const modelName = useCallback((id: string) => `${t(`packs.${id.split(':')[0]}`)} · ${id.split(':')[1]}`, [t]);

  const save = useCallback(
    (chosen: AvatarLook) => {
      const l = fitLook(CATALOG, chosen);
      const problems = lookProblems(CATALOG, l, enabled);
      if (problems.length) {
        setSaid(t('picker.refused', { problems: problems.join(', ') }));
        return;
      }
      const code = encodeLook(l);
      try {
        localStorage.setItem(STORAGE_KEY, code);
      } catch {
        // sem armazenamento (aba privada antiga): vale só nesta visita
      }
      setSavedCode(code);
      setDraft(null);
      setSaid(t('picker.saved', { model: modelName(l.model), code }));
    },
    [enabled, modelName, t],
  );

  const onHotkey = useCallback(
    (key: GameHotkey) => {
      if (key === 'picker') {
        if (draft) setDraft(null);
        else setDraft(look);
        return;
      }
      if (key === 'crowd') {
        const next = (crowdIndex + 1) % CROWD_SIZES.length;
        setCrowdIndex(next);
        setSaid(t('crowd.said', { count: CROWD_SIZES[next] }));
        return;
      }
      if (key === 'lineup') {
        setLineup((v) => !v);
        setSaid(lineup ? t('lineup.off') : t('lineup.on', { count: availableModels(CATALOG, enabled).length }));
        return;
      }
      if (key === 'institution') {
        const next = (listIndex + 1) % INSTITUTION_LISTS.length;
        const after = resolveLook(CATALOG, savedCode, INSTITUTION_LISTS[next]);
        setListIndex(next);
        setSaid(t('institution.said', { list: listName(next), model: modelName(after.model) }) + (after.model !== look.model ? ` ${t('institution.fallback')}` : ''));
        return;
      }
      if (key === 'broken') {
        const after = resolveLook(CATALOG, BROKEN_CODE, enabled);
        setSavedCode(BROKEN_CODE);
        setSaid(t('broken.said', { code: BROKEN_CODE, model: modelName(after.model) }));
        return;
      }
      if (key === 'quality') {
        const next: TextureQuality = quality === 512 ? 256 : 512;
        setQuality(next);
        setSaid(t('quality.said', { px: next }));
        return;
      }
      setShowParts((v) => !v);
    },
    [crowdIndex, draft, enabled, lineup, listIndex, listName, look, modelName, quality, savedCode, t],
  );
  useGameHotkeys(onHotkey, draft !== null);

  // As setas andam com o avatar (ou escolhem na janela) em vez de rolar a página (fora de campos de texto).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
      if (ARROWS.has(e.key) && !typing) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const shown = draft ?? look;
  const shownResolved = resolveLook(CATALOG, encodeLook(shown), enabled);
  const modelsKB = stats ? Math.round(stats.models.reduce((s, id) => s + (MODEL_BYTES[id] ?? 0), 0) / 1024) : 0;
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
        <a className="btn" href="../../../catalogo/poc-r3f-lowpoly-avatar-selection/">
          {t('nav.docs')}
        </a>
      </nav>
      <p className="eyebrow">{t('page.eyebrow')}</p>
      <h1>{t('page.title')}</h1>
      <p className="lead">{t('page.lead')}</p>

      <div className="controls">
        <div className="group">
          {button('picker', t('picker.open'), 'open-picker')}
          {button('crowd', t('crowd.button', { count: CROWD_SIZES[(crowdIndex + 1) % CROWD_SIZES.length] }), 'crowd')}
          {button('lineup', lineup ? t('lineup.hide') : t('lineup.show'), 'lineup')}
          {button('institution', t('institution.button'), 'institution')}
          {button('broken', t('broken.button'), 'broken')}
          {button('quality', t('quality.button', { px: quality === 512 ? 256 : 512 }), 'quality')}
          {button('parts', showParts ? t('parts.hide') : t('parts.show'), 'parts')}
        </div>
        <div className="group" role="group" aria-label={t('page.language')}>
          {LANGUAGES.map((l) => (
            <button key={l.id} type="button" lang={l.id} aria-pressed={l.id === language} onClick={() => setLanguage(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </div>

      <section className="scene" data-testid="scene" data-quality={quality} data-crowd={crowdSize} data-lineup={lineup} data-colleagues={colleagues.map(encodeLook).join(' ')}>
        <Suspense fallback={<p className="loader" role="status">{t('page.loading')}</p>}>
          <SceneCanvas
            arena={ARENA}
            ariaLabel={t('page.sceneLabel', { model: modelName(shownResolved.model), count: crowdSize })}
            look={shownResolved}
            colleagues={colleagues}
            crowdRef={crowdRef}
            pickerOpen={draft !== null}
            scale={AVATAR_SCALE}
            movement={movement}
            follow={follow}
            quality={quality}
            showParts={showParts}
            lineup={lineup}
            touchInput={readJoystick}
            onStats={setStats}
            dpr={quality === 256 ? 1 : [1, 2]}
          />
        </Suspense>
        {draft && <AvatarPicker catalog={CATALOG} draft={draft} enabled={enabled} onChange={setDraft} onSave={() => save(draft)} onCancel={() => setDraft(null)} touch={touch} />}
        {touch && !draft && <TouchJoystick inputRef={joystick} />}
      </section>
      <p className="game-said" role="status" data-testid="game-said">
        {said}
      </p>

      <section className="card info">
        <dl className="pairs">
          <dt>{t('panel.avatar')}</dt>
          <dd data-testid="look">
            {modelName(look.model)} · <code>{encodeLook(look)}</code>
          </dd>
          <dt>{t('panel.institution')}</dt>
          <dd data-testid="institution-list">{listName(listIndex)}</dd>
          <dt>{t('panel.drawCalls')}</dt>
          <dd data-testid="draw-calls">{stats ? t('panel.drawCallsInfo', { calls: stats.drawCalls, budget: DRAW_CALL_BUDGET, count: colleagues.length + 1 }) : '…'}</dd>
          <dt>{t('panel.fps')}</dt>
          <dd data-testid="fps">{stats ? t('panel.fpsInfo', { fps: Math.round(stats.fps), triangles: stats.triangles.toLocaleString(language) }) : '…'}</dd>
          <dt>{t('panel.weight')}</dt>
          <dd data-testid="weight">{stats ? t('panel.weightInfo', { models: stats.models.length, kb: modelsKB, gpu: (stats.textureBytes / 1048576).toFixed(1), px: quality }) : '…'}</dd>
        </dl>
        <h2>{t('page.keysTitle')}</h2>
        <ul className="keys">
          <li>{t('page.keysMove')}</li>
          <li>{t('page.keysPicker')}</li>
          <li>{t('page.keysOthers')}</li>
          <li>{t('page.keysTouch')}</li>
        </ul>
      </section>
    </main>
  );
}

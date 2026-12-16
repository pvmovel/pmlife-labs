// O leitor de PDF, numa janela do HUD. Este módulo e o adaptador do pdf.js formam o chunk carregado sob demanda
// (PdfReaderLoader.tsx): nada disto entra no bundle inicial.
// - Slide: uma página por vez, do tamanho que cabe; → ← PageDown PageUp passam, Home e End vão às pontas, e no toque
//   o deslize lateral passa a página.
// - Rolagem: as páginas em coluna, desenhadas só quando chegam perto da tela e descartadas quando se afastam (a memória
//   do celular não cresce com o tamanho do PDF); + e − mudam o zoom, a pinça também; o índice leva à página.
// - Nos dois: a camada de texto do pdf.js por cima do desenho (leitor de tela, seleção e Ctrl+F), a página atual
//   anunciada, e o lugar em que o aluno parou guardado no aparelho.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flattenOutline, type OutlineEntry } from '../../Domain/Outline';
import {
  apply,
  commandForKey,
  goTo,
  openReader,
  pinchZoom,
  setMode,
  setZoom,
  swipeCommand,
  type ReaderCommand,
  type ReaderMode,
  type ReaderState,
} from '../../Domain/Reader';
import type { ReaderOptions } from '../../Domain/ReaderOptions';
import { resumeFrom } from '../../Domain/Resume';
import { useI18n } from '../i18n/I18n';
import type { PdfDocument, PdfPage, PdfSource } from '../pdf/PdfSource';
import { loadResume, saveResume, type KeyValue } from '../storage';
import { Modal } from './Modal';

export interface PdfReaderProps {
  title: string;
  /** O endereço do arquivo (com hash, do próprio site). */
  url: string;
  options: ReaderOptions;
  storage: KeyValue;
  source: PdfSource;
  onClose: () => void;
}

interface Size {
  width: number;
  height: number;
}

/** Mede a área disponível (o ResizeObserver acompanha a rotação do celular e o redimensionar da janela). */
function useBoxSize(ref: RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** Uma página: o canvas e a camada de texto por cima, no tamanho da escala. */
function PageCanvas({ doc, n, scale, visible, estimate, label }: { doc: PdfDocument; n: number; scale: number; visible: boolean; estimate: Size; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<Size | null>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (!visible || scale <= 0) return;
    let alive = true;
    let page: PdfPage | null = null;
    setRendered(false);
    doc
      .page(n)
      .then(async (p) => {
        page = p;
        if (!alive) return p.release();
        setDims({ width: p.width, height: p.height });
        if (canvas.current) await p.render(canvas.current, scale);
        if (alive && text.current) await p.renderText(text.current, scale);
        if (alive) setRendered(true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      page?.release();
      // Fora da tela, a página volta a ser só um espaço reservado: o canvas é esvaziado e a memória, devolvida.
      if (canvas.current) {
        canvas.current.width = 0;
        canvas.current.height = 0;
      }
      text.current?.replaceChildren();
    };
  }, [doc, n, scale, visible]);

  const size = dims ?? estimate;
  return (
    <section
      className="pdf-page"
      data-page={n}
      data-rendered={rendered ? 'true' : 'false'}
      aria-label={label}
      style={{ width: Math.floor(size.width * scale), height: Math.floor(size.height * scale) }}
    >
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={text} className="textLayer" />
    </section>
  );
}

function SlideView({ doc, state, estimate, onCommand }: { doc: PdfDocument; state: ReaderState; estimate: Size; onCommand: (c: ReaderCommand) => void }) {
  const { t } = useI18n();
  const stage = useRef<HTMLDivElement>(null);
  const box = useBoxSize(stage);
  const start = useRef<{ x: number; y: number } | null>(null);
  // A escala que faz a página caber inteira (a página 1 dá a proporção; as outras se ajustam ao desenhar).
  const scale = box.width > 0 ? Math.min((box.width - 16) / estimate.width, (box.height - 16) / estimate.height) : 0;
  const label = t('reader.pageOf', { page: state.page, count: state.pageCount });
  return (
    <div
      ref={stage}
      className="viewer slide"
      data-testid="viewer"
      data-autofocus
      tabIndex={0}
      aria-label={label}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') start.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== 'touch' || !start.current) return;
        const command = swipeCommand(e.clientX - start.current.x, e.clientY - start.current.y);
        start.current = null;
        if (command) onCommand(command);
      }}
    >
      <PageCanvas doc={doc} n={state.page} scale={scale} visible estimate={estimate} label={label} />
    </div>
  );
}

function ScrollView({
  doc,
  state,
  estimate,
  scrollRequest,
  onVisiblePage,
  onZoom,
}: {
  doc: PdfDocument;
  state: ReaderState;
  estimate: Size;
  scrollRequest: { page: number; seq: number } | null;
  onVisiblePage: (page: number) => void;
  onZoom: (zoom: number) => void;
}) {
  const { t } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const box = useBoxSize(container);
  const scale = box.width > 0 ? ((box.width - 32) / estimate.width) * state.zoom : 0;
  const [visible, setVisible] = useState<ReadonlySet<number>>(() => new Set(typeof IntersectionObserver === 'undefined' ? range(state.pageCount) : []));

  // Desenha só o que está perto da tela (uma tela e meia acima e abaixo); o resto fica como espaço reservado.
  useEffect(() => {
    const root = container.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) =>
        setVisible((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const n = Number((e.target as HTMLElement).dataset.page);
            if (e.isIntersecting) next.add(n);
            else next.delete(n);
          }
          return next;
        }),
      { root, rootMargin: '150% 0px' },
    );
    root.querySelectorAll('.pdf-page').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [state.pageCount, scale]);

  // Ir a uma página (índice, Home/End, troca de modo, zoom): rola o contêiner até o topo dela.
  useLayoutEffect(() => {
    const root = container.current;
    if (!root || !scrollRequest || scale <= 0) return;
    const el = root.querySelector<HTMLElement>(`[data-page="${scrollRequest.page}"]`);
    if (el) root.scrollTop = el.offsetTop - 12;
  }, [scrollRequest, scale]);

  // A página atual é a que ocupa o terço de cima da área visível.
  const onScroll = () => {
    const root = container.current;
    if (!root) return;
    const line = root.scrollTop + root.clientHeight * 0.3;
    let current = 1;
    root.querySelectorAll<HTMLElement>('.pdf-page').forEach((el) => {
      if (el.offsetTop <= line) current = Number(el.dataset.page);
    });
    onVisiblePage(current);
  };

  // A pinça: dois dedos; o zoom é aplicado ao soltar (sem redesenhar a cada movimento).
  const zoomRef = useRef(state.zoom);
  zoomRef.current = state.zoom;
  useEffect(() => {
    const root = container.current;
    if (!root) return;
    let pinch: { distance: number; zoom: number; last: number } | null = null;
    const distance = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { distance: distance(e), zoom: zoomRef.current, last: distance(e) };
    };
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      pinch.last = distance(e);
    };
    const onEnd = (e: TouchEvent) => {
      if (!pinch || e.touches.length > 0) return;
      onZoom(pinchZoom(pinch.zoom, pinch.distance, pinch.last));
      pinch = null;
    };
    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onMove, { passive: false });
    root.addEventListener('touchend', onEnd);
    return () => {
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onMove);
      root.removeEventListener('touchend', onEnd);
    };
  }, [onZoom]);

  return (
    <div
      ref={container}
      className="viewer scroll"
      data-testid="viewer"
      data-autofocus
      tabIndex={0}
      aria-label={t('reader.scrollArea', { count: state.pageCount })}
      onScroll={onScroll}
    >
      {range(state.pageCount).map((n) => (
        <PageCanvas key={n} doc={doc} n={n} scale={scale} visible={visible.has(n)} estimate={estimate} label={t('reader.pageOf', { page: n, count: state.pageCount })} />
      ))}
    </div>
  );
}

function range(count: number): number[] {
  return Array.from({ length: count }, (_, i) => i + 1);
}

export default function PdfReader({ title, url, options, storage, source, onClose }: PdfReaderProps) {
  const { t } = useI18n();
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [estimate, setEstimate] = useState<Size | null>(null);
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState<ReaderState | null>(null);
  const [outline, setOutline] = useState<OutlineEntry[]>([]);
  const [showOutline, setShowOutline] = useState(false);
  const [scrollRequest, setScrollRequest] = useState<{ page: number; seq: number } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const viewerFocus = useRef(false);

  const requestScroll = (page: number) => setScrollRequest((r) => ({ page, seq: (r?.seq ?? 0) + 1 }));

  useEffect(() => {
    let alive = true;
    let opened: PdfDocument | null = null;
    source(url)
      .then(async (d) => {
        opened = d;
        if (!alive) return d.destroy();
        const first = await d.page(1);
        const size = { width: first.width, height: first.height };
        first.release();
        if (!alive) return;
        const resume = resumeFrom(loadResume(storage, options.file), d.pageCount, options.startMode);
        viewerFocus.current = true;
        setEstimate(size);
        setDoc(d);
        setState(openReader(d.pageCount, resume.mode, resume.page));
        requestScroll(resume.page);
        d.outline()
          .then((o) => alive && setOutline(flattenOutline(o, d.pageCount)))
          .catch(() => undefined);
      })
      .catch((e: unknown) => {
        // O aluno vê o aviso; o motivo fica no console, para o suporte (arquivo quebrado, rede, navegador).
        console.warn('O PDF não abriu:', e instanceof Error ? `${e.name}: ${e.message}` : e);
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      opened?.destroy();
    };
  }, [source, url, storage, options.file, options.startMode]);

  // Cada mudança de página ou de modo fica guardada no aparelho (o aluno pode fechar a qualquer momento).
  useEffect(() => {
    if (state) saveResume(storage, options.file, { page: state.page, mode: state.mode });
  }, [storage, options.file, state?.page, state?.mode]);

  const run = useCallback((command: ReaderCommand) => {
    const s = stateRef.current;
    if (!s) return;
    const next = apply(s, command);
    if (next === s) return;
    setState(next);
    if (next.mode === 'scroll') requestScroll(next.page);
  }, []);

  const changeMode = (mode: ReaderMode) => {
    if (!state || mode === state.mode) return;
    setState(setMode(state, mode));
    if (mode === 'scroll') requestScroll(state.page);
    viewerFocus.current = true;
  };

  const jump = (page: number) => {
    if (!state) return;
    setState(goTo(state, page));
    requestScroll(page);
    setShowOutline(false);
    viewerFocus.current = true;
  };

  const onZoom = useCallback((zoom: number) => {
    const s = stateRef.current;
    if (!s) return;
    const next = setZoom(s, zoom);
    if (next === s) return;
    setState(next);
    requestScroll(next.page);
  }, []);

  const onVisiblePage = useCallback((page: number) => {
    setState((s) => (s && s.page !== page ? { ...s, page } : s));
  }, []);

  // Depois de trocar o modo ou escolher no índice, o foco volta à área da página (onde as setas funcionam).
  useEffect(() => {
    if (!viewerFocus.current) return;
    viewerFocus.current = false;
    document.querySelector<HTMLElement>('[data-testid=viewer]')?.focus();
  });

  useEffect(() => {
    if (!state) return;
    const mode = state.mode;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea')) return;
      const command = commandForKey(e.key, mode);
      if (!command) return;
      e.preventDefault();
      run(command);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [state?.mode, run]);

  const body = () => {
    if (failed) return <p role="alert" data-testid="reader-error">{t('reader.error')}</p>;
    if (!doc || !state || !estimate)
      return (
        <p data-testid="reader-loading" className="viewer-loading" data-autofocus tabIndex={-1}>
          {t('reader.loading')}
        </p>
      );
    return (
      <>
        <div className="toolbar" role="toolbar" aria-label={t('reader.toolbar')}>
          <div className="segmented" role="group" aria-label={t('reader.mode')}>
            {(['slide', 'scroll'] as const).map((m) => (
              <button key={m} type="button" data-testid={`mode-${m}`} aria-pressed={state.mode === m} onClick={() => changeMode(m)}>
                {t(`reader.modes.${m}`)}
              </button>
            ))}
          </div>
          {state.mode === 'slide' ? (
            <div className="group">
              <button type="button" data-testid="prev" disabled={state.page === 1} onClick={() => run('prev')} aria-label={t('reader.prev')}>
                ←
              </button>
              <button type="button" data-testid="next" disabled={state.page === state.pageCount} onClick={() => run('next')} aria-label={t('reader.next')}>
                →
              </button>
            </div>
          ) : (
            <div className="group">
              <button type="button" data-testid="zoom-out" onClick={() => run('zoomOut')} aria-label={t('reader.zoomOut')}>
                −
              </button>
              <output data-testid="zoom-value" aria-label={t('reader.zoom')}>
                {Math.round(state.zoom * 100)}%
              </output>
              <button type="button" data-testid="zoom-in" onClick={() => run('zoomIn')} aria-label={t('reader.zoomIn')}>
                +
              </button>
            </div>
          )}
          <p className="page-status" data-testid="page-status" data-page={state.page} data-mode={state.mode} aria-live="polite">
            {t('reader.pageOf', { page: state.page, count: state.pageCount })}
          </p>
          {outline.length > 0 && (
            <button type="button" data-testid="outline-toggle" aria-expanded={showOutline} aria-controls="pdf-outline" onClick={() => setShowOutline((v) => !v)}>
              {t('reader.outline')}
            </button>
          )}
          {options.allowDownload && (
            <a className="button" data-testid="download" href={url} download>
              {t('reader.download')}
            </a>
          )}
        </div>
        {showOutline && (
          <nav id="pdf-outline" className="outline" aria-label={t('reader.outline')}>
            <ol>
              {outline.map((entry, i) => (
                <li key={i} style={{ paddingInlineStart: `${entry.depth}rem` }}>
                  <button type="button" data-testid="outline-item" aria-current={entry.page === state.page ? 'page' : undefined} onClick={() => jump(entry.page)}>
                    <span>{entry.title}</span> <span className="muted">{t('reader.pageShort', { page: entry.page })}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        )}
        {state.mode === 'slide' ? (
          <SlideView doc={doc} state={state} estimate={estimate} onCommand={run} />
        ) : (
          <ScrollView doc={doc} state={state} estimate={estimate} scrollRequest={scrollRequest} onVisiblePage={onVisiblePage} onZoom={onZoom} />
        )}
        <p className="keys-hint">{t(state.mode === 'slide' ? 'reader.keys.slide' : 'reader.keys.scroll')}</p>
      </>
    );
  };

  return (
    <Modal title={title} onClose={onClose} className="reader">
      {body()}
    </Modal>
  );
}

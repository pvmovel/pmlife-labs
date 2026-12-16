// O estado do leitor, em TypeScript puro: a página, o modo (slide ou rolagem) e o zoom. A tela só mostra o estado e
// traduz tecla, toque e botão num comando; a regra (limites, troca de modo sem perder a página, degraus do zoom) fica
// aqui, testada sem navegador.

/** Slide: uma página por vez, que cabe na tela. Rolagem: as páginas em coluna, com zoom e índice. */
export type ReaderMode = 'slide' | 'scroll';
export const READER_MODES: readonly ReaderMode[] = ['slide', 'scroll'];

/** Os degraus do zoom da rolagem (1 = a largura da página na coluna). */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export const DEFAULT_ZOOM = 1;

export interface ReaderState {
  /** A página atual, de 1 a `pageCount`. */
  page: number;
  pageCount: number;
  mode: ReaderMode;
  zoom: number;
}

export type ReaderCommand = 'next' | 'prev' | 'first' | 'last' | 'zoomIn' | 'zoomOut';

export function openReader(pageCount: number, mode: ReaderMode, page = 1): ReaderState {
  if (!Number.isInteger(pageCount) || pageCount < 1) throw new RangeError(`PDF sem páginas: ${pageCount}`);
  return { page: clampPage(page, pageCount), pageCount, mode, zoom: DEFAULT_ZOOM };
}

export function clampPage(page: number, pageCount: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(Math.trunc(page), 1), pageCount);
}

export function goTo(state: ReaderState, page: number): ReaderState {
  const next = clampPage(page, state.pageCount);
  return next === state.page ? state : { ...state, page: next };
}

/** Troca o modo mantendo a página: quem estava no slide 4 continua na página 4 da rolagem, e vice-versa. */
export function setMode(state: ReaderState, mode: ReaderMode): ReaderState {
  return mode === state.mode ? state : { ...state, mode };
}

/** O degrau mais próximo da escala pedida (o gesto de pinça dá uma escala contínua). */
export function nearestZoom(scale: number): number {
  return ZOOM_STEPS.reduce((best, step) => (Math.abs(step - scale) < Math.abs(best - scale) ? step : best), ZOOM_STEPS[0]);
}

function stepZoom(zoom: number, delta: 1 | -1): number {
  const i = ZOOM_STEPS.indexOf(nearestZoom(zoom) as (typeof ZOOM_STEPS)[number]);
  return ZOOM_STEPS[Math.min(Math.max(i + delta, 0), ZOOM_STEPS.length - 1)];
}

export function setZoom(state: ReaderState, zoom: number): ReaderState {
  const next = nearestZoom(zoom);
  return next === state.zoom ? state : { ...state, zoom: next };
}

export function apply(state: ReaderState, command: ReaderCommand): ReaderState {
  switch (command) {
    case 'next':
      return goTo(state, state.page + 1);
    case 'prev':
      return goTo(state, state.page - 1);
    case 'first':
      return goTo(state, 1);
    case 'last':
      return goTo(state, state.pageCount);
    case 'zoomIn':
      return setZoom(state, stepZoom(state.zoom, 1));
    case 'zoomOut':
      return setZoom(state, stepZoom(state.zoom, -1));
  }
}

/**
 * A tecla vira comando conforme o modo. No slide, as setas laterais e o PageUp/PageDown passam a página. Na rolagem,
 * as setas e o PageUp/PageDown continuam rolando do jeito do navegador (não são capturados); + e − mudam o zoom. Home
 * e End vão à primeira e à última página nos dois modos.
 */
export function commandForKey(key: string, mode: ReaderMode): ReaderCommand | null {
  if (key === 'Home') return 'first';
  if (key === 'End') return 'last';
  if (mode === 'slide') {
    if (key === 'ArrowRight' || key === 'PageDown') return 'next';
    if (key === 'ArrowLeft' || key === 'PageUp') return 'prev';
    return null;
  }
  if (key === '+' || key === '=') return 'zoomIn';
  if (key === '-' || key === '_') return 'zoomOut';
  return null;
}

/** O deslize lateral no slide: para a esquerda avança, para a direita volta. Abaixo do limite, ou mais vertical que
 * horizontal, não é deslize (é toque ou rolagem). */
export const SWIPE_MIN_PX = 50;
export function swipeCommand(dx: number, dy: number): ReaderCommand | null {
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) <= Math.abs(dy)) return null;
  return dx < 0 ? 'next' : 'prev';
}

/** A pinça na rolagem: a escala acompanha a razão entre a distância atual dos dois dedos e a do começo do gesto. */
export function pinchZoom(startZoom: number, startDistance: number, distance: number): number {
  if (startDistance <= 0 || distance <= 0) return startZoom;
  return nearestZoom(startZoom * (distance / startDistance));
}

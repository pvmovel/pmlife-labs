// Atalhos da PoC: 1 a 4 escolhem o traçado; G, R, C e F trocam a textura do chão, das ruas, das calçadas e das
// fachadas; B troca a da quadra mais perto do avatar, X a fachada do prédio no alcance e Y monta o mostruário das fachadas; 0 volta ao padrão; Q troca a
// resolução; P tenta publicar uma textura fora do catálogo. Nunca disparam enquanto se digita (input, textarea, select ou
// editor), nem com Ctrl/Cmd/Alt, nem ao segurar a tecla.
import { useEffect } from 'react';

export type GameHotkey =
  | 'layout-1'
  | 'layout-2'
  | 'layout-3'
  | 'layout-4'
  | 'ground'
  | 'street'
  | 'sidewalk'
  | 'facade'
  | 'block'
  | 'building'
  | 'showcase'
  | 'reset'
  | 'quality'
  | 'unknown';

const KEYS: Record<string, GameHotkey> = {
  '1': 'layout-1',
  '2': 'layout-2',
  '3': 'layout-3',
  '4': 'layout-4',
  g: 'ground',
  r: 'street',
  c: 'sidewalk',
  f: 'facade',
  b: 'block',
  x: 'building',
  y: 'showcase',
  '0': 'reset',
  q: 'quality',
  p: 'unknown',
};

/** A tecla de cada atalho, para os botões mostrarem (`aria-keyshortcuts` e o `<kbd>`). */
export const KEY_OF = Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [v, k.toUpperCase()])) as Record<GameHotkey, string>;

/** O alvo do evento é um lugar onde se digita? */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

export function useGameHotkeys(onHotkey: (key: GameHotkey) => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const hotkey = KEYS[e.key.toLowerCase()];
      if (!hotkey) return;
      e.preventDefault();
      onHotkey(hotkey);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onHotkey]);
}

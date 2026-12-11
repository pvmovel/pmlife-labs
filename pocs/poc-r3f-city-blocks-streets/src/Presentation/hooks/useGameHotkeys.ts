// Atalhos da PoC: 1 a 4 escolhem o traçado, K troca a escala do avatar e P tenta pôr um prédio sobre a rua. Nunca
// disparam enquanto se digita (input, textarea, select ou editor), nem com Ctrl/Cmd/Alt, nem ao segurar a tecla.
import { useEffect } from 'react';

export type GameHotkey = 'layout-1' | 'layout-2' | 'layout-3' | 'layout-4' | 'scale' | 'misplace';

const KEYS: Record<string, GameHotkey> = { '1': 'layout-1', '2': 'layout-2', '3': 'layout-3', '4': 'layout-4', k: 'scale', p: 'misplace' };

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

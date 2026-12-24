// Os atalhos do mundo (US111): E entra na sala do prédio em foco, R abre e fecha o tour, N vai à próxima parada e B
// volta uma, e o Esc sai da sala. Nunca disparam enquanto o visitante digita (input, textarea, select ou editor), nem
// com Ctrl/Cmd/Alt (Ctrl+R, Cmd+B... continuam sendo do navegador), nem ao segurar a tecla.
import { useEffect } from 'react';

export type GameHotkey = 'enter' | 'tour' | 'next' | 'back' | 'leave';

const KEYS: Record<string, GameHotkey> = { e: 'enter', r: 'tour', n: 'next', b: 'back', escape: 'leave' };

/** O alvo do evento é um lugar onde se digita? */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

/** A tecla do atalho, ou `null` (digitando, com modificador, repetida ou fora da lista). */
export function hotkeyOf(e: Pick<KeyboardEvent, 'key' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>): GameHotkey | null {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return null;
  return KEYS[e.key.toLowerCase()] ?? null;
}

export function useGameHotkeys(onHotkey: (key: GameHotkey) => boolean, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const hotkey = hotkeyOf(e);
      // Só toma a tecla quando ela fez alguma coisa: o Esc fora da sala continua livre para o navegador.
      if (hotkey && onHotkey(hotkey)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onHotkey, enabled]);
}

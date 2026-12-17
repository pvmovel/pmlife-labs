// Atalhos do jogo: E usa o que está perto (aqui, o elevador, ou a porta de um prédio na cidade); Esc e V saem do
// prédio, de qualquer andar (decisão do Pablo, 2026-12-17). Nunca disparam enquanto o aluno digita (input, textarea,
// select ou editor), nem com Ctrl/Cmd/Alt, nem ao segurar a tecla, nem quando outra janela já tratou a tecla.
import { useEffect } from 'react';

export type GameHotkey = 'interact' | 'leave';

const KEYS: Record<string, GameHotkey> = { e: 'interact', escape: 'leave', v: 'leave' };

/** O alvo do evento é um lugar onde se digita? */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

export function useGameHotkeys(onHotkey: (key: GameHotkey) => void, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const hotkey = KEYS[e.key.toLowerCase()];
      if (!hotkey) return;
      e.preventDefault();
      onHotkey(hotkey);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onHotkey, enabled]);
}

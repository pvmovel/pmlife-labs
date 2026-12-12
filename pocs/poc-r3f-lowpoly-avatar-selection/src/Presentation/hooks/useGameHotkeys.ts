// Atalhos da PoC: P abre a janela "Meu avatar"; N troca quantos colegas aparecem (0, 8 ou 24); M monta o mostruário; J troca a lista liberada
// pela instituição; X simula uma escolha quebrada vinda do servidor; Q troca o modo celular (paleta de 256 px e tela em
// 1×); K mostra as partes que aceitam cor. Nunca disparam enquanto se digita (input, textarea, select ou editor), nem
// com Ctrl/Cmd/Alt, nem ao segurar a tecla. Com a janela aberta, só o P (e o Esc, na própria janela) valem.
import { useEffect } from 'react';

export type GameHotkey = 'picker' | 'crowd' | 'lineup' | 'institution' | 'broken' | 'quality' | 'parts';

const KEYS: Record<string, GameHotkey> = {
  p: 'picker',
  n: 'crowd',
  m: 'lineup',
  j: 'institution',
  x: 'broken',
  q: 'quality',
  k: 'parts',
};

/** A tecla de cada atalho, para os botões mostrarem (`aria-keyshortcuts` e o `<kbd>`). */
export const KEY_OF = Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [v, k.toUpperCase()])) as Record<GameHotkey, string>;

/** O alvo do evento é um lugar onde se digita? */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

export function useGameHotkeys(onHotkey: (key: GameHotkey) => void, pickerOpen: boolean): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const hotkey = KEYS[e.key.toLowerCase()];
      if (!hotkey || (pickerOpen && hotkey !== 'picker')) return;
      e.preventDefault();
      onHotkey(hotkey);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onHotkey, pickerOpen]);
}

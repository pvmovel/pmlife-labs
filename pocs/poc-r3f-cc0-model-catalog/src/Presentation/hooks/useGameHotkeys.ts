// Atalhos da PoC (US68): 1 a 4 escolhem a cena; M troca o modelo do prédio no alcance e R gira esse modelo; O escolhe o
// objeto de decoração, T o põe na frente do avatar e X tira o mais perto; I liga e desliga a malha instanciada (para
// comparar os draw calls); F troca o encaixe do prédio na caixa (esticado ou na proporção); Q troca o atlas (1024 ou
// 512 px); P tenta publicar um modelo fora do catálogo; 0 volta a cidade às caixas. Nunca disparam enquanto se digita
// (input, textarea, select ou editor), nem com Ctrl/Cmd/Alt, nem ao segurar a tecla. WASD e as setas são do avatar.
import { useEffect } from 'react';

export type GameHotkey =
  | 'scene-1'
  | 'scene-2'
  | 'scene-3'
  | 'scene-4'
  | 'model'
  | 'rotate'
  | 'prop'
  | 'place'
  | 'remove'
  | 'instancing'
  | 'fit'
  | 'quality'
  | 'unknown'
  | 'reset';

const KEYS: Record<string, GameHotkey> = {
  '1': 'scene-1',
  '2': 'scene-2',
  '3': 'scene-3',
  '4': 'scene-4',
  m: 'model',
  r: 'rotate',
  o: 'prop',
  t: 'place',
  x: 'remove',
  i: 'instancing',
  f: 'fit',
  q: 'quality',
  p: 'unknown',
  '0': 'reset',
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

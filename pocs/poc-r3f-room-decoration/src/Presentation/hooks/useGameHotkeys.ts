// Atalhos da PoC (US110): 1 a 3 escolhem a sala; F troca a decoração (automática, feita à mão ou nenhuma); O escolhe o
// móvel e T o põe na frente do avatar; R gira o móvel mais perto e X tira o objeto mais perto; P pendura um quadro na
// parede mais perto (e B escolhe qual); I liga e desliga a malha instanciada (para comparar os draw calls); Q troca o
// atlas (1024 ou 512 px). WASD e as setas são do avatar, então nenhum atalho usa essas letras. Nunca disparam enquanto
// se digita (input, textarea, select ou editor), nem com Ctrl/Cmd/Alt, nem ao segurar a tecla.
import { useEffect } from 'react';

export type GameHotkey = 'room-1' | 'room-2' | 'room-3' | 'mode' | 'model' | 'place' | 'rotate' | 'remove' | 'picture' | 'hang' | 'instancing' | 'quality';

const KEYS: Record<string, GameHotkey> = {
  '1': 'room-1',
  '2': 'room-2',
  '3': 'room-3',
  f: 'mode',
  o: 'model',
  t: 'place',
  r: 'rotate',
  x: 'remove',
  b: 'picture',
  p: 'hang',
  i: 'instancing',
  q: 'quality',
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

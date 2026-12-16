import { describe, expect, it } from 'vitest';
import {
  apply,
  clampPage,
  commandForKey,
  goTo,
  nearestZoom,
  openReader,
  pinchZoom,
  setMode,
  setZoom,
  swipeCommand,
  ZOOM_STEPS,
  type ReaderCommand,
} from '../Domain/Reader';

const run = (commands: ReaderCommand[], start = openReader(12, 'slide')) => commands.reduce(apply, start);

describe('a navegação do leitor', () => {
  it('Gherkin da US63: um PDF de 12 páginas em modo slide, → três vezes, mostra a página 4', () => {
    const keys = ['ArrowRight', 'ArrowRight', 'ArrowRight'].map((k) => commandForKey(k, 'slide') as ReaderCommand);
    expect(run(keys).page).toBe(4);
  });

  it('não passa das pontas: antes da 1 e depois da última, fica onde está (o mesmo objeto, sem render à toa)', () => {
    const first = openReader(12, 'slide');
    expect(apply(first, 'prev')).toBe(first);
    const last = apply(first, 'last');
    expect(last.page).toBe(12);
    expect(apply(last, 'next')).toBe(last);
  });

  it('Home e End vão à primeira e à última página, nos dois modos', () => {
    for (const mode of ['slide', 'scroll'] as const) {
      expect(commandForKey('Home', mode)).toBe('first');
      expect(commandForKey('End', mode)).toBe('last');
    }
    expect(run(['last', 'first']).page).toBe(1);
  });

  it('trocar de modo mantém a página', () => {
    const s = setMode(run(['next', 'next', 'next']), 'scroll');
    expect(s).toMatchObject({ page: 4, mode: 'scroll' });
    expect(setMode(s, 'slide').page).toBe(4);
  });

  it('ir a uma página (o índice) corta nos limites e ignora o que não é número', () => {
    const s = openReader(12, 'scroll');
    expect(goTo(s, 7).page).toBe(7);
    expect(goTo(s, 99).page).toBe(12);
    expect(goTo(s, -3).page).toBe(1);
    expect(clampPage(Number.NaN, 12)).toBe(1);
    expect(clampPage(4.7, 12)).toBe(4);
  });

  it('abrir sem páginas é erro; abrir numa página guardada respeita os limites', () => {
    expect(() => openReader(0, 'slide')).toThrow(RangeError);
    expect(openReader(5, 'slide', 9).page).toBe(5);
  });
});

describe('as teclas por modo', () => {
  it('no slide, as setas laterais e o PageUp/PageDown passam a página', () => {
    expect(['ArrowRight', 'PageDown', 'ArrowLeft', 'PageUp'].map((k) => commandForKey(k, 'slide'))).toEqual(['next', 'next', 'prev', 'prev']);
  });

  it('na rolagem, as setas e o PageUp/PageDown ficam com o navegador (rolam); + e − mudam o zoom', () => {
    expect(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'ArrowRight'].map((k) => commandForKey(k, 'scroll'))).toEqual([null, null, null, null, null]);
    expect(['+', '=', '-', '_'].map((k) => commandForKey(k, 'scroll'))).toEqual(['zoomIn', 'zoomIn', 'zoomOut', 'zoomOut']);
  });

  it('no slide não há zoom pelo teclado (a página já cabe inteira)', () => {
    expect(commandForKey('+', 'slide')).toBeNull();
  });
});

describe('o zoom', () => {
  it('anda pelos degraus de 50% a 200% e para nas pontas', () => {
    const s = openReader(3, 'scroll');
    expect(s.zoom).toBe(1);
    expect(run(['zoomIn', 'zoomIn'], s).zoom).toBe(1.5);
    expect(run(['zoomIn', 'zoomIn', 'zoomIn', 'zoomIn', 'zoomIn'], s).zoom).toBe(2);
    expect(run(['zoomOut', 'zoomOut', 'zoomOut'], s).zoom).toBe(0.5);
  });

  it('a escala contínua vira o degrau mais próximo', () => {
    expect(nearestZoom(1.1)).toBe(1);
    expect(nearestZoom(1.4)).toBe(1.5);
    expect(nearestZoom(9)).toBe(2);
    expect(setZoom(openReader(1, 'scroll'), 0.7).zoom).toBe(0.75);
    expect(ZOOM_STEPS[0]).toBe(0.5);
  });
});

describe('os gestos', () => {
  it('o deslize para a esquerda avança, para a direita volta; curto ou vertical não conta', () => {
    expect(swipeCommand(-80, 10)).toBe('next');
    expect(swipeCommand(90, -5)).toBe('prev');
    expect(swipeCommand(-30, 0)).toBeNull();
    expect(swipeCommand(-60, 120)).toBeNull();
  });

  it('a pinça: abrir os dedos ao dobro dobra o zoom (no degrau); fechar diminui; distância zero não muda', () => {
    expect(pinchZoom(1, 100, 200)).toBe(2);
    expect(pinchZoom(1, 200, 100)).toBe(0.5);
    expect(pinchZoom(1.25, 100, 120)).toBe(1.5);
    expect(pinchZoom(1, 0, 100)).toBe(1);
  });
});

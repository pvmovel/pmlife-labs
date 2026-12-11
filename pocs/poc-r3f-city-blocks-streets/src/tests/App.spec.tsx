// A página na tela: os 4 traçados pelas teclas 1 a 4, a escala pela tecla K e o prédio sobre a rua recusado pela tecla P
// (nada muda na cena). A cena 3D é trocada por uma falsa que guarda as props.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campus } from '../Domain/Campus';
import { AVATAR_SCALE, LEGACY_SCALE } from '../Domain/Scale';
import { App, CITIES } from '../Presentation/App';
import { I18nProvider } from '../Presentation/i18n/I18n';

type SceneProps = { campus: Campus; scale: number; movement: { radius: number }; follow: { distance: number }; onNearbyChange: (id: string | null) => void; onDrawCalls: (n: number) => void; ariaLabel: string };
const scene: { props: SceneProps | null } = { props: null };
vi.mock('../Presentation/Engine3D/CampusCanvas', () => ({
  default: (props: SceneProps) => {
    useEffect(() => {
      scene.props = props;
    });
    return <div role="img" aria-label={props.ariaLabel} />;
  },
}));

const renderApp = async (initial: 'pt-BR' | 'en-US' = 'pt-BR') => {
  render(
    <I18nProvider initial={initial}>
      <App />
    </I18nProvider>,
  );
  await waitFor(() => expect(scene.props).not.toBeNull());
};
const key = (k: string) => fireEvent.keyDown(window, { key: k });

beforeEach(() => {
  scene.props = null;
});

describe('a cidade em quadras na tela', () => {
  it('abre na grade 5×5 com a escala nova', async () => {
    await renderApp();
    expect(scene.props?.campus).toBe(CITIES.grid5);
    expect(scene.props?.scale).toBe(AVATAR_SCALE);
    expect(screen.getByTestId('layout-info')).toHaveTextContent('10 prédios · 10 ruas · 36 quadras');
    expect(screen.getByRole('img', { name: /Grade 5×5, com 10 prédios e 10 ruas/ })).toBeInTheDocument();
  });

  it('as teclas 1 a 4 trocam o traçado, e os botões mostram a tecla', async () => {
    await renderApp();
    const expected = [
      ['1', 'none', '5 prédios · 0 ruas · 0 quadras'],
      ['2', 'grid3', '8 prédios · 6 ruas · 16 quadras'],
      ['4', 'radial', '7 prédios · 6 ruas · 0 quadras'],
      ['3', 'grid5', '10 prédios · 10 ruas · 36 quadras'],
    ] as const;
    for (const [k, id, info] of expected) {
      key(k);
      await waitFor(() => expect(scene.props?.campus).toBe(CITIES[id]));
      expect(screen.getByTestId('layout-info')).toHaveTextContent(info);
      expect(document.querySelector(`[data-layout="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
    }
    expect(document.querySelector('[data-layout="radial"]')).toHaveAttribute('aria-keyshortcuts', '4');
  });

  it('K troca a escala: a colisão e a câmera mudam juntas', async () => {
    await renderApp();
    const before = scene.props!;
    key('k');
    await waitFor(() => expect(scene.props?.scale).toBe(LEGACY_SCALE));
    expect(scene.props!.movement.radius).toBeGreaterThan(before.movement.radius);
    expect(scene.props!.follow.distance).toBeGreaterThan(before.follow.distance);
    expect(screen.getByTestId('scale')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('scale-info')).toHaveTextContent('1 · velocidade 6.0 m/s · colisão de 0.50 m');
  });

  it('Gherkin: P põe um prédio sobre a rua, a publicação é recusada apontando o prédio, e a cena não muda', async () => {
    await renderApp();
    key('p');
    expect(screen.getByTestId('game-said')).toHaveTextContent('Publicação recusada, nada mudou: Laboratório está sobre a rua (BUILDING_ON_STREET em /buildings/1).');
    expect(scene.props?.campus).toBe(CITIES.grid5);
    key('1');
    await waitFor(() => expect(scene.props?.campus).toBe(CITIES.none));
    key('p');
    expect(screen.getByTestId('game-said')).toHaveTextContent('Esta cidade não tem ruas');
  });

  it('o prédio no alcance e os draw calls medidos aparecem no painel', async () => {
    await renderApp();
    act(() => scene.props?.onNearbyChange('biblioteca'));
    expect(screen.getByTestId('building-prompt')).toHaveTextContent('Biblioteca');
    act(() => scene.props?.onDrawCalls(31));
    expect(screen.getByTestId('draw-calls')).toHaveTextContent('31 por quadro (orçamento do celular: 100)');
  });

  it('as teclas não disparam enquanto se digita', async () => {
    await renderApp();
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: '1' });
    expect(scene.props?.campus).toBe(CITIES.grid5);
    input.remove();
  });

  it('em inglês', async () => {
    await renderApp('en-US');
    expect(screen.getByTestId('layout-info')).toHaveTextContent('10 buildings · 10 streets · 36 blocks');
    key('p');
    expect(screen.getByTestId('game-said')).toHaveTextContent('Laboratory is on a street');
  });
});

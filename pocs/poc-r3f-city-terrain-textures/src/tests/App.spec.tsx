// A página na tela: as cidades de antes abrem no padrão, as teclas trocam a textura da cidade, da quadra e do prédio,
// 0 volta ao padrão, Q troca a resolução e P tenta publicar uma textura fora do catálogo (recusada, nada muda). A cena 3D
// é trocada por uma falsa que guarda as props.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campus } from '../Domain/Campus';
import type { ResolvedSurfaces } from '../Domain/Surfaces';
import { App, CITIES } from '../Presentation/App';
import { I18nProvider } from '../Presentation/i18n/I18n';

type SceneProps = { campus: Campus; resolved: ResolvedSurfaces; quality: number; onNearbyChange: (id: string | null) => void; onDrawCalls: (n: number) => void; ariaLabel: string };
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
const key = (k: string) => act(() => void fireEvent.keyDown(window, { key: k }));
const said = () => screen.getByTestId('game-said').textContent;

beforeEach(() => {
  scene.props = null;
  window.__avatar = undefined;
});

describe('a cidade com textura na tela', () => {
  it('Gherkin: cidade de antes ganha o padrão — abre na grade 3×3, sem campo de textura, com grama, asfalto, calçada e concreto', async () => {
    await renderApp();
    expect(scene.props?.campus).toBe(CITIES.grid3);
    expect(scene.props?.campus.surfaces).toBeUndefined();
    expect(scene.props?.resolved.ground.id).toBe('grama');
    expect(screen.getByTestId('surface-ground')).toHaveTextContent('Grama (padrão da plataforma)');
    expect(screen.getByTestId('surface-street')).toHaveTextContent('Asfalto (padrão da plataforma)');
    expect(screen.getByTestId('surface-sidewalk')).toHaveTextContent('Calçada de concreto (padrão da plataforma)');
    expect(screen.getByTestId('surface-facade')).toHaveTextContent('Concreto (padrão da plataforma)');
    expect(screen.getByTestId('weight')).toHaveTextContent('4 arquivos na cidade');
    expect(screen.getByRole('img', { name: /Grade 3×3, com 8 prédios, 6 ruas e o chão de Grama/ })).toBeInTheDocument();
  });

  it('G, R, C e F trocam a textura da cidade inteira; os botões mostram a tecla', async () => {
    await renderApp();
    key('g');
    expect(scene.props?.resolved.ground.id).toBe('terra');
    expect(screen.getByTestId('surface-ground')).toHaveTextContent('Terra (escolhida)');
    expect(said()).toBe('Chão da cidade: Terra.');
    key('r');
    key('c');
    key('f');
    expect(scene.props?.resolved.streets.id).toBe('paralelepipedo');
    expect(scene.props?.resolved.sidewalks.id).toBe('pedra-portuguesa');
    expect(new Set(Object.values(scene.props!.resolved.facades).map((s) => s.id))).toEqual(new Set(['tijolo']));
    expect(screen.getByTestId('kind-facade')).toHaveAttribute('aria-keyshortcuts', 'F');
  });

  it('B troca a quadra mais perto do avatar, e X a fachada do prédio no alcance', async () => {
    await renderApp();
    window.__avatar = { x: -11, z: -11, heading: 0 };
    key('b');
    key('b');
    expect(said()).toBe('Quadra 1: Terra.');
    expect(scene.props?.resolved.blocks.map((b) => b.surface.id)).toEqual(['terra']);
    expect(screen.getByTestId('own-info')).toHaveTextContent('1 de 16 quadras · 0 prédios');
    key('x');
    expect(said()).toBe('Chegue perto de um prédio para trocar a fachada dele.');
    act(() => scene.props?.onNearbyChange('biblioteca'));
    key('x');
    key('x');
    expect(said()).toBe('Fachada de Biblioteca: Tijolo.');
    expect(scene.props?.resolved.facades.biblioteca.id).toBe('tijolo');
    expect(scene.props?.resolved.facades.laboratorio.id).toBe('concreto');
    expect(screen.getByTestId('building-prompt')).toHaveTextContent('Tijolo');
  });

  it('Y monta o mostruário: cada prédio com uma fachada diferente; de novo, as próximas', async () => {
    await renderApp();
    expect(screen.getByTestId('showcase')).toHaveAttribute('aria-keyshortcuts', 'Y');
    key('y');
    const first = Object.values(scene.props!.resolved.facades).map((s) => s.id);
    expect(new Set(first).size).toBe(CITIES.grid3.buildings.length);
    expect(said()).toMatch(/^Mostruário das fachadas: Biblioteca: Concreto · .*Vidro com brises/);
    key('y');
    expect(said()).toMatch(/^Mostruário das fachadas: Biblioteca: Escritório com janelas · /);
    key('0');
    await waitFor(() => expect(scene.props?.campus).toEqual(CITIES.grid3));
  });

  it('0 volta ao padrão da plataforma: a cidade fica igual à publicada antes das texturas', async () => {
    await renderApp();
    key('g');
    key('f');
    key('0');
    await waitFor(() => expect(scene.props?.campus).toEqual(CITIES.grid3));
    expect(said()).toBe('Tudo no padrão da plataforma, como uma cidade publicada antes das texturas.');
  });

  it('Gherkin: textura desconhecida recusada — P aponta o campo, e nada muda', async () => {
    await renderApp();
    key('p');
    expect(said()).toBe('Publicação recusada, nada mudou: SURFACE_UNKNOWN em /buildings/0/surface.');
    expect(scene.props?.campus).toBe(CITIES.grid3);
  });

  it('na cidade sem grade não há quadra; Q troca a resolução', async () => {
    await renderApp();
    key('1');
    await waitFor(() => expect(scene.props?.campus).toBe(CITIES.none));
    key('b');
    expect(said()).toContain('Esta cidade não tem quadras');
    expect(scene.props?.quality).toBe(512);
    key('q');
    expect(scene.props?.quality).toBe(256);
    expect(said()).toBe('Texturas em 256 px.');
  });

  it('cada cidade guarda as próprias escolhas', async () => {
    await renderApp();
    key('g');
    key('3');
    await waitFor(() => expect(scene.props?.campus).toBe(CITIES.grid5));
    expect(scene.props?.resolved.ground.id).toBe('grama');
    key('2');
    await waitFor(() => expect(scene.props?.resolved.ground.id).toBe('terra'));
  });

  it('os draw calls aparecem no painel, e as teclas não disparam enquanto se digita', async () => {
    await renderApp();
    act(() => scene.props?.onDrawCalls(41));
    expect(screen.getByTestId('draw-calls')).toHaveTextContent('41 por quadro (orçamento do celular: 100)');
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'g' });
    expect(scene.props?.resolved.ground.id).toBe('grama');
    input.remove();
  });

  it('em inglês', async () => {
    await renderApp('en-US');
    expect(screen.getByTestId('surface-ground')).toHaveTextContent('Grass (platform default)');
    key('p');
    expect(said()).toBe('Publication refused, nothing changed: SURFACE_UNKNOWN at /buildings/0/surface.');
  });
});

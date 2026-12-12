// A página na tela (US65): o P abre a janela "Meu avatar", as setas trocam o personagem e as cores, o Enter salva no
// aparelho e a escolha volta ao recarregar; o J troca a lista da instituição (o personagem fora dela vira o padrão com
// as mesmas cores); o X simula uma escolha quebrada vinda do servidor; os botões mostram a tecla. A cena 3D é trocada
// por uma falsa que guarda as props.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AvatarLook } from '../Domain/AvatarLook';
import { App, BROKEN_CODE, colleagueCodes, CROWD_SIZES, STORAGE_KEY } from '../Presentation/App';
import { CATALOG } from '../Presentation/avatarCatalog';
import { I18nProvider } from '../Presentation/i18n/I18n';

type SceneProps = { look: AvatarLook; colleagues: AvatarLook[]; pickerOpen: boolean; quality: number; lineup: boolean; showParts: boolean; ariaLabel: string };
const scene: { props: SceneProps | null } = { props: null };
vi.mock('../Presentation/Engine3D/SceneCanvas', () => ({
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
  localStorage.clear();
});

describe('o avatar na tela', () => {
  it('quem ainda não escolheu entra com o personagem padrão, e 24 colegas com os deles', async () => {
    await renderApp();
    expect(scene.props?.look).toEqual({ model: 'kenney:female-b', skin: null, top: null, bottom: null });
    expect(screen.getByTestId('look')).toHaveTextContent('Kenney · female-b · kenney:female-b|||');
    expect(scene.props?.colleagues).toHaveLength(CROWD_SIZES[0]);
    expect(new Set(scene.props?.colleagues.map((c) => c.model.split(':')[0]))).toEqual(new Set(['kenney', 'kaykit', 'vuena', 'gobkit']));
    expect(screen.getByRole('img', { name: 'Praça 3D com o seu avatar (Kenney · female-b) e 24 colegas.' })).toBeInTheDocument();
  });

  it('Gherkin: colega vê o meu personagem com as minhas cores — a escolha de cada colega chega pelo texto curto e é desenhada como veio', async () => {
    await renderApp();
    const codes = colleagueCodes(CROWD_SIZES[0]);
    expect(scene.props?.colleagues[0]).toEqual(expect.objectContaining({ model: codes[0].split('|')[0] }));
    expect(colleagueCodes(3)).toEqual(codes.slice(0, 3));
    expect(new Set(codes.map((c) => c.split('|')[0])).size).toBe(codes.length);
  });

  it('P abre a janela; as setas trocam o personagem e a cor; Enter salva no aparelho e a escolha volta ao recarregar', async () => {
    await renderApp();
    key('p');
    expect(screen.getByTestId('picker')).toBeInTheDocument();
    expect(scene.props?.pickerOpen).toBe(true);
    key('ArrowRight');
    expect(screen.getByTestId('model-name')).toHaveTextContent('Kenney · female-c');
    expect(scene.props?.look.model).toBe('kenney:female-c');
    key('ArrowDown');
    key('ArrowRight');
    key('ArrowDown');
    key('ArrowRight');
    key('ArrowRight');
    key('Enter');
    expect(screen.queryByTestId('picker')).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBe('kenney:female-c|0|1|');
    expect(said()).toBe('Avatar salvo neste aparelho: Kenney · female-c (kenney:female-c|0|1|).');
    expect(scene.props?.look).toEqual({ model: 'kenney:female-c', skin: 0, top: 1, bottom: null });

    cleanup();
    scene.props = null;
    await renderApp();
    expect((scene.props as SceneProps | null)?.look).toEqual({ model: 'kenney:female-c', skin: 0, top: 1, bottom: null });
  });

  it('Esc cancela sem salvar; com a janela aberta, as outras teclas não disparam', async () => {
    await renderApp();
    key('p');
    key('ArrowRight');
    key('n');
    expect(scene.props?.colleagues).toHaveLength(CROWD_SIZES[0]);
    key('Escape');
    expect(screen.queryByTestId('picker')).toBeNull();
    expect(scene.props?.look.model).toBe('kenney:female-b');
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('o personagem sem pele (o robô) mostra a linha sem cor, e a cor que ficou da escolha anterior sai ao salvar', async () => {
    localStorage.setItem(STORAGE_KEY, 'kenney:alien|2||');
    await renderApp();
    key('p');
    key('ArrowRight');
    expect(screen.getByTestId('model-name')).toHaveTextContent('Kenney · robot');
    expect(screen.getByTestId('row-skin')).toHaveTextContent('este personagem não tem esta parte');
    expect(scene.props?.look.skin).toBeNull();
    key('Enter');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('kenney:robot|||');
  });

  it('Gherkin: escolha fora do catálogo volta ao padrão — J troca a lista da instituição, e o personagem fora dela vira o padrão com as mesmas cores', async () => {
    localStorage.setItem(STORAGE_KEY, 'kaykit:mage|1|2|3');
    await renderApp();
    expect(scene.props?.look.model).toBe('kaykit:mage');
    key('j');
    expect(screen.getByTestId('institution-list')).toHaveTextContent('só Kenney');
    expect(scene.props?.look).toEqual({ model: 'kenney:female-b', skin: 1, top: 2, bottom: 3 });
    expect(said()).toBe('A instituição liberou: só Kenney. O seu avatar: Kenney · female-b. O seu personagem não está na lista: vale o padrão, com as suas cores.');
    expect(scene.props?.colleagues.every((c) => c.model.startsWith('kenney:'))).toBe(true);
    key('p');
    expect(screen.getByTestId('model-name')).toHaveTextContent('(9/20)');
  });

  it('X simula uma escolha quebrada vinda do servidor: a cena desenha o padrão, sem erro', async () => {
    await renderApp();
    key('x');
    expect(said()).toBe(`Chegou do servidor "${BROKEN_CODE}": não vale, e a cena desenha Kenney · female-b.`);
    expect(scene.props?.look).toEqual({ model: 'kenney:female-b', skin: null, top: null, bottom: null });
  });

  it('N, M, Q e K trocam os colegas, o mostruário, a paleta e a vista das partes; os botões mostram a tecla', async () => {
    await renderApp();
    key('n');
    expect(scene.props?.colleagues).toHaveLength(CROWD_SIZES[1]);
    key('m');
    expect(scene.props?.lineup).toBe(true);
    expect(scene.props?.colleagues).toHaveLength(CATALOG.models.length);
    key('q');
    expect(scene.props?.quality).toBe(256);
    key('k');
    expect(scene.props?.showParts).toBe(true);
    for (const [id, k] of [['open-picker', 'P'], ['crowd', 'N'], ['lineup', 'M'], ['institution', 'J'], ['broken', 'X'], ['quality', 'Q'], ['parts', 'K']]) {
      expect(screen.getByTestId(id)).toHaveAttribute('aria-keyshortcuts', k);
    }
  });

  it('em inglês, os textos vêm do outro idioma', async () => {
    await renderApp('en-US');
    key('p');
    expect(screen.getByRole('dialog', { name: 'My avatar' })).toBeInTheDocument();
  });
});

// A página na tela (US68): as quatro cenas, as teclas do editor (M e R no prédio, O, T e X na decoração), a comparação
// (I, F e Q), o modelo fora do catálogo recusado (P) e a volta às caixas (0). A cena 3D é trocada por uma falsa que
// guarda as props.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campus } from '../Domain/Campus';
import { modelsOfKind, type Instance } from '../Domain/Models';
import { App, CATALOG, CITIES, TREE } from '../Presentation/App';
import { I18nProvider } from '../Presentation/i18n/I18n';

type SceneProps = {
  campus: Campus;
  groups: Map<string, Instance[]>;
  atlas: number;
  instanced: boolean;
  modeled: ReadonlySet<string>;
  obstacles: readonly unknown[];
  onNearbyChange: (id: string | null) => void;
  onDrawCalls: (n: number) => void;
  ariaLabel: string;
};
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
const near = (id: string) => act(() => scene.props?.onNearbyChange(id));
const BUILDINGS = modelsOfKind(CATALOG, 'building');

beforeEach(() => {
  scene.props = null;
  window.__avatar = undefined;
});

describe('as cenas', () => {
  it('abre na cena com modelos: todo prédio com modelo, a decoração e um grupo por modelo', async () => {
    await renderApp();
    expect(scene.props?.campus).toBe(CITIES.models);
    expect(scene.props?.modeled.size).toBe(8);
    expect(scene.props?.campus.props).toHaveLength(40);
    expect(scene.props?.instanced).toBe(true);
    expect(scene.props?.atlas).toBe(1024);
    expect(screen.getByTestId('models-info')).toHaveTextContent('8 de 8 prédios com modelo · 40 objetos de decoração');
    expect(screen.getByRole('img', { name: /cena Com modelos: 8 prédios \(8 com modelo\), 40 objetos de decoração e 6 ruas/ })).toBeInTheDocument();
  });

  it('Gherkin: cidade antiga continua igual — a cena 1 é a cidade publicada só com caixas, sem nenhum modelo', async () => {
    await renderApp();
    key('1');
    expect(scene.props?.campus).toBe(CITIES.boxes);
    expect(scene.props?.groups.size).toBe(0);
    expect(scene.props?.modeled.size).toBe(0);
    expect(scene.props?.obstacles).toEqual([]);
    expect(screen.getByTestId('models-info')).toHaveTextContent('0 modelos diferentes · 0 cópias · 0 de 8 prédios com modelo · 0 objetos de decoração');
  });

  it('Gherkin: modelo repetido em um draw call — a cena 3 tem 50 árvores num grupo só', async () => {
    await renderApp();
    key('3');
    expect([...scene.props!.groups.keys()]).toEqual([TREE]);
    expect(scene.props?.groups.get(TREE)).toHaveLength(50);
    expect(scene.props?.obstacles).toHaveLength(50);
    expect(screen.getByTestId('models-info')).toHaveTextContent('1 modelos diferentes · 50 cópias');
  });

  it('a cena 4 é a cidade cheia, com 300 objetos', async () => {
    await renderApp();
    key('4');
    expect(scene.props?.campus.props).toHaveLength(300);
    expect(scene.props?.modeled.size).toBe(10);
  });
});

describe('o editor', () => {
  it('M troca o modelo do prédio no alcance e, depois do último, volta à caixa; R gira o modelo', async () => {
    await renderApp();
    key('1');
    key('m');
    expect(said()).toBe('Chegue perto de um prédio primeiro.');
    near('biblioteca');
    key('r');
    expect(said()).toBe('Este prédio é uma caixa: escolha um modelo com M antes de girar.');
    key('m');
    expect(scene.props?.campus.buildings[0].model).toBe(BUILDINGS[0].id);
    expect(scene.props?.modeled.has('biblioteca')).toBe(true);
    expect(said()).toBe('Biblioteca: Loja de esquina.');
    expect(screen.getByTestId('building-prompt')).toHaveTextContent('Loja de esquina');
    key('r');
    expect(scene.props?.campus.buildings[0].modelRotation).toBe(90);
    expect(said()).toBe('Biblioteca: modelo girado para 90°.');
    for (let i = 1; i < BUILDINGS.length; i++) key('m');
    key('m');
    expect(scene.props?.campus.buildings[0].model).toBeUndefined();
    expect(said()).toBe('Biblioteca: Caixa (sem modelo).');
  });

  it('O escolhe o objeto, T põe na frente do avatar e X tira o mais perto', async () => {
    await renderApp();
    key('1');
    window.__avatar = { x: -3.75, z: -5.25, heading: 0 };
    key('o');
    expect(said()).toBe('Objeto escolhido: Carvalho.');
    expect(screen.getByTestId('prop')).toHaveTextContent('Objeto: Carvalho');
    key('t');
    expect(scene.props?.campus.props).toEqual([{ model: 'kenney-nature:arvore-carvalho', at: [-3.75, -3.75] }]);
    expect(scene.props?.obstacles).toHaveLength(1);
    expect(said()).toBe('Posto na frente do avatar: Carvalho.');
    key('x');
    expect(scene.props?.campus.props).toBeUndefined();
    expect(said()).toBe('Carvalho tirado.');
    key('x');
    expect(said()).toBe('Nenhum objeto a até 3 m do avatar.');
  });

  it('o objeto em cima do asfalto é recusado, apontando o campo, e nada muda', async () => {
    await renderApp();
    key('1');
    window.__avatar = { x: 0, z: 12.5, heading: 0 };
    key('t');
    expect(scene.props?.campus).toBe(CITIES.boxes);
    expect(said()).toBe('Recusado, nada mudou: PROP_ON_STREET em /props/0/at');
  });

  it('Gherkin: modelo fora do catálogo recusado — P aponta o campo, e nada muda; 0 volta às caixas', async () => {
    await renderApp();
    key('p');
    expect(scene.props?.campus).toBe(CITIES.models);
    expect(said()).toBe('Recusado, nada mudou: MODEL_UNKNOWN em /buildings/0/model');
    key('0');
    expect(scene.props?.campus.props).toBeUndefined();
    expect(scene.props?.campus.buildings.some((b) => b.model)).toBe(false);
    expect(said()).toBe('A cidade voltou às caixas, como antes da US68.');
  });
});

describe('a comparação', () => {
  it('I desliga e liga a instância; F troca o encaixe; Q troca o atlas', async () => {
    await renderApp();
    key('i');
    expect(scene.props?.instanced).toBe(false);
    expect(screen.getByTestId('drawing')).toHaveTextContent('Uma malha por cópia');
    key('i');
    expect(scene.props?.instanced).toBe(true);
    const before = scene.props!.groups;
    key('f');
    expect(screen.getByTestId('scene').dataset.fit).toBe('keep');
    expect(scene.props?.groups).not.toBe(before);
    expect(said()).toBe('Os modelos dos prédios ficam na proporção deles, do maior tamanho que cabe na caixa.');
    key('q');
    expect(scene.props?.atlas).toBe(512);
    expect(said()).toBe('Atlas de 512 px.');
  });

  it('cada cena guarda as próprias edições', async () => {
    await renderApp();
    key('0');
    key('2');
    expect(scene.props?.campus.props).toBeUndefined();
    key('3');
    expect(scene.props?.campus).toBe(CITIES.trees);
  });

  it('os draw calls aparecem no painel, e as teclas não disparam enquanto se digita', async () => {
    await renderApp();
    act(() => scene.props?.onDrawCalls(23));
    expect(screen.getByTestId('draw-calls')).toHaveTextContent('23 por quadro (orçamento do celular: 100)');
    const input = document.createElement('input');
    document.body.appendChild(input);
    act(() => void fireEvent.keyDown(input, { key: '1' }));
    expect(scene.props?.campus).toBe(CITIES.models);
    input.remove();
  });

  it('em inglês', async () => {
    await renderApp('en-US');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('A city with 3D models');
    key('p');
    expect(said()).toBe('Refused, nothing changed: MODEL_UNKNOWN at /buildings/0/model');
  });
});

// A página na tela (US110): as três salas com a decoração automática, a troca do modo (F), as edições pelas teclas (T, R,
// X, P), a recusa com o código e o caminho, a comparação (I e Q) e os textos nos dois idiomas. A cena 3D é trocada por uma
// falsa que guarda as props.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Footprint, Room } from '../Domain/Room';
import { autoRoomProps, roomDecorProblems, type Instance } from '../Domain/RoomDecor';
import { App, CATALOG, ROOMS } from '../Presentation/App';
import { I18nProvider } from '../Presentation/i18n/I18n';
import { KEY_OF } from '../Presentation/hooks/useGameHotkeys';

type SceneProps = { room: Room; groups: Map<string, Instance[]>; atlas: number; instanced: boolean; obstacles: readonly Footprint[]; ariaLabel: string };
const scene: { props: SceneProps | null } = { props: null };
vi.mock('../Presentation/Engine3D/RoomCanvas', () => ({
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
const data = (k: string) => screen.getByTestId('scene').dataset[k];
const copies = () => [...scene.props!.groups.values()].reduce((s, l) => s + l.length, 0);

beforeEach(() => {
  scene.props = null;
  window.__avatar = undefined;
});

describe('as salas', () => {
  it('abre na sala do Git com a decoração automática, uma cópia por objeto e os móveis como obstáculos', async () => {
    await renderApp();
    const auto = autoRoomProps(ROOMS[0], CATALOG);
    expect(scene.props?.room.props).toBeUndefined();
    expect(data('mode')).toBe('auto');
    expect(copies()).toBe(auto.length);
    expect(scene.props!.obstacles.length).toBeGreaterThan(ROOMS[0].stations.length + 5);
    expect(screen.getByRole('img', { name: `Sala 3D Git: 3 estações e ${auto.length} objetos de decoração.` })).toBeInTheDocument();
    expect(screen.getByTestId('decor-info')).toHaveTextContent(/^Automática · \d+ no chão e \d+ na parede/);
  });
  it('1 a 3 trocam a sala', async () => {
    await renderApp();
    await key('3');
    expect(scene.props?.room.id).toBe('sala-produto');
    await key('2');
    expect(scene.props?.room.elevator).toBeDefined();
  });
  it('F alterna entre a automática, a feita à mão (a partir da automática) e nenhuma', async () => {
    await renderApp();
    const n = copies();
    await key('f');
    expect(data('mode')).toBe('hand');
    expect(scene.props?.room.props).toHaveLength(n);
    await key('f');
    expect(data('mode')).toBe('none');
    expect(copies()).toBe(0);
    expect(scene.props?.room.decor).toBe('none');
    await key('f');
    expect(data('mode')).toBe('auto');
  });
});

describe('as edições', () => {
  it('T põe o móvel escolhido à frente do avatar e vira a decoração feita à mão', async () => {
    await renderApp();
    const n = copies();
    window.__avatar = { x: 0, z: 4, heading: Math.PI };
    await key('t');
    expect(said()).toBe('Cacto posto na frente do avatar.');
    expect(data('mode')).toBe('hand');
    expect(scene.props?.room.props).toHaveLength(n + 1);
    expect(roomDecorProblems(scene.props!.room, CATALOG)).toEqual([]);
  });
  it('a recusa aponta o código e o caminho, e nada muda', async () => {
    await renderApp();
    const n = copies();
    window.__avatar = { x: 0, z: -0.4, heading: Math.PI };
    await key('t');
    expect(said()).toMatch(/^Recusado, nada mudou: PROP_ON_STATION em \/props\/\d+\/at \(em cima de uma estação\)$/);
    expect(data('mode')).toBe('auto');
    expect(copies()).toBe(n);
  });
  it('R gira o móvel mais perto; X tira o objeto mais perto; P pendura um quadro na parede', async () => {
    await renderApp();
    const n = copies();
    window.__avatar = { x: 0, z: 4, heading: Math.PI };
    await key('t');
    await key('r');
    expect(said()).toBe('Cacto girado para 90°.');
    await key('x');
    expect(said()).toBe('Cacto tirado da sala.');
    expect(scene.props?.room.props).toHaveLength(n);
    window.__avatar = { x: -8, z: 0, heading: -Math.PI / 2 };
    await key('b');
    await key('p');
    expect(said()).toMatch(/pendurado na parede\.$/);
    expect(scene.props?.room.props?.at(-1)).toMatchObject({ wall: 'west', offset: 0 });
  });
  it('O e B escolhem o móvel e o quadro, sem mudar a sala', async () => {
    await renderApp();
    await key('o');
    expect(said()).toMatch(/^Móvel escolhido: /);
    await key('b');
    expect(said()).toMatch(/^Para a parede: /);
    expect(data('mode')).toBe('auto');
  });
});

describe('a comparação e os textos', () => {
  it('I desliga a instância e Q troca o atlas', async () => {
    await renderApp();
    expect(scene.props?.instanced).toBe(true);
    expect(scene.props?.atlas).toBe(1024);
    await key('i');
    expect(scene.props?.instanced).toBe(false);
    await key('q');
    expect(scene.props?.atlas).toBe(512);
  });
  it('todo botão mostra a tecla, e nenhuma tecla é do avatar (WASD)', async () => {
    await renderApp();
    expect(Object.values(KEY_OF).filter((k) => 'WASD'.includes(k))).toEqual([]);
    for (const b of screen.getAllByRole('button').filter((b) => b.dataset.testid)) expect(b).toHaveAttribute('aria-keyshortcuts');
  });
  it('em inglês', async () => {
    await renderApp('en-US');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Decorated rooms that never block the way to a station');
    window.__avatar = { x: 0, z: -0.4, heading: Math.PI };
    await key('t');
    expect(said()).toMatch(/^Refused, nothing changed: PROP_ON_STATION at \/props\/\d+\/at \(on top of a station\)$/);
  });
});

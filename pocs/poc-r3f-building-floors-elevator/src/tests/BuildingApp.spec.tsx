// Os cenários do Gherkin da US76 na tela: perto do elevador, o E abre o menu dos andares; o número escolhe o andar; o
// andar bloqueado diz o motivo e deixa o aluno onde está; o clique (ou toque) escolhe; Esc sai do prédio de qualquer
// andar; o prédio de antes não tem elevador; e o prédio de 11 andares é recusado. A cena 3D é trocada por uma falsa
// que guarda as props (o 3D de verdade está no e2e).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Elevator, Room } from '../Domain/Room';
import { App } from '../Presentation/App';
import type { Spawn } from '../Presentation/Engine3D/RoomCanvas';
import { I18nProvider } from '../Presentation/i18n/I18n';

type SceneProps = { room: Room; elevator?: Elevator; spawn: Spawn; onNearbyChange: (id: string | null) => void; onPickElevator: () => void; paused: boolean };
const scene: { props: SceneProps | null } = { props: null };
vi.mock('../Presentation/Engine3D/RoomCanvas', () => ({
  default: (props: SceneProps) => {
    useEffect(() => {
      scene.props = props;
    });
    return <div data-testid="fake-scene" />;
  },
}));

const renderApp = async () => {
  render(
    <I18nProvider initial="pt-BR">
      <App />
    </I18nProvider>,
  );
  await waitFor(() => expect(scene.props).not.toBeNull());
};
const nearElevator = () => act(() => scene.props!.onNearbyChange('elevator'));
const press = (key: string, code = key) => fireEvent.keyDown(document.activeElement ?? document.body, { key, code });
const where = () => screen.getByTestId('where').textContent;
const menu = () => screen.getByRole('dialog');

describe('US76: o elevador na tela', () => {
  beforeEach(() => {
    scene.props = null;
  });

  it('Gherkin "Subir pelo elevador": perto do elevador, o E abre o menu com o andar atual destacado, e a tecla 2 leva ao 1º andar, na frente do elevador', async () => {
    await renderApp();
    expect(where()).toBe('Centro de Dados · Térreo: Recepção');
    nearElevator();
    expect(screen.getByTestId('elevator-prompt')).toHaveTextContent('Elevador');
    fireEvent.keyDown(window, { key: 'e' });
    const list = within(menu()).getByRole('listbox', { name: 'Andares' });
    const options = within(list).getAllByRole('option');
    expect(options.map((o) => o.getAttribute('aria-keyshortcuts'))).toEqual(['1', '2', '3']);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(options[0]).toHaveTextContent('Você está aqui');
    expect(options[2]).toHaveAttribute('aria-disabled', 'true');
    expect(scene.props!.paused).toBe(true);
    const seq = scene.props!.spawn.seq;
    press('2', 'Digit2');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(where()).toBe('Centro de Dados · 1º andar: Sala de SQL'));
    expect(scene.props!.spawn.seq).toBe(seq + 1);
    expect(scene.props!.spawn.at.x).toBeCloseTo(3.5);
    expect(scene.props!.room.doorX).toBeNull();
    expect(screen.getByTestId('notice')).toHaveTextContent('Você chegou ao 1º andar, na frente do elevador.');
    await waitFor(() => expect(scene.props!.paused).toBe(false));
  });

  it('Gherkin "Andar bloqueado": sem a missão, a tecla 3 diz o motivo e o aluno continua no térreo; com a missão, ela leva ao 2º andar', async () => {
    await renderApp();
    nearElevator();
    fireEvent.keyDown(window, { key: 'e' });
    press('3', 'Digit3');
    expect(within(menu()).getByTestId('said')).toHaveTextContent('2º andar bloqueado: conclua a missão "Montar as consultas" para subir.');
    expect(within(menu()).getAllByRole('option')[2]).toHaveTextContent('Bloqueado: conclua a missão "Montar as consultas"');
    press('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(where()).toBe('Centro de Dados · Térreo: Recepção');
    fireEvent.click(screen.getByTestId('mission'));
    fireEvent.keyDown(window, { key: 'e' });
    press('3', 'Digit3');
    await waitFor(() => expect(where()).toBe('Centro de Dados · 2º andar: Laboratório de consultas'));
  });

  it('Gherkin "Menu pelo toque e pelo mouse": tocar no elevador abre o menu, e tocar no 1º andar leva até ele', async () => {
    await renderApp();
    act(() => scene.props!.onPickElevator());
    fireEvent.click(within(menu()).getAllByRole('option')[1]);
    await waitFor(() => expect(where()).toBe('Centro de Dados · 1º andar: Sala de SQL'));
  });

  it('Esc sai do prédio de qualquer andar; na cidade, a Biblioteca (o prédio de antes) abre pela porta, sem elevador', async () => {
    await renderApp();
    nearElevator();
    fireEvent.keyDown(window, { key: 'e' });
    press('2', 'Digit2');
    await waitFor(() => expect(where()).toContain('1º andar'));
    await waitFor(() => expect(scene.props!.paused).toBe(false));
    fireEvent.keyDown(window, { key: 'Escape' });
    const outside = await screen.findByTestId('outside');
    expect(screen.getByTestId('notice')).toHaveTextContent('Você saiu do prédio e está na cidade.');
    scene.props = null;
    fireEvent.keyDown(within(outside).getByRole('listbox'), { key: '2', code: 'Digit2' });
    await waitFor(() => expect(scene.props).not.toBeNull());
    expect(where()).toBe('Biblioteca · Térreo: Recepção');
    expect(scene.props!.elevator).toBeUndefined();
    act(() => scene.props!.onNearbyChange(null));
    fireEvent.keyDown(window, { key: 'e' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Gherkin "Mais de 10 andares": tentar publicar o prédio com 11 andares é recusado, apontando o prédio', async () => {
    await renderApp();
    fireEvent.click(screen.getByTestId('publish-11'));
    const items = within(screen.getByTestId('problems')).getAllByRole('listitem');
    expect(items.map((li) => `${li.dataset.code}@${li.dataset.building}`)).toEqual(['FLOORS_TOO_MANY@centro-de-dados']);
    expect(items[0]).toHaveTextContent('Centro de Dados passou de 10 andares (o térreo e mais 9)');
  });

  it('em inglês, o menu e o andar vêm traduzidos', async () => {
    await renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    expect(where()).toBe('Data Center · Ground floor: Reception');
    act(() => scene.props!.onPickElevator());
    expect(within(menu()).getAllByRole('option')[2]).toHaveTextContent('Floor 2: Query Lab');
  });
});

// Os cenários da US111 na tela: o R abre o painel da guia, o N leva à próxima parada (com o teleporte) e o B volta;
// a parada com sala entra na sala; o Esc na sala sai da sala, e não do tour; o R fecha, e o R de novo reabre onde
// parou; "Fazer o tour" na boas-vindas e o ?tour=1 começam o tour; as teclas não valem enquanto se digita. A cena 3D é
// trocada por uma falsa que guarda as props.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place } from '../Domain/World';
import { App, STORAGE_KEY } from '../Presentation/App';
import { I18nProvider } from '../Presentation/i18n/I18n';

type SceneProps = { place: Place; spawn: { key: number }; highlightId: string | null; active: boolean; ariaLabel: string; onNearbyChange: (id: string | null) => void; onPick: (id: string) => void };
const scene = vi.hoisted(() => ({ props: null as SceneProps | null }));
vi.mock('../Presentation/Engine3D/WorldCanvas', () => ({
  default: (props: SceneProps) => {
    useEffect(() => {
      scene.props = props;
    });
    return <div role="img" aria-label={props.ariaLabel} />;
  },
}));

const touchScreen = (coarse: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: coarse && q === '(pointer: coarse)' }));
const renderApp = async () => {
  render(
    <I18nProvider>
      <App fadeMs={0} />
    </I18nProvider>,
  );
  await waitFor(() => expect(scene.props).not.toBeNull());
};
const key = (k: string, target: Window | Element = window) => fireEvent.keyDown(target, { key: k });
const panel = () => screen.getByTestId('guide-panel');
const progress = () => screen.getByTestId('tour-progress').textContent;
const live = () => screen.getByTestId('guide-live');
/** Espera o teleporte terminar e o painel mostrar a parada `n` (de 1 a 6). */
const arrivedAt = (n: number) => waitFor(() => expect(panel()).toHaveAttribute('data-status', 'at')).then(() => expect(progress()).toBe(`Parada ${n} de 6`));
const skipWelcome = () => fireEvent.click(within(screen.getByTestId('welcome')).getByRole('button', { name: 'Explorar sozinho' }));

beforeEach(() => {
  scene.props = null;
  touchScreen(false);
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(() => vi.unstubAllGlobals());

describe('US111: o tour guiado', () => {
  it('o R abre o painel da guia na 1ª parada, com o nome, o progresso e o texto numa região aria-live', async () => {
    await renderApp();
    skipWelcome();
    expect(screen.queryByTestId('guide-panel')).not.toBeInTheDocument();
    key('r');
    expect(panel()).toHaveAttribute('data-status', 'traveling');
    expect(screen.getByTestId('fade')).toHaveAttribute('data-active', 'true');
    expect(scene.props?.active).toBe(false);
    await arrivedAt(1);
    expect(screen.getByTestId('fade')).not.toHaveAttribute('data-active');
    expect(panel()).toHaveAccessibleName('Tour guiado · Lia, a guia');
    expect(panel().tagName).toBe('ASIDE');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(live()).toHaveAttribute('aria-live', 'polite');
    expect(within(live()).getByRole('heading', { name: 'Bem-vindo à sede' })).toBeInTheDocument();
    expect(within(panel()).getByRole('button', { name: /Anterior/ })).toBeDisabled();
    // O painel não é modal: o avatar continua andando.
    expect(scene.props?.active).toBe(true);
  });

  it('o N leva às paradas seguintes, com o teleporte; o B volta; a cidade muda', async () => {
    await renderApp();
    skipWelcome();
    key('r');
    await arrivedAt(1);
    const before = scene.props!.spawn.key;
    key('n');
    await arrivedAt(2);
    expect(scene.props?.place).toEqual({ city: 'sede', room: null });
    expect(scene.props?.highlightId).toBe('portal');
    expect(scene.props!.spawn.key).toBeGreaterThan(before);
    expect(live()).toHaveTextContent('O Portal dos cursos');
    key('b');
    await arrivedAt(1);
    for (const n of [2, 3, 4]) {
      key('n');
      await arrivedAt(n);
    }
    expect(scene.props?.place).toEqual({ city: 'idiomas', room: null });
    expect(screen.getByTestId('place')).toHaveTextContent('Curso de inglês · Fase 1');
  });

  it('a parada com sala entra direto na sala e destaca o recurso; o Esc sai da sala, e não do tour', async () => {
    await renderApp();
    skipWelcome();
    key('r');
    await arrivedAt(1);
    key('n');
    await arrivedAt(2);
    key('n');
    await arrivedAt(3);
    expect(scene.props?.place).toEqual({ city: 'sede', room: 'auditorio' });
    expect(scene.props?.highlightId).toBe('quadro-boas-vindas');
    expect(screen.getByTestId('place')).toHaveTextContent('Sede da plataforma › Auditório');
    expect(screen.getByRole('img')).toHaveAccessibleName('Sede da plataforma › Auditório. Na parede: Quadro de boas-vindas, Totem: vídeo de apresentação.');
    key('Escape');
    expect(scene.props?.place).toEqual({ city: 'sede', room: null });
    expect(panel()).toHaveAttribute('data-status', 'at');
    expect(progress()).toBe('Parada 3 de 6');
  });

  it('o R fecha o tour, e o R de novo reabre onde parou; depois de recarregar também', async () => {
    await renderApp();
    skipWelcome();
    key('r');
    await arrivedAt(1);
    key('n');
    await arrivedAt(2);
    key('r');
    expect(screen.queryByTestId('guide-panel')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('1');
    key('r');
    await arrivedAt(2);
    expect(within(panel()).getByRole('button', { name: 'Recomeçar' })).toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Recomeçar' }));
    await arrivedAt(1);
  });

  it('o fim do tour: Recomeçar e Encerrar; encerrado, o próximo tour começa do início', async () => {
    window.localStorage.setItem(STORAGE_KEY, '5');
    await renderApp();
    expect(within(screen.getByTestId('welcome')).getByRole('button', { name: 'Continuar o tour (parada 6)' })).toHaveFocus();
    fireEvent.click(within(screen.getByTestId('welcome')).getByRole('button', { name: /Continuar o tour/ }));
    await arrivedAt(6);
    fireEvent.click(within(panel()).getByRole('button', { name: /Próxima/ }));
    await waitFor(() => expect(panel()).toHaveAttribute('data-status', 'end'));
    expect(within(live()).getByRole('heading', { name: 'Fim do tour' })).toBeInTheDocument();
    expect(within(panel()).getByRole('button', { name: 'Recomeçar' })).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    key('n');
    expect(screen.queryByTestId('guide-panel')).not.toBeInTheDocument();
    key('r');
    await arrivedAt(1);
  });

  it('"Fazer o tour" na boas-vindas começa o tour; "Explorar sozinho" e o Esc só fecham a janela', async () => {
    await renderApp();
    const welcome = screen.getByRole('dialog', { name: 'Boas-vindas à vitrine' });
    expect(within(welcome).getByRole('button', { name: 'Fazer o tour' })).toHaveFocus();
    // Com a janela aberta, as teclas do mundo não valem.
    key('r');
    expect(screen.queryByTestId('guide-panel')).not.toBeInTheDocument();
    key('Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('guide-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('open-tour'));
    await arrivedAt(1);
  });

  it('o endereço com ?tour=1 começa o tour sozinho, sem a boas-vindas', async () => {
    window.history.replaceState(null, '', '/?tour=1');
    await renderApp();
    expect(screen.queryByTestId('welcome')).not.toBeInTheDocument();
    await arrivedAt(1);
  });

  it('as teclas não valem enquanto se digita, nem com Ctrl', async () => {
    await renderApp();
    skipWelcome();
    const notes = screen.getByTestId('notes');
    notes.focus();
    key('r', notes);
    expect(screen.queryByTestId('guide-panel')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    expect(screen.queryByTestId('guide-panel')).not.toBeInTheDocument();
    key('r');
    await arrivedAt(1);
    key('n', notes);
    key('b', notes);
    expect(progress()).toBe('Parada 1 de 6');
  });

  it('o E e o clique entram no prédio com sala; no prédio sem sala, nada', async () => {
    await renderApp();
    skipWelcome();
    act(() => scene.props?.onNearbyChange('portal'));
    expect(screen.getByTestId('prompt')).toHaveTextContent('Portal dos cursos');
    expect(within(screen.getByTestId('prompt')).queryByRole('button', { name: /Entrar/ })).not.toBeInTheDocument();
    key('e');
    expect(scene.props?.place.room).toBeNull();
    act(() => scene.props?.onNearbyChange('auditorio'));
    key('e');
    expect(scene.props?.place).toEqual({ city: 'sede', room: 'auditorio' });
    fireEvent.click(within(screen.getByTestId('prompt')).getByRole('button', { name: /Sair da sala/ }));
    expect(scene.props?.place.room).toBeNull();
    act(() => scene.props?.onPick('auditorio'));
    expect(scene.props?.place.room).toBe('auditorio');
  });

  it('no toque, os botões do painel não mostram as teclas; em inglês, o painel muda junto', async () => {
    touchScreen(true);
    window.history.replaceState(null, '', '/?tour=1');
    await renderApp();
    await arrivedAt(1);
    expect(panel().querySelector('kbd')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    expect(progress()).toBe('Stop 1 of 6');
    expect(within(live()).getByRole('heading', { name: 'Welcome to the headquarters' })).toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Leave' }));
    expect(screen.queryByTestId('guide-panel')).not.toBeInTheDocument();
  });
});

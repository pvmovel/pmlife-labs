// Os cenários do Gherkin da US120 na tela: o totem de um vídeo abre o player direto; o de três abre o menu numerado,
// com o título e o endereço de cada vídeo; o número escolhe, e as setas com o Enter também; do player, o Esc volta ao
// menu; o autor monta a lista no editor, e o link de uma plataforma não reconhecida não é gravado. A cena 3D é trocada
// por uma falsa que guarda as props.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Room } from '../Domain/Room';
import { App } from '../Presentation/App';
import { I18nProvider } from '../Presentation/i18n/I18n';

type SceneProps = { room: Room; paused: boolean; nearbyId: string | null; onNearbyChange: (id: string | null) => void; onPick: (id: string) => void; ariaLabel: string; countOf: (id: string) => string | undefined };
const scene = vi.hoisted(() => ({ props: null as SceneProps | null }));
vi.mock('../Presentation/Engine3D/RoomCanvas', () => ({
  default: (props: SceneProps) => {
    useEffect(() => {
      scene.props = props;
    });
    return <div role="img" aria-label={props.ariaLabel} data-paused={String(props.paused)} />;
  },
}));

const YOUTUBE = 'https://www.youtube-nocookie.com';
const VIMEO = 'https://player.vimeo.com';
const touchScreen = (coarse: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: coarse && q === '(pointer: coarse)' }));
const renderApp = async (timeoutMs = 10_000) => {
  render(
    <I18nProvider>
      <App timeoutMs={timeoutMs} />
    </I18nProvider>,
  );
  await waitFor(() => expect(scene.props).not.toBeNull());
};
const near = (id: string | null) => act(() => scene.props?.onNearbyChange(id));
const overlay = () => screen.getByTestId('video-overlay');
const menu = () => screen.getByTestId('video-menu');
const iframe = () => overlay().querySelector('iframe') as HTMLIFrameElement;
const press = (code: string, key: string) => fireEvent.keyDown(document, { code, key });
const fromPlayer = (data: unknown, origin: string) =>
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data), origin, source: iframe().contentWindow }));
  });

beforeEach(() => {
  scene.props = null;
  touchScreen(false);
});
afterEach(() => vi.unstubAllGlobals());

describe('US120: o totem com vários vídeos', () => {
  it('Gherkin: o totem com um vídeo abre o player direto, como hoje', async () => {
    await renderApp();
    near('totem-unico');
    expect(within(screen.getByTestId('totem-prompt')).getByRole('button', { name: /Assistir/ })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'e' });
    expect(screen.queryByTestId('video-menu')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Vídeo: Boas-vindas' })).toBeInTheDocument();
    expect(new URL(iframe().src).origin).toBe(YOUTUBE);
    expect(within(overlay()).getByRole('button', { name: /Fechar/ })).toHaveFocus();
    press('Escape', 'Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(scene.props?.paused).toBe(false);
  });

  it('Gherkin: o totem com três vídeos abre o menu com os três títulos e endereços, de 1 a 3', async () => {
    await renderApp();
    expect(scene.props?.countOf('totem-aulas')).toBe('3 vídeos');
    expect(scene.props?.countOf('totem-unico')).toBeUndefined();
    near('totem-aulas');
    const prompt = screen.getByTestId('totem-prompt');
    expect(prompt).toHaveTextContent('3 vídeos');
    fireEvent.keyDown(window, { key: 'e' });
    expect(within(menu()).getByRole('heading', { name: 'Vídeos: Aulas da semana' })).toBeInTheDocument();
    const choices = within(menu()).getAllByTestId('video-choice');
    expect(choices.map((c) => c.dataset.digit)).toEqual(['1', '2', '3']);
    expect(choices[0]).toHaveTextContent('Listening: um vídeo da aula');
    expect(choices[0]).toHaveTextContent('YouTube · https://youtu.be/aziM2ePu1O8');
    expect(choices[1]).toHaveTextContent('Vimeo · https://vimeo.com/76979871');
    expect(choices[0]).toHaveFocus();
    expect(scene.props?.paused).toBe(true);
  });

  it('Gherkin: com o menu aberto, o 2 abre o segundo vídeo; o Esc volta ao menu, com o foco nele, e outro Esc fecha', async () => {
    await renderApp();
    near('totem-aulas');
    fireEvent.keyDown(window, { key: 'e' });
    press('Digit2', '2');
    expect(screen.queryByTestId('video-menu')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Vídeo: O player do Vimeo' })).toBeInTheDocument();
    expect(new URL(iframe().src).origin).toBe(VIMEO);
    expect(new URL(iframe().src).searchParams.get('dnt')).toBe('1');
    fromPlayer({ event: 'ready' }, VIMEO);
    expect(overlay()).toHaveAttribute('data-status', 'ready');
    const back = within(overlay()).getByRole('button', { name: /Voltar aos vídeos/ });
    expect(back).toHaveFocus();
    press('Escape', 'Escape');
    expect(screen.queryByTestId('video-overlay')).not.toBeInTheDocument();
    expect(within(menu()).getAllByTestId('video-choice')[1]).toHaveFocus();
    press('Escape', 'Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(scene.props?.paused).toBe(false);
  });

  it('as setas e o Enter também escolhem; o número sem vídeo não faz nada; o clique escolhe', async () => {
    await renderApp();
    near('totem-aulas');
    fireEvent.keyDown(window, { key: 'e' });
    press('Digit7', '7');
    expect(menu()).toBeInTheDocument();
    press('ArrowDown', 'ArrowDown');
    press('ArrowDown', 'ArrowDown');
    const third = within(menu()).getAllByTestId('video-choice')[2];
    expect(third).toHaveFocus();
    press('ArrowDown', 'ArrowDown');
    expect(within(menu()).getAllByTestId('video-choice')[0]).toHaveFocus();
    fireEvent.click(third);
    expect(screen.getByRole('dialog', { name: 'Vídeo: Vídeo removido (demonstra o aviso)' })).toBeInTheDocument();
  });

  it('o vídeo removido mostra o aviso com o link da plataforma; o aviso de outra origem é ignorado', async () => {
    await renderApp();
    act(() => scene.props?.onPick('totem-aulas'));
    press('Digit3', '3');
    fromPlayer({ event: 'onError', info: 100 }, 'https://evil.example');
    expect(overlay()).toHaveAttribute('data-status', 'loading');
    fromPlayer({ event: 'onError', info: 100 }, YOUTUBE);
    expect(within(overlay()).getByRole('alert')).toHaveTextContent('Este vídeo não está disponível');
    expect(within(overlay()).getByRole('link', { name: 'Abrir no YouTube' })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=zzzzzzzzzz0');
  });

  it('sem resposta do player, o aviso aparece depois do prazo, com o nome da plataforma', async () => {
    await renderApp(30);
    act(() => scene.props?.onPick('totem-aulas'));
    press('Digit2', '2');
    expect(await within(overlay()).findByRole('alert')).toHaveTextContent('A rede pode estar bloqueando o Vimeo');
  });

  it('a descrição da sala para o leitor de tela lista os títulos dos vídeos do totem', async () => {
    await renderApp();
    expect(
      screen.getByRole('img', { name: /2 totens de vídeo: Aulas da semana, com 3 vídeos \(Listening: um vídeo da aula, O player do Vimeo, Vídeo removido \(demonstra o aviso\)\); Boas-vindas/ }),
    ).toBeInTheDocument();
  });

  it('no toque: o botão "Escolher o vídeo" sem a tecla E', async () => {
    touchScreen(true);
    await renderApp();
    near('totem-aulas');
    fireEvent.click(within(screen.getByTestId('totem-prompt')).getByRole('button', { name: 'Escolher o vídeo' }));
    expect(menu()).toBeInTheDocument();
  });

  it('em inglês', async () => {
    await renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    near('totem-aulas');
    fireEvent.keyDown(window, { key: 'e' });
    expect(within(menu()).getByRole('heading', { name: "Videos: This week's lessons" })).toBeInTheDocument();
    press('Digit1', '1');
    expect(within(overlay()).getByRole('button', { name: /Back to the videos/ })).toBeInTheDocument();
  });
});

describe('US120: o editor da lista', () => {
  const links = () => screen.getAllByTestId('video-link') as HTMLInputElement[];

  it('mostra a lista do totem, com a plataforma reconhecida de cada link', async () => {
    await renderApp();
    expect(screen.getAllByTestId('video-draft')).toHaveLength(3);
    expect(links().map((l) => l.value)).toEqual(['https://youtu.be/aziM2ePu1O8', 'https://vimeo.com/76979871', 'https://youtu.be/zzzzzzzzzz0']);
    expect(screen.getAllByText('Reconhecido: YouTube.')).toHaveLength(2);
  });

  it('Gherkin: o link de uma plataforma não reconhecida marca o item, e a publicação não grava nada', async () => {
    await renderApp();
    fireEvent.change(links()[1], { target: { value: 'https://www.dailymotion.com/video/x8abc' } });
    expect(links()[1]).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Publicar o totem' }));
    expect(screen.getByTestId('config-result')).toHaveTextContent('Não publicado: o link não é de uma plataforma aceita (nada foi gravado) (/totems/0/videos/1/video)');
    expect(scene.props?.room.totems[0].videos?.[1].video).toEqual({ provider: 'vimeo', id: '76979871' });
  });

  it('acrescentar, descer e tirar: a sala publicada segue a ordem nova', async () => {
    await renderApp();
    fireEvent.click(screen.getByTestId('add-video'));
    const drafts = screen.getAllByTestId('video-draft');
    expect(drafts).toHaveLength(4);
    fireEvent.change(within(drafts[3]).getByTestId('video-title-pt-BR'), { target: { value: 'Panda' } });
    fireEvent.change(within(drafts[3]).getByTestId('video-title-en-US'), { target: { value: 'Panda' } });
    fireEvent.change(links()[3], { target: { value: 'https://player-vz-abcd1234-ef5.tv.pandavideo.com.br/embed/?v=0f8c2f43-4b6a-4c8e-9a51-2a7b3c4d5e6f' } });
    expect(screen.getByText('Reconhecido: Panda Video.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar o vídeo 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descer o vídeo 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publicar o totem' }));
    expect(screen.getByTestId('config-result')).toHaveTextContent('Publicado: o totem tem 3 vídeo(s).');
    expect(scene.props?.room.totems[0].videos?.map((v) => v.video.provider)).toEqual(['vimeo', 'youtube', 'panda']);
    expect(scene.props?.room.texts['pt-BR']['totem-aulas.v3']).toBe('Panda');
  });

  it('o título em branco num idioma é recusado; com um vídeo só, o totem volta a abrir o player direto', async () => {
    await renderApp();
    fireEvent.change(within(screen.getAllByTestId('video-draft')[0]).getByTestId('video-title-en-US'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publicar o totem' }));
    expect(screen.getByTestId('config-result')).toHaveTextContent('falta o título em um dos idiomas (/totems/0/videos/0/titleKey)');
    fireEvent.click(screen.getByRole('button', { name: 'Tirar o vídeo 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tirar o vídeo 2' }));
    expect(screen.queryByTestId('video-title-pt-BR')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tirar o vídeo 1' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Publicar o totem' }));
    expect(screen.getByTestId('config-result')).toHaveTextContent('Publicado: o totem tem 1 vídeo(s).');
    near('totem-aulas');
    fireEvent.keyDown(window, { key: 'e' });
    expect(screen.getByRole('dialog', { name: 'Vídeo: Aulas da semana' })).toBeInTheDocument();
  });

  it('até 10 vídeos: com 10, o botão de acrescentar desliga', async () => {
    await renderApp();
    for (let i = 0; i < 7; i++) fireEvent.click(screen.getByTestId('add-video'));
    expect(screen.getAllByTestId('video-draft')).toHaveLength(10);
    expect(screen.getByTestId('add-video')).toBeDisabled();
  });
});

// Os cenários do Gherkin da US81 na tela. A cena 3D é trocada por uma falsa que guarda as props (o 3D de verdade está no
// e2e), e a aba nova é um falso que registra o endereço (nada sai do teste).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Room } from '../Domain/Room';
import { App } from '../Presentation/App';
import { I18nProvider } from '../Presentation/i18n/I18n';

type SceneProps = { room: Room; onNearbyChange: (id: string | null) => void; onPick: (id: string) => void; paused: boolean; ariaLabel: string };
const scene: { props: SceneProps | null } = { props: null };
vi.mock('../Presentation/Engine3D/RoomCanvas', () => ({
  default: (props: SceneProps) => {
    useEffect(() => {
      scene.props = props;
    });
    return <div role="img" aria-label={props.ariaLabel} />;
  },
}));

/** A imagem do navegador: no jsdom ela nunca carrega; este falso responde 800 × 400 na hora. */
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 800;
  naturalHeight = 400;
  set src(_: string) {
    queueMicrotask(() => this.onload?.());
  }
}

let opened: string[] = [];
const renderApp = async (initial: 'pt-BR' | 'en-US' = 'pt-BR') => {
  render(
    <I18nProvider initial={initial}>
      <App openTab={(href) => opened.push(href)} />
    </I18nProvider>,
  );
  await waitFor(() => expect(scene.props).not.toBeNull());
};
const near = (id: string | null) => act(() => scene.props?.onNearbyChange(id));
const press = (key: string) => fireEvent.keyDown(window, { key });
const room = () => scene.props?.room as Room;
const set = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const problems = () => within(screen.getByTestId('editor-problems')).getAllByRole('listitem').map((li) => `${li.dataset.code}@${li.dataset.item}`);
const fileOf = (name: string, hex: string, size = 2000) => {
  const head = new Uint8Array((hex.match(/../g) ?? []).map((h) => parseInt(h, 16)));
  const body = new Uint8Array(Math.max(size, head.length));
  body.set(head);
  return new File([body], name);
};

beforeEach(() => {
  scene.props = null;
  opened = [];
  vi.stubGlobal('Image', FakeImage);
  URL.createObjectURL = vi.fn(() => 'blob:http://localhost/imagem-enviada');
});
afterEach(() => vi.unstubAllGlobals());

describe('US81 na tela: a placa de imagem com ação', () => {
  it('Gherkin "Placa com a marca e o site": E perto da marca mostra o aviso com o domínio; Esc cancela; "Abrir" abre em outra aba', async () => {
    await renderApp();
    near('placa-marca');
    expect(screen.getByTestId('sign-prompt')).toHaveTextContent('Marca do Instituto Aurora');
    expect(screen.getByTestId('sign-prompt')).toHaveTextContent('Abrir o site');
    press('e');
    const dialog = screen.getByRole('alertdialog', { name: 'Você vai sair do campus' });
    expect(within(dialog).getByTestId('site-domain')).toHaveTextContent('www.aurora.example.org');
    expect(within(dialog).getByRole('button', { name: /Cancelar/ })).toHaveFocus();
    expect(scene.props?.paused).toBe(true);
    expect(opened).toEqual([]);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(opened).toEqual([]);

    press('e');
    const again = screen.getByRole('alertdialog');
    fireEvent.keyDown(again, { key: 'Tab' });
    expect(within(again).getByRole('button', { name: 'Abrir www.aurora.example.org' })).toHaveFocus();
    fireEvent.click(within(again).getByRole('button', { name: 'Abrir www.aurora.example.org' }));
    expect(opened).toEqual(['https://www.aurora.example.org/']);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('o aviso padrão abre a aba com noopener e noreferrer', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    );
    await waitFor(() => expect(scene.props).not.toBeNull());
    near('placa-marca');
    press('e');
    fireEvent.click(screen.getByRole('button', { name: 'Abrir www.aurora.example.org' }));
    expect(open).toHaveBeenCalledWith('https://www.aurora.example.org/', '_blank', 'noopener,noreferrer');
  });

  it('Gherkin "Placa que entrega um PDF": o E (ou o clique) perto da placa da biblioteca abre o guia em outra aba', async () => {
    await renderApp();
    near('placa-guia');
    expect(screen.getByTestId('sign-prompt')).toHaveTextContent('Abrir o arquivo');
    press('e');
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/guia-aurora.*\.pdf$/);
    expect(screen.getByTestId('said')).toHaveTextContent('Guia do Instituto Aurora.pdf abriu em outra aba.');
    act(() => scene.props?.onPick('placa-guia'));
    expect(opened).toHaveLength(2);
  });

  it('Gherkin "Placa sem ação": perto das boas-vindas, nada é oferecido, e o E não faz nada', async () => {
    await renderApp();
    near('placa-boas-vindas');
    expect(screen.queryByTestId('sign-prompt')).toBeNull();
    expect(screen.getByTestId('nearby')).toHaveTextContent('nenhuma placa com ação');
    press('e');
    act(() => scene.props?.onPick('placa-boas-vindas'));
    expect(opened).toEqual([]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('H abre a ajuda com as teclas, e a cena para; Esc fecha', async () => {
    await renderApp();
    press('h');
    const help = screen.getByRole('dialog', { name: 'Teclas da sala' });
    expect(within(help).getByTestId('help-keys')).toHaveTextContent('E abre o arquivo ou o site');
    expect(scene.props?.paused).toBe(true);
    fireEvent.keyDown(help, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('o editor: a ação de site só com https e sem IP; publicada, a placa de boas-vindas passa a oferecer o site', async () => {
    await renderApp();
    set('action-placa-boas-vindas', 'site');
    set('url-placa-boas-vindas', 'http://aurora.example.org/');
    expect(screen.getByTestId('url-placa-boas-vindas-check')).toHaveTextContent('precisa começar com https://');
    fireEvent.click(screen.getByTestId('publish'));
    expect(problems()).toEqual(['ACTION_LINK_INVALID@placa-boas-vindas']);
    set('url-placa-boas-vindas', 'https://10.0.0.5/');
    fireEvent.click(screen.getByTestId('publish'));
    expect(screen.getByTestId('editor-problems')).toHaveTextContent('não um número de IP');
    set('url-placa-boas-vindas', 'https://matriculas.aurora.example.org/inscricao');
    expect(screen.getByTestId('url-placa-boas-vindas-check')).toHaveTextContent('Abre matriculas.aurora.example.org');
    fireEvent.click(screen.getByTestId('publish'));
    expect(screen.getByTestId('editor-status')).toHaveTextContent('Publicado.');
    near('placa-boas-vindas');
    expect(screen.getByTestId('sign-prompt')).toHaveTextContent('Abrir o site');
  });

  it('Gherkin "Arquivo de tipo falso": o SVG e o script com nome de .jpg param no navegador; o PNG de verdade vira placa (com o texto alternativo)', async () => {
    await renderApp();
    fireEvent.change(screen.getByTestId('pick-image'), { target: { files: [fileOf('logo.svg', '3c73766720786d6c6e733d22')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('logo.svg não é uma imagem JPG, PNG, WebP ou GIF');
    fireEvent.change(screen.getByTestId('pick-image'), { target: { files: [fileOf('foto.jpg', '3c3f7068702073797374656d28')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('foto.jpg não é uma imagem');
    expect(screen.queryByTestId('preview')).toBeNull();

    fireEvent.change(screen.getByTestId('pick-image'), { target: { files: [fileOf('parceiro.png', '89504e470d0a1a0a0000000d49484452', 40 * 1024)] } });
    expect(await screen.findByTestId('preview')).toHaveTextContent('parceiro.png (40 KB)');
    fireEvent.click(screen.getByTestId('add-sign'));
    expect(problems()).toEqual(['ALT_MISSING@placa-nova-1']);
    expect(room().items.some((i) => i.id === 'placa-nova-1')).toBe(false);
    set('new-alt-pt-BR', 'Parceiro do Instituto Aurora');
    set('new-alt-en-US', 'Instituto Aurora partner');
    fireEvent.click(screen.getByTestId('add-sign'));
    expect(screen.getByTestId('editor-status')).toHaveTextContent('Placa acrescentada na parede leste.');
    expect(room().items.find((i) => i.id === 'placa-nova-1')).toMatchObject({ kind: 'sign', image: 'img-enviada-5', wall: 'east' });
    expect(screen.getByTestId('uploaded')).toHaveTextContent('Enviado nesta visita: 40 KB');
  });

  it('a imagem por link: http, IP e nome sem domínio são recusados; o https aceito explica o que o servidor faria (a demo não baixa nada)', async () => {
    await renderApp();
    fireEvent.click(screen.getByTestId('source-link'));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    for (const [url, text] of [
      ['http://aurora.example.org/logo.png', 'precisa começar com https://'],
      ['https://127.0.0.1/logo.png', 'não um número de IP'],
      ['https://intranet/logo.png', 'precisa de um domínio'],
    ]) {
      set('image-link', url);
      fireEvent.click(screen.getByTestId('add-sign'));
      expect(screen.getByRole('alert')).toHaveTextContent(text);
    }
    set('image-link', 'https://cdn.aurora.example.org/logo.png');
    fireEvent.click(screen.getByTestId('add-sign'));
    expect(screen.getByTestId('editor-status')).toHaveTextContent('Link aceito (cdn.aurora.example.org)');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('em inglês, o aviso e o texto alternativo trocam de idioma', async () => {
    await renderApp('en-US');
    near('placa-marca');
    expect(screen.getByTestId('sign-prompt')).toHaveTextContent('Instituto Aurora logo');
    press('e');
    expect(screen.getByRole('alertdialog', { name: 'You are leaving the campus' })).toHaveTextContent('www.aurora.example.org');
  });
});

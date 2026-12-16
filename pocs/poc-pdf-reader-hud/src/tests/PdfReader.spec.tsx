// A tela do leitor com um PDF falso (sem pdf.js nem canvas): o teclado, os modos, o zoom, o índice, onde parou e o
// botão de baixar. O desenho de verdade e a camada de texto do pdf.js são provados no e2e, no Chrome.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../Presentation/App';
import PdfReader from '../Presentation/HUD/PdfReader';
import { I18nProvider } from '../Presentation/i18n/I18n';
import type { PdfDocument, PdfSource } from '../Presentation/pdf/PdfSource';
import { STORAGE_PREFIX, type KeyValue } from '../Presentation/storage';
import type { ReaderOptions } from '../Domain/ReaderOptions';

function memory(initial: Record<string, string> = {}): KeyValue & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v), removeItem: (k) => void delete data[k] };
}

function fakeSource(pageCount = 12): PdfSource & { destroyed: () => number } {
  let destroyed = 0;
  const doc: PdfDocument = {
    pageCount,
    outline: async () => [
      { title: '1. Introdução', page: 1, children: [] },
      { title: '2. O primeiro repositório', page: 4, children: [] },
      { title: '3. Commits', page: 7, children: [] },
    ],
    page: async () => ({ width: 595, height: 842, render: async () => undefined, renderText: async () => undefined, release: () => undefined }),
    destroy: () => void destroyed++,
  };
  return Object.assign((async () => doc) as PdfSource, { destroyed: () => destroyed });
}

const OPTIONS: ReaderOptions = { file: 'apostila', startMode: 'slide', allowDownload: false };

async function open(props: Partial<{ options: ReaderOptions; storage: KeyValue; source: PdfSource; onClose: () => void }> = {}) {
  const storage = props.storage ?? memory();
  const view = render(
    <I18nProvider>
      <PdfReader title="Apostila" url="/apostila.pdf" options={props.options ?? OPTIONS} storage={storage} source={props.source ?? fakeSource()} onClose={props.onClose ?? (() => undefined)} />
    </I18nProvider>,
  );
  await screen.findByTestId('page-status');
  return { ...view, storage };
}

const status = () => screen.getByTestId('page-status');
const press = (key: string) => act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key }));

describe('o leitor de PDF (a tela)', () => {
  it('abre no modo do autor, na página 1, com o foco na área da página', async () => {
    await open();
    expect(status()).toHaveTextContent('Página 1 de 12');
    expect(status().dataset.mode).toBe('slide');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('viewer')));
  });

  it('Gherkin: em modo slide, → três vezes leva à página 4; a página fica guardada no aparelho', async () => {
    const { storage } = await open();
    press('ArrowRight');
    press('ArrowRight');
    press('ArrowRight');
    expect(status()).toHaveTextContent('Página 4 de 12');
    expect(JSON.parse((storage as ReturnType<typeof memory>).data[STORAGE_PREFIX + 'apostila'])).toEqual({ page: 4, mode: 'slide' });
    press('End');
    expect(status()).toHaveTextContent('Página 12 de 12');
    expect(screen.getByTestId('next')).toBeDisabled();
  });

  it('reabre onde o aluno parou: a página e o modo', async () => {
    await open({ storage: memory({ [STORAGE_PREFIX + 'apostila']: JSON.stringify({ page: 9, mode: 'scroll' }) }) });
    expect(status()).toHaveTextContent('Página 9 de 12');
    expect(status().dataset.mode).toBe('scroll');
  });

  it('trocar para a rolagem mantém a página; lá, + e − mudam o zoom', async () => {
    await open();
    press('ArrowRight');
    fireEvent.click(screen.getByTestId('mode-scroll'));
    expect(status()).toHaveTextContent('Página 2 de 12');
    expect(screen.getByTestId('mode-scroll')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('zoom-value')).toHaveTextContent('100%');
    press('+');
    expect(screen.getByTestId('zoom-value')).toHaveTextContent('125%');
    press('-');
    press('-');
    expect(screen.getByTestId('zoom-value')).toHaveTextContent('75%');
  });

  it('o índice leva à página do capítulo e devolve o foco à página', async () => {
    await open({ options: { ...OPTIONS, startMode: 'scroll' } });
    fireEvent.click(screen.getByTestId('outline-toggle'));
    const items = screen.getAllByTestId('outline-item');
    expect(items.map((i) => i.textContent)).toEqual(['1. Introdução p. 1', '2. O primeiro repositório p. 4', '3. Commits p. 7']);
    fireEvent.click(items[2]);
    expect(status()).toHaveTextContent('Página 7 de 12');
    expect(screen.queryByTestId('outline-item')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('viewer')));
  });

  it('o botão de baixar só aparece quando o autor liga', async () => {
    const first = await open();
    expect(screen.queryByTestId('download')).toBeNull();
    first.unmount();
    await open({ options: { ...OPTIONS, allowDownload: true } });
    expect(screen.getByTestId('download')).toHaveAttribute('href', '/apostila.pdf');
    expect(screen.getByTestId('download')).toHaveAttribute('download');
  });

  it('Esc fecha; ao fechar, o documento é liberado', async () => {
    const onClose = vi.fn();
    const source = fakeSource();
    const view = await open({ onClose, source });
    press('Escape');
    expect(onClose).toHaveBeenCalled();
    view.unmount();
    expect(source.destroyed()).toBeGreaterThan(0);
  });

  it('o PDF que não abre mostra o aviso', async () => {
    render(
      <I18nProvider>
        <PdfReader title="X" url="/x.pdf" options={OPTIONS} storage={memory()} source={() => Promise.reject(new Error('quebrado'))} onClose={() => undefined} />
      </I18nProvider>,
    );
    expect(await screen.findByTestId('reader-error')).toHaveTextContent('Não foi possível abrir este PDF.');
  });
});

describe('a página da demo', () => {
  it('abre sem o pdf.js: ele só vem quando um PDF é aberto', () => {
    render(
      <I18nProvider>
        <App storage={memory()} />
      </I18nProvider>,
    );
    expect(screen.getByTestId('pdfjs-status').dataset.loaded).toBe('false');
    expect(screen.getByTestId('allow-download')).not.toBeChecked();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

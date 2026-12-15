import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../Presentation/App';
import { I18nProvider, type Language } from '../Presentation/i18n/I18n';
import { STORAGE_KEY, type KeyValue } from '../Presentation/storage';

const NOW = new Date(2026, 11, 15, 10, 0);

function memory(initial: Record<string, string> = {}): KeyValue & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v), removeItem: (k) => void delete data[k] };
}

function setup(storage = memory(), language: Language = 'pt-BR') {
  const utils = render(
    <I18nProvider initial={language}>
      <App now={() => NOW} storage={storage} />
    </I18nProvider>,
  );
  return { ...utils, storage };
}

const key = (k: string, target: Element | Document = document.activeElement ?? document.body) => act(() => void fireEvent.keyDown(target, { key: k }));
const count = (id: string) => Number(screen.getByTestId(id).dataset.count);
const session = () => screen.getByTestId('session').dataset;
const open = () => act(() => void fireEvent.click(screen.getByTestId('start')));

describe('a demo', () => {
  it('abre no dia de hoje com 10 novos para revisar e as caixas vazias', () => {
    setup();
    expect(screen.getByTestId('today').dataset.day).toBe('2026-12-15');
    expect(session()).toMatchObject({ due: '0', fresh: '10' });
    expect(count('box-fresh')).toBe(20);
    expect([1, 2, 3, 4, 5].map((b) => count(`box-${b}`))).toEqual([0, 0, 0, 0, 0]);
    expect(screen.getByText('Prática: a revisão não dá XP.', { exact: false })).toBeInTheDocument();
  });

  it('só pelo teclado: o foco no cartão, Espaço vira, → acerta, ← erra, até o fim da sessão', () => {
    setup();
    open();
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(screen.getByTestId('card'));
    expect(screen.getByTestId('review-progress')).toHaveTextContent('Cartão 1 de 10');
    expect(screen.getByTestId('review-box')).toHaveTextContent('Novo');
    expect(screen.getByTestId('card-back')).toBeEmptyDOMElement();

    // A seta antes de virar não conta.
    key('ArrowRight');
    expect(screen.getByTestId('review-progress')).toHaveTextContent('Cartão 1 de 10');

    key(' ');
    expect(screen.getByTestId('card-back')).toHaveTextContent('git init');
    key('ArrowRight');
    expect(screen.getByTestId('moved')).toHaveTextContent('Foi para a caixa 2, volta em 17/12/2026.');
    expect(screen.getByTestId('review-progress')).toHaveTextContent('Cartão 2 de 10');
    expect(document.activeElement).toBe(screen.getByTestId('card'));

    key(' ');
    key('ArrowLeft');
    expect(screen.getByTestId('moved')).toHaveTextContent('Foi para a caixa 1, volta em 16/12/2026.');

    for (let i = 0; i < 8; i++) {
      key(' ');
      key(i % 2 ? 'ArrowLeft' : 'ArrowRight');
    }
    expect(within(dialog).getByTestId('review-done')).toHaveTextContent('5 acertos e 5 erros');
    expect(document.activeElement).toHaveTextContent('Fechar');
    key('Escape');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Nada mais para hoje: o "Revisar agora" fica desabilitado, e o foco vai para "Avançar 1 dia".
    expect(document.activeElement).toBe(screen.getByTestId('next-day'));

    expect(count('box-1')).toBe(5);
    expect(count('box-2')).toBe(5);
    expect(count('box-fresh')).toBe(10);
    expect(session()).toMatchObject({ due: '0', fresh: '0' });
    expect(screen.getByTestId('start')).toBeDisabled();
    expect(screen.getByTestId('last')).toHaveTextContent('5 acertos e 5 erros em 15/12/2026.');
  });

  it('com o mouse: Virar, Acertei e Errei; o Espaço no botão Fechar não vira o cartão', () => {
    setup();
    open();
    const closeButton = screen.getAllByRole('button', { name: /Fechar/ })[0];
    closeButton.focus();
    key(' ', closeButton);
    expect(screen.getByTestId('card-back')).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: /Virar/ }));
    fireEvent.click(screen.getByRole('button', { name: /Acertei/ }));
    fireEvent.click(screen.getByRole('button', { name: /Virar/ }));
    fireEvent.click(screen.getByRole('button', { name: /Errei/ }));
    expect(screen.getByTestId('review-progress')).toHaveTextContent('Cartão 3 de 10');
    fireEvent.click(closeButton);
    expect(document.activeElement).toBe(screen.getByTestId('start'));
    expect(count('box-2')).toBe(1);
    expect(count('box-1')).toBe(1);
    // Fechar no meio guarda o que foi respondido; os 8 que faltam continuam para hoje.
    expect(session()).toMatchObject({ due: '0', fresh: '8' });
  });

  it('o calendário: os cartões voltam nas datas das caixas', () => {
    setup();
    open();
    for (let i = 0; i < 10; i++) {
      key(' ');
      key(i < 5 ? 'ArrowRight' : 'ArrowLeft');
    }
    key('Escape');
    const forecast = screen.getByTestId('forecast').querySelectorAll('li');
    expect(forecast[1].dataset).toMatchObject({ day: '2026-12-16', count: '5' });
    expect(forecast[2].dataset).toMatchObject({ day: '2026-12-17', count: '5' });

    fireEvent.click(screen.getByTestId('next-day'));
    expect(screen.getByTestId('today').dataset.day).toBe('2026-12-16');
    expect(screen.getByTestId('today')).toHaveTextContent('(dia +1 da demo)');
    expect(session()).toMatchObject({ due: '5', fresh: '10' });

    open();
    expect(screen.getByTestId('review-box')).toHaveTextContent('Caixa 1');
    expect(screen.getByTestId('card')).toHaveAttribute('data-card', 'git-diff');
  });

  it('guarda o progresso e o dia no aparelho e lê de volta; o lixo guardado não derruba a demo', () => {
    const { storage, unmount } = setup();
    open();
    key(' ');
    key('ArrowRight');
    key('Escape');
    fireEvent.click(screen.getByTestId('next-day'));
    unmount();
    const saved = JSON.parse(storage.data[STORAGE_KEY]);
    expect(saved.offset).toBe(1);
    expect(saved.progress['git-init']).toMatchObject({ box: 2, due: '2026-12-17', introduced: '2026-12-15' });

    setup(storage);
    expect(screen.getByTestId('today').dataset.day).toBe('2026-12-16');
    expect(count('box-2')).toBe(1);
    fireEvent.click(screen.getByText('Recomeçar a demo'));
    expect(count('box-fresh')).toBe(20);
    expect(screen.getByRole('status')).toHaveTextContent('todos os cartões voltaram a ser novos');
  });

  it('o armazenamento com lixo abre a demo limpa', () => {
    setup(memory({ [STORAGE_KEY]: '{"offset":-4,"progress":{"git-init":{"box":9}}' }));
    expect(screen.getByTestId('today').dataset.day).toBe('2026-12-15');
    expect(count('box-fresh')).toBe(20);
  });

  it('em inglês: os textos da tela e os do cartão', () => {
    setup(memory(), 'en-US');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Flashcards with the Leitner system');
    open();
    expect(screen.getByTestId('card')).toHaveTextContent('Which command creates a Git repository in the current folder?');
    key(' ');
    expect(screen.getByRole('button', { name: /Right/ })).toHaveAttribute('aria-keyshortcuts', 'ArrowRight');
  });

  it('troca o idioma pelo botão', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Mudar o idioma para o inglês' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Flashcards with the Leitner system');
    expect(document.documentElement.lang).toBe('en-US');
  });
});

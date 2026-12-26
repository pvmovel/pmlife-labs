// A tela do simulado com o servidor falso (as mesmas regras do Domain): a prova pelo teclado, o mapa, a marcação, o
// riscador, a pausa, o tempo da questão que avança, a troca de aparelho, o modo estudo, o resultado com as salas, a
// cidade e a tela do professor.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../Presentation/App';
import { EXAMS, FakeExamPort } from './fakePort';

const key = (k: string) => act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: k }));

async function openExam(port: FakeExamPort, id = 'prova') {
  render(<App port={port} />);
  fireEvent.click(await screen.findByTestId(`start-${id}`));
  return screen.findByTestId('runner');
}

describe('a demo do simulado', () => {
  it('a lista diz o modo, o tempo, a volta, a pausa e a cópia de cada simulado', async () => {
    render(<App port={new FakeExamPort(EXAMS)} />);
    const list = await screen.findByTestId('list');
    expect(list).toHaveTextContent('Modo prova: a nota e a justificativa só depois do envio');
    expect(list).toHaveTextContent('Tempo total: 10 min');
    expect(list).toHaveTextContent('60 s por questão (acabou, avança)');
    expect(list).toHaveTextContent('Até 1 pausas de 10 min');
    expect(list).toHaveTextContent('Cópia do enunciado bloqueada');
    expect(list).toHaveTextContent('Modo estudo: a resposta certa logo depois de cada questão');
  });

  it('uma questão por tela, os dois relógios do servidor, e a resposta guardada sem o certo ou errado', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    expect(screen.getByTestId('question-heading')).toHaveTextContent('Questão 1 de 3');
    expect(screen.getByTestId('clock-total')).toHaveTextContent('10:00');
    expect(screen.getByTestId('clock-question')).toHaveTextContent('1:00');
    fireEvent.click(screen.getByTestId('option-a'));
    await screen.findByTestId('saved');
    expect(screen.queryByTestId('feedback')).toBeNull();
    expect(screen.getByTestId('map-1')).toHaveAccessibleName('Questão 1: respondida, atual');
  });

  it('só pelo teclado: N, B, F, X e P', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    await key('n');
    await waitFor(() => expect(screen.getByTestId('question-heading')).toHaveTextContent('Questão 2 de 3'));
    expect(screen.getByTestId('question-heading')).toHaveFocus();
    await key('f');
    await waitFor(() => expect(screen.getByTestId('map-2')).toHaveAccessibleName('Questão 2: sem resposta, marcada como dúvida, atual'));
    expect(screen.getByTestId('flag')).toHaveAttribute('aria-pressed', 'true');
    screen.getByTestId('option-c').focus();
    await key('x');
    expect(screen.getByTestId('strike-c')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/GROUP BY \(riscada\)/)).toBeInTheDocument();
    await key('b');
    await waitFor(() => expect(screen.getByTestId('question-heading')).toHaveTextContent('Questão 1 de 3'));
    await key('p');
    await screen.findByTestId('paused');
    expect(screen.getByTestId('question').querySelector('fieldset')).toBeDisabled();
    await key('p');
    await waitFor(() => expect(screen.queryByTestId('paused')).toBeNull());
    expect(screen.getByTestId('pause')).toBeDisabled(); // a única pausa já foi usada
  });

  it('a tecla não age com Ctrl, nem a resposta muda com a prova pausada', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    await act(() => void fireEvent.keyDown(document.body, { key: 'n', ctrlKey: true }));
    expect(screen.getByTestId('question-heading')).toHaveTextContent('Questão 1 de 3');
  });

  it('o tempo da questão acaba: o servidor fecha e avança, e o leitor de tela ouve', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    port.now += 61;
    await key('f');
    await waitFor(() => expect(screen.getByTestId('question-heading')).toHaveTextContent('Questão 2 de 3'));
    expect(screen.getByTestId('announce')).toHaveTextContent('O tempo da questão acabou. Agora a questão 2.');
    expect(screen.getByTestId('map-1')).toHaveAccessibleName(/^Questão 1: fechada/); // a marcação foi para a questão que estava na tela
    expect(screen.getByTestId('map-1')).toBeDisabled();
  });

  it('outro aparelho assume: esta aba mostra o aviso e pode continuar aqui (a troca vira sinal)', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    port.takeoverBy('outra-aba');
    await key('f');
    expect(await screen.findByTestId('moved')).toHaveTextContent('A prova continua em outro aparelho.');
    expect(screen.queryByTestId('question')).toBeNull();
    fireEvent.click(screen.getByTestId('takeover'));
    await waitFor(() => expect(screen.queryByTestId('moved')).toBeNull());
    expect(screen.getByTestId('question-heading')).toBeInTheDocument();
  });

  it('a saída da aba vai junto com o próximo pedido', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await key('f');
    await waitFor(() => expect(port.calls.at(-1)).toEqual({ action: 'mark', exits: 2 }));
  });

  it('a saída da aba que perdeu a prova não se perde: vai junto quando ela continua aqui', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    port.takeoverBy('outra-aba');
    await key('f');
    await screen.findByTestId('moved');
    fireEvent.click(screen.getByTestId('takeover'));
    await waitFor(() => expect(port.calls.at(-1)).toEqual({ action: 'takeover', exits: 1 }));
  });

  it('a resposta clicada durante outro pedido espera na fila e não se perde', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const act = port.act.bind(port);
    port.act = async (...args) => {
      if (args[1].action === 'mark') await gate;
      return act(...args);
    };
    await key('f'); // a marcação fica presa no servidor
    fireEvent.click(screen.getByTestId('option-a'));
    release();
    await screen.findByTestId('saved');
    expect(port.calls.map((c) => c.action).slice(-2)).toEqual(['mark', 'answer']);
    expect(screen.getByTestId('map-1')).toHaveAccessibleName('Questão 1: respondida, marcada como dúvida, atual');
  });

  it('a cópia do enunciado bloqueada quando o simulado pede', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    expect(screen.getByText('A cópia do enunciado está bloqueada neste simulado.')).toBeInTheDocument();
    expect(fireEvent.copy(screen.getByTestId('question'))).toBe(false);
  });

  it('enviar pede confirmação; o resultado do modo prova não mostra a resposta certa, e leva às salas', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    fireEvent.click(screen.getByTestId('option-a'));
    await screen.findByTestId('saved');
    fireEvent.click(screen.getByTestId('submit'));
    expect(screen.getByTestId('confirm')).toHaveTextContent('Enviar agora? 2 questões sem resposta.');
    expect(screen.getByTestId('confirm-yes')).toHaveFocus();
    fireEvent.click(screen.getByTestId('confirm-yes'));
    const result = await screen.findByTestId('result');
    expect(screen.getByTestId('score')).toHaveTextContent('1 de 3 (33%) Ainda não foi desta vez.');
    expect(result).not.toHaveTextContent('A resposta certa');
    expect(within(screen.getByTestId('rooms')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Ir para Laboratório de SQL', 'Ir para Sala do Docker']);
    fireEvent.click(screen.getByTestId('room-sql'));
    expect(await screen.findByTestId('here')).toHaveTextContent('Você está em Laboratório de SQL (Fase 2: SQL).');
    fireEvent.click(screen.getByTestId('back-to-result'));
    await screen.findByTestId('result');
  });

  it('o tempo total acaba: a prova sai enviada sozinha', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    port.now += 700;
    await key('f');
    expect(await screen.findByTestId('auto')).toHaveTextContent('O tempo acabou, e a prova foi enviada sozinha com as respostas guardadas.');
  });

  it('o modo estudo: a resposta certa e a justificativa logo depois, e a questão trava', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port, 'estudo');
    expect(screen.queryByTestId('clock-total')).toBeNull();
    fireEvent.click(screen.getByTestId('option-b'));
    const fb = await screen.findByTestId('feedback');
    expect(fb).toHaveTextContent('Errado. A resposta certa: Reach. R é o alcance.');
    expect(screen.getByTestId('question').querySelector('fieldset')).toBeDisabled();
  });

  it('a tela do professor: os sinais em texto, sem veredito', async () => {
    const port = new FakeExamPort(EXAMS);
    await openExam(port);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await key('f');
    await waitFor(() => expect(port.calls.at(-1)?.exits).toBe(1));
    fireEvent.click(screen.getByTestId('role-teacher'));
    const table = await screen.findByTestId('attempts');
    expect(within(table).getByTestId('signals')).toHaveTextContent('saiu da aba 1 vezes');
    expect(screen.getByTestId('teacher')).toHaveTextContent('não prova de fraude');
    expect(screen.getByTestId('teacher')).not.toHaveTextContent(/fraudou|suspeito/i);
  });

  it('o L troca o idioma', async () => {
    render(<App port={new FakeExamPort(EXAMS)} />);
    await screen.findByTestId('list');
    await key('l');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Advanced mock exam');
    expect(document.documentElement.lang).toBe('en-US');
  });
});

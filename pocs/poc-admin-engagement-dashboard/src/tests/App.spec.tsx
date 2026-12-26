import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../Presentation/App';
import { FakePort } from './fixtures';

const open = async (port = new FakePort(), onDownload = vi.fn()) => {
  render(<App port={port} onDownload={onDownload} />);
  await screen.findByTestId('dashboard');
  return { port, onDownload };
};

describe('o painel de engajamento', () => {
  it('Gherkin "Master vê o engajamento": os ativos em 7 e 30 dias e a conclusão por fase e por turma', async () => {
    await open();
    expect(screen.getByTestId('card-enrolled')).toHaveTextContent('20');
    expect(screen.getByTestId('card-active7')).toHaveTextContent('Ativos em 7 dias');
    expect(screen.getByRole('table', { name: 'Conclusão por fase' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Por turma: quantos concluíram cada fase' })).toBeInTheDocument();
  });

  it('Gherkin "Onde os alunos param": a fase 2 destacada pelo texto (não só pela cor), com a missão', async () => {
    await open();
    const row = screen.getByTestId('stop-row');
    expect(within(row).getByRole('rowheader')).toHaveTextContent('Consultas SQL');
    expect(screen.getByTestId('stop')).toHaveTextContent('Maior queda: −73% (11 de 15 alunos param aqui)');
    expect(screen.getByTestId('stop-mission')).toHaveTextContent('Onde mais param: JOIN entre tabelas (6 alunos)');
  });

  it('o master vê a lista por aluno, do mais parado ao mais recente, e busca pelo nome', async () => {
    await open();
    const table = screen.getByRole('table', { name: 'Alunos, do mais parado ao mais recente' });
    expect(within(table).getAllByRole('row')).toHaveLength(21);
    fireEvent.change(screen.getByLabelText('Buscar pelo nome'), { target: { value: 'gil' } });
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(within(table).getAllByText('Concluiu o curso')).toHaveLength(4);
  });

  it('Gherkin "Autor vê só os cursos dele": a autora não recebe nem vê a lista por aluno', async () => {
    const { port } = await open();
    fireEvent.click(screen.getByTestId('role-author'));
    await screen.findByTestId('aggregate-note');
    expect(port.calls.at(-1)).toEqual({ role: 'author', course: null, cohort: null });
    expect(screen.queryByRole('table', { name: 'Alunos, do mais parado ao mais recente' })).toBeNull();
    expect(screen.getByTestId('funnel')).toBeInTheDocument();
  });

  it('o aluno: a recusa do servidor vira o aviso, sem painel', async () => {
    await open();
    fireEvent.click(screen.getByTestId('role-student'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Este papel não vê o painel de engajamento');
    expect(screen.queryByTestId('dashboard')).toBeNull();
  });

  it('o filtro por turma pede a turma ao servidor', async () => {
    const { port } = await open();
    fireEvent.change(screen.getByTestId('cohort'), { target: { value: '1' } });
    await vi.waitFor(() => expect(port.calls.at(-1)).toEqual({ role: 'master', course: 'dados', cohort: 1 }));
  });

  it('Gherkin "Exportar": o CSV só com os números agregados, sem nome de aluno nem e-mail', async () => {
    const { onDownload } = await open();
    fireEvent.click(screen.getByTestId('export'));
    const [name, text] = onDownload.mock.calls[0] as [string, string];
    expect(name).toBe('engajamento-dados-todas-2026-12-25.csv');
    expect(text).toContain('Matriculados;20\r\n');
    expect(text).toContain('Consultas SQL;4;20\r\n');
    expect(text).not.toMatch(/@|Bia|Caio|Gil/);
    expect(screen.getByTestId('status')).toHaveTextContent('CSV baixado: engajamento-dados-todas-2026-12-25.csv');
  });

  it('o L troca o idioma, mas não enquanto se digita na busca', async () => {
    await open();
    fireEvent.keyDown(screen.getByLabelText('Buscar pelo nome'), { key: 'l' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Painel de engajamento');
    fireEvent.keyDown(window, { key: 'l' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Engagement dashboard');
    expect(screen.getByTestId('stop')).toHaveTextContent('Biggest drop: −73% (11 of 15 students stop here)');
    expect(document.documentElement.lang).toBe('en-US');
  });

  it('as tabelas largas rolam de lado e recebem o foco do teclado', async () => {
    await open();
    const regions = screen.getAllByRole('region', { name: /role para o lado/ });
    expect(regions).toHaveLength(3);
    for (const region of regions) expect(region).toHaveAttribute('tabindex', '0');
  });
});

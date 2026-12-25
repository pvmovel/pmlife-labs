// A tela da PoC (US97): os números trocam o modelo e o L o idioma (nunca enquanto se digita); o editor muda os nomes
// ao vivo, aponta o problema no campo e com o caminho, e "Começar de um modelo" preenche os campos.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../Presentation/App';

const key = (k: string, target: Window | Element = window) => fireEvent.keyDown(target, { key: k });
const sample = (k: string) => screen.getByTestId(`sample.${k}`).textContent;
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

describe('a PoC dos nomes da instituição', () => {
  it('abre no padrão, com os textos de hoje', () => {
    render(<App />);
    expect(screen.getByTestId('app')).toHaveAttribute('data-model', 'default');
    expect(sample('portal.courses')).toBe('Portal dos cursos');
    expect(screen.getByTestId('status')).toHaveTextContent('Modelo: Padrão. Curso e fase.');
    expect(screen.getByTestId('model-university')).toHaveAttribute('aria-keyshortcuts', '2');
  });

  it('os números 1 a 4 começam de um modelo, e a amostra concorda', () => {
    render(<App />);
    key('2');
    expect(sample('portal.courses')).toBe('Portal das disciplinas');
    expect(screen.getByTestId('status')).toHaveTextContent('Modelo: Universidade. Disciplina e aula.');
    expect(screen.getByTestId('model-university')).toHaveAttribute('aria-pressed', 'true');
    key('3');
    expect(sample('portal.phases')).toBe('Portal dos blocos');
    key('4');
    expect(sample('goals.phaseDone')).toBe('Módulo concluído: todas as missões feitas.');
    expect(screen.getByTestId('course-ptOne')).toHaveValue('treinamento');
    key('1');
    expect(sample('portal.courses')).toBe('Portal dos cursos');
    expect(screen.getByTestId('course-ptOne')).toHaveValue('');
  });

  it('o L troca o idioma da página e da amostra', () => {
    render(<App />);
    key('2');
    key('l');
    expect(screen.getByTestId('app')).toHaveAttribute('data-locale', 'en-US');
    expect(sample('portal.courses')).toBe('Subjects portal');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent("The institution's names");
    fireEvent.click(screen.getByTestId('language'));
    expect(sample('portal.courses')).toBe('Portal das disciplinas');
  });

  it('o clique nos botões também troca o modelo', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('model-prep'));
    expect(sample('keys.back')).toBe('voltar uma cidade: do bloco para a cidade da matéria, e dela para a sede');
  });

  it('o editor muda os nomes ao vivo, com o gênero', () => {
    render(<App />);
    key('2');
    screen.getByTestId('course-ptOne').focus();
    type('course-ptOne', 'unidade curricular');
    // O editor não é recriado na primeira letra: o campo continua o mesmo, com o foco.
    expect(screen.getByTestId('course-ptOne')).toHaveFocus();
    type('course-ptOther', 'unidades curriculares');
    expect(sample('portal.courses')).toBe('Portal das unidades curriculares');
    fireEvent.click(screen.getByTestId('phase-gender-m'));
    type('phase-ptOne', 'encontro');
    type('phase-ptOther', 'encontros');
    expect(sample('goals.phaseDone')).toBe('Encontro concluído: todas as missões feitas.');
    expect(screen.getByTestId('status')).toHaveTextContent('Rascunho do editor: Unidade curricular e encontro.');
    expect(screen.getByTestId('model-university')).toHaveAttribute('aria-pressed', 'false');
  });

  it('o problema aparece no campo e na lista, com o caminho; a amostra fica com os últimos nomes válidos', () => {
    render(<App />);
    key('2');
    type('phase-enOther', '');
    const field = screen.getByTestId('phase-enOther');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('falta o nome neste idioma');
    const problems = screen.getByTestId('problems');
    expect(within(problems).getByText('/texts/en-US/labels.phase.other')).toBeInTheDocument();
    expect(within(problems).getByText('TEXT_KEY_MISSING')).toBeInTheDocument();
    expect(screen.getByTestId('preview-stale')).toBeInTheDocument();
    expect(sample('portal.phases')).toBe('Portal das aulas');
    type('course-ptOne', 'disciplina do núcleo comum obrigatório');
    expect(within(problems).getByText('LABEL_TOO_LONG')).toBeInTheDocument();
  });

  it('os quatro nomes em branco: o nível volta ao padrão, sem problema', () => {
    render(<App />);
    key('2');
    for (const f of ['ptOne', 'ptOther', 'enOne', 'enOther']) type(`course-${f}`, '');
    expect(screen.getByTestId('problems')).toHaveTextContent('Sem problemas');
    expect(sample('portal.courses')).toBe('Portal dos cursos');
    expect(sample('portal.phases')).toBe('Portal das aulas');
    expect(screen.getByTestId('labels-json').textContent).not.toContain('course');
  });

  it('"Começar de um modelo" preenche os campos', () => {
    render(<App />);
    fireEvent.change(screen.getByTestId('start-model'), { target: { value: 'corporate' } });
    fireEvent.click(screen.getByTestId('start-apply'));
    expect(screen.getByTestId('course-enOther')).toHaveValue('trainings');
    expect(screen.getByTestId('phase-gender-m')).toBeChecked();
    expect(screen.getByTestId('app')).toHaveAttribute('data-model', 'corporate');
  });

  it('as teclas não valem enquanto se digita, nem com Ctrl', () => {
    render(<App />);
    key('2', screen.getByTestId('course-ptOne'));
    key('l', screen.getByTestId('course-ptOne'));
    fireEvent.keyDown(window, { key: '3', ctrlKey: true });
    expect(screen.getByTestId('app')).toHaveAttribute('data-model', 'default');
    expect(screen.getByTestId('app')).toHaveAttribute('data-locale', 'pt-BR');
  });
});

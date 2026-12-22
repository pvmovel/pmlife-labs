import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../Presentation/App';
import { I18nProvider } from '../Presentation/i18n/I18n';

const renderApp = () =>
  render(
    <I18nProvider>
      <App />
    </I18nProvider>,
  );

describe('Portal: a página de entrada, os planos e o simulador', () => {
  it('Gherkin: abre com o link de pular, um h1 só e os títulos em ordem', () => {
    renderApp();
    expect(screen.getByTestId('skip')).toHaveAttribute('href', '#main');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const levels = [...document.querySelectorAll('h1, h2, h3')].map((h) => Number(h.tagName[1]));
    levels.forEach((level, i) => {
      if (i > 0) expect(level - levels[i - 1]).toBeLessThanOrEqual(1);
    });
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
  });

  it('Gherkin: os planos avisam que os valores são de referência e marcam o que é planejado', () => {
    renderApp();
    expect(screen.getByTestId('reference-notice')).toHaveTextContent('Valores de referência');
    expect(within(screen.getByTestId('feature-sales')).getByText('planejado')).toBeInTheDocument();
    expect(within(screen.getByTestId('feature-campus')).queryByText('planejado')).toBeNull();
    expect(screen.getByTestId('plan-free')).toHaveTextContent(/R\$\s?0\/mês/);
    expect(screen.getByTestId('plan-pro')).toHaveTextContent(/de R\$\s?899 a R\$\s?2\.499/);
    expect(screen.getByTestId('plan-corporate')).toHaveTextContent('Sob consulta');
  });

  it('Gherkin: com R$ 10 mil e 40 alunos, o simulador abre recomendando o Growth', () => {
    renderApp();
    expect(screen.getByTestId('verdict')).toHaveAttribute('data-recommended', 'growth');
    expect(screen.getByTestId('cost-free')).toHaveTextContent(/R\$\s?1\.200 a R\$\s?1\.500/);
    expect(screen.getByTestId('cost-growth')).toHaveClass('recommended');
  });

  it('Gherkin: Enter no formulário recalcula, e a seta para cima soma um passo', () => {
    renderApp();
    const sales = screen.getByTestId('input-sales');
    fireEvent.change(sales, { target: { value: '100000' } });
    fireEvent.change(screen.getByTestId('input-mau'), { target: { value: '400' } });
    fireEvent.submit(sales.closest('form') as HTMLFormElement);
    expect(screen.getByTestId('verdict')).toHaveAttribute('data-recommended', 'pro');
    expect(screen.getByTestId('cost-free')).toHaveAttribute('data-fits', 'false');

    fireEvent.keyDown(screen.getByTestId('input-mau'), { key: 'ArrowUp' });
    expect(screen.getByTestId('input-mau')).toHaveValue('410');
  });

  it('Gherkin: entrada inválida mostra o erro no campo, sem quebrar a página', () => {
    renderApp();
    const mau = screen.getByTestId('input-mau');
    fireEvent.change(mau, { target: { value: '4,5' } });
    fireEvent.submit(mau.closest('form') as HTMLFormElement);
    expect(screen.getByTestId('error-mau')).toHaveTextContent('números inteiros');
    expect(mau).toHaveAttribute('aria-invalid', 'true');
    expect(mau).toHaveAttribute('aria-describedby', screen.getByTestId('error-mau').id);
    expect(screen.queryByTestId('verdict')).toBeNull();
  });

  it('Gherkin: acima de todas as cotas, o caminho é o Corporativo', () => {
    renderApp();
    const mau = screen.getByTestId('input-mau');
    fireEvent.change(mau, { target: { value: '6000' } });
    fireEvent.submit(mau.closest('form') as HTMLFormElement);
    expect(screen.getByTestId('verdict')).toHaveAttribute('data-recommended', '');
    expect(screen.getByTestId('verdict')).toHaveTextContent('Corporativo');
  });

  it('Gherkin: o botão do idioma troca os textos, o lang e o título da aba', () => {
    renderApp();
    fireEvent.click(screen.getByTestId('language'));
    expect(document.documentElement.lang).toBe('en-US');
    expect(document.title).toBe('Project portal · PMLife Labs');
    expect(screen.getByTestId('reference-notice')).toHaveTextContent('Reference prices');
    expect(within(screen.getByTestId('feature-sales')).getByText('planned')).toBeInTheDocument();
    expect(screen.getByTestId('plan-pro')).toHaveTextContent(/R\$\s?899 to R\$\s?2,499/);
  });
});

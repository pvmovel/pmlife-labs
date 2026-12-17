// A tela do exercício com runners falsos (os de verdade, com workers e WASM, são provados no e2e, no Chrome).
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunResult } from '../Domain/RunResult';
import { EXERCISES } from '../Content/exercises';
import { I18nProvider } from '../Presentation/i18n/I18n';

const fake = vi.hoisted(() => ({ result: null as RunResult | null, state: 'ready' as 'idle' | 'ready', loads: 0, codes: [] as string[] }));

vi.mock('../Presentation/di/runners', async () => {
  const { RunExercise } = await import('../Application/UseCases/RunExercise');
  const runner = {
    language: 'javascript',
    state: () => fake.state,
    load: async () => {
      fake.loads++;
      fake.state = 'ready';
      return 10;
    },
    run: async (r: { code: string }) => {
      fake.codes.push(r.code);
      return fake.result as RunResult;
    },
    dispose: () => {},
  };
  return { runnerFor: () => runner, runExercise: new RunExercise(() => runner as never) };
});

const { default: CodeExercise } = await import('../Presentation/HUD/CodeExercise');
const [jsEx, , pyEx] = EXERCISES;

const renderExercise = (exercise = jsEx) =>
  render(
    <I18nProvider>
      <CodeExercise exercise={exercise} />
    </I18nProvider>,
  );

async function runOnce(result: RunResult) {
  fake.result = result;
  await act(async () => fireEvent.click(screen.getByTestId('run')));
}

describe('tela do exercício', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.assign(fake, { state: 'ready', loads: 0, codes: [] });
  });

  it('roda o código inicial, mostra a saída e o veredito', async () => {
    renderExercise();
    await runOnce({ stdout: '3730.75\n', timedOut: false, ms: 4 });
    expect(fake.codes[0]).toBe(jsEx.starterCode);
    expect(screen.getByTestId('verdict').dataset.verdict).toBe('pass');
    expect(screen.getByTestId('stdout').textContent).toBe('3730.75\n');
  });

  it('a solução só aparece depois de 3 execuções erradas', async () => {
    renderExercise();
    for (let i = 0; i < 2; i++) await runOnce({ stdout: '0\n', timedOut: false, ms: 1 });
    expect(screen.queryByTestId('toggle-solution')).toBeNull();
    expect(screen.getByTestId('solution-hint').textContent).toContain('1');
    await runOnce({ stdout: '', timedOut: true, ms: 3000 });
    expect(screen.getByTestId('verdict').dataset.verdict).toBe('timeout');
    fireEvent.click(screen.getByTestId('toggle-solution'));
    expect(screen.getByTestId('solution').textContent).toBe(jsEx.solution);
  });

  it('as tentativas ficam guardadas no aparelho', async () => {
    const { unmount } = renderExercise();
    for (let i = 0; i < 3; i++) await runOnce({ stdout: '', error: 'ReferenceError: x', timedOut: false, ms: 1 });
    await act(async () => new Promise((r) => setTimeout(r, 300)));
    unmount();
    renderExercise();
    expect(screen.getByTestId('toggle-solution')).toBeTruthy();
  });

  it('Python: na primeira vez pede a confirmação com o tamanho; "Agora não" não baixa nada', async () => {
    fake.state = 'idle';
    renderExercise(pyEx);
    await act(async () => fireEvent.click(screen.getByTestId('run')));
    expect(screen.getByTestId('python-confirm').textContent).toMatch(/\d+(,\d)? MB/);
    fireEvent.click(screen.getByTestId('python-decline'));
    expect(fake.loads).toBe(0);
    fake.result = { stdout: '7.75\n', timedOut: false, ms: 9 };
    await act(async () => fireEvent.click(screen.getByTestId('run')));
    await act(async () => fireEvent.click(screen.getByTestId('python-accept')));
    expect(fake.loads).toBe(1);
    expect(screen.getByTestId('verdict').dataset.verdict).toBe('pass');
  });
});

describe('rascunho ao fechar', () => {
  it('fechar logo depois de digitar grava a última versão (sem esperar a gravação atrasada)', async () => {
    localStorage.clear();
    const { unmount } = renderExercise();
    await runOnce({ stdout: '', error: 'x', timedOut: false, ms: 1 });
    unmount();
    const saved = JSON.parse(localStorage.getItem(`spike-in-browser-code-runners/v1/draft/${jsEx.id}`) ?? 'null');
    expect(saved.attempts.wrongRuns).toBe(1);
  });
});

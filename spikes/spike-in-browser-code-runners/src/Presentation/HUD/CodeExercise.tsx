// A tela do exercício (o chunk sob demanda: ela, o CodeMirror e os runners só vêm quando o aluno abre um exercício).
// Rodar (botão ou Ctrl+Enter) confere a saída no próprio aparelho: é treino, sem XP. O código do aluno fica guardado só
// no aparelho; "Recomeçar" volta ao código inicial; a solução do autor aparece depois de 3 execuções erradas.
import { useEffect, useRef, useState } from 'react';
import type { ExerciseRun } from '../../Application/UseCases/RunExercise';
import { canSeeSolution, runsUntilSolution } from '../../Domain/Attempts';
import { draftFrom, restart, type Draft } from '../../Domain/Draft';
import type { Exercise, ResultSet } from '../../Domain/Exercise';
import { runExercise, runnerFor } from '../di/runners';
import { CodeEditor } from '../editor/CodeEditor';
import { useI18n } from '../i18n/I18n';
import { metrics } from '../metrics';
import { acceptPython, loadDraft, pythonAccepted, saveDraft } from '../storage';

type Phase = 'idle' | 'loading' | 'running';

function ResultTable({ result, testid }: { result: ResultSet; testid: string }) {
  const { t } = useI18n();
  return (
    <div className="table-wrap">
      <table data-testid={testid}>
        <thead>
          <tr>
            {result.columns.map((c, i) => (
              <th key={i} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.length === 0 ? (
            <tr>
              <td colSpan={Math.max(1, result.columns.length)} className="muted">
                {t('output.noRows')}
              </td>
            </tr>
          ) : (
            result.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}>{cell === null ? 'NULL' : String(cell)}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function CodeExercise({ exercise }: { exercise: Exercise }) {
  const { t, language } = useI18n();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(loadDraft(localStorage, exercise.id), exercise));
  const [docVersion, setDocVersion] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [last, setLast] = useState<ExerciseRun | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmPython, setConfirmPython] = useState(false);
  const [solutionOpen, setSolutionOpen] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const confirmButton = useRef<HTMLButtonElement>(null);

  useEffect(() => metrics.editorLoaded(), []);
  // Fechar a janela grava na hora: com a espera de 250 ms, quem digita e fecha logo perderia a última versão (o e2e
  // achou o caso: a página seguinte abria com o código de antes).
  useEffect(() => () => saveDraft(localStorage, exercise.id, draftRef.current), [exercise.id]);
  useEffect(() => {
    const timer = setTimeout(() => saveDraft(localStorage, exercise.id, draft), 250);
    return () => clearTimeout(timer);
  }, [draft, exercise.id]);
  useEffect(() => {
    if (confirmPython) confirmButton.current?.focus();
  }, [confirmPython]);

  const run = async (accepted = false) => {
    if (phase !== 'idle') return;
    const runner = runnerFor(exercise.language);
    if (exercise.language === 'python' && runner.state() !== 'ready' && !accepted && !pythonAccepted(localStorage)) {
      setConfirmPython(true);
      return;
    }
    setConfirmPython(false);
    setLoadError(null);
    setPhase(runner.state() === 'ready' ? 'running' : 'loading');
    try {
      metrics.loaded(exercise.language, await runner.load());
      setPhase('running');
      const result = await runExercise.execute(exercise, draftRef.current.code, draftRef.current.attempts);
      metrics.ran(exercise.language, result.run.ms);
      setLast(result);
      setDraft((d) => ({ ...d, attempts: result.attempts }));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setPhase('idle');
    }
  };
  const runRef = useRef(run);
  runRef.current = run;

  const replaceCode = (code: string) => {
    setDraft((d) => ({ ...d, code }));
    setDocVersion((v) => v + 1);
  };

  const showSolution = canSeeSolution(draft.attempts, exercise.solution !== undefined);
  const missing = runsUntilSolution(draft.attempts);
  const size = new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(__PYODIDE_GZIP_BYTES__ / 1024 / 1024);
  const verdict = last?.verdict;

  return (
    <div className="exercise" data-testid="exercise" data-language={exercise.language}>
      <p className="prompt">{t(`exercises.${exercise.id}.prompt`)}</p>

      <div className="toolbar">
        <button type="button" className="primary" data-testid="run" disabled={phase !== 'idle'} onClick={() => void run()}>
          {t('toolbar.run')} <kbd>Ctrl</kbd>+<kbd>Enter</kbd>
        </button>
        <button type="button" data-testid="restart" disabled={phase !== 'idle'} onClick={() => replaceCode(restart(draft, exercise).code)}>
          {t('toolbar.restart')}
        </button>
        {showSolution && (
          <button type="button" data-testid="toggle-solution" aria-expanded={solutionOpen} onClick={() => setSolutionOpen((o) => !o)}>
            {t(solutionOpen ? 'toolbar.hideSolution' : 'toolbar.showSolution')}
          </button>
        )}
        <span className="runner-status" data-testid="runner-status" data-phase={phase} role="status">
          {phase === 'loading' ? t(`runner.loading.${exercise.language}`) : phase === 'running' ? t('runner.running') : ''}
        </span>
      </div>

      {confirmPython && (
        <div className="confirm" data-testid="python-confirm" role="group" aria-label={t('python.title')}>
          <p>{t('python.message', { size })}</p>
          <div className="toolbar">
            <button ref={confirmButton} type="button" className="primary" data-testid="python-accept" onClick={() => {
              acceptPython(localStorage);
              void run(true);
            }}>
              {t('python.accept')}
            </button>
            <button type="button" data-testid="python-decline" onClick={() => setConfirmPython(false)}>
              {t('python.decline')}
            </button>
          </div>
        </div>
      )}

      <CodeEditor
        language={exercise.language}
        doc={draft.code}
        docVersion={docVersion}
        label={t('editor.label', { language: t(`languages.${exercise.language}`) })}
        onChange={(code) => setDraft((d) => ({ ...d, code }))}
        onRun={() => void runRef.current()}
      />
      <p className="keys-hint">{t('editor.keys')}</p>

      {showSolution && solutionOpen && exercise.solution && (
        <section className="solution" aria-label={t('solution.title')}>
          <pre data-testid="solution">{exercise.solution}</pre>
          <button type="button" data-testid="use-solution" onClick={() => replaceCode(exercise.solution as string)}>
            {t('solution.use')}
          </button>
        </section>
      )}
      {!showSolution && exercise.solution && draft.attempts.wrongRuns > 0 && (
        <p className="muted small" data-testid="solution-hint">
          {t('solution.after', { count: missing })}
        </p>
      )}

      <section className="output" aria-live="polite" aria-label={t('output.title')}>
        {loadError && (
          <p className="verdict error" data-testid="load-error">
            {t('runner.loadError', { message: loadError })}
          </p>
        )}
        {last && (
          <>
            <p className={`verdict ${verdict}`} data-testid="verdict" data-verdict={verdict}>
              {t(`verdict.${verdict}`)} <span className="muted small">{verdict !== 'timeout' && t('output.took', { ms: Math.round(last.run.ms) })}</span>
            </p>
            {last.run.stdout !== '' && <pre data-testid="stdout">{last.run.stdout}</pre>}
            {last.run.result && <ResultTable result={last.run.result} testid="result-table" />}
            {last.run.error && <pre className="error-text" data-testid="error">{last.run.error}</pre>}
            {last.run.timedOut && <p className="muted small">{t('output.timeout', { seconds: (last.run.ms / 1000).toLocaleString(language) })}</p>}
            {last.run.truncated && <p className="muted small">{t('output.truncated')}</p>}
          </>
        )}
      </section>

      <details className="expected">
        <summary>{t('output.expected')}</summary>
        {exercise.expected.kind === 'stdout' ? <pre>{exercise.expected.text}</pre> : <ResultTable result={exercise.expected.result} testid="expected-table" />}
      </details>
    </div>
  );
}

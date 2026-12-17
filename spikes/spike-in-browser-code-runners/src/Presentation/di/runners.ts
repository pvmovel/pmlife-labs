// Composition root dos runners: o único lugar que instancia os adapters. Cada runner nasce na primeira vez que a
// linguagem é usada e continua vivo enquanto a página está aberta (o Python carregado não precisa vir de novo).
import type { CodeRunnerPort } from '../../Application/Ports/CodeRunnerPort';
import { RunExercise } from '../../Application/UseCases/RunExercise';
import type { Language } from '../../Domain/Exercise';
import { JsSandboxRunner } from '../../Infrastructure/js/JsSandboxRunner';
import { PyodideRunner } from '../../Infrastructure/python/PyodideRunner';
import { SqlWorkerRunner } from '../../Infrastructure/sql/SqlWorkerRunner';

const runners = new Map<Language, CodeRunnerPort>();

const FACTORIES: Record<Language, () => CodeRunnerPort> = {
  javascript: () => new JsSandboxRunner(),
  sql: () => new SqlWorkerRunner(),
  python: () => new PyodideRunner(new URL(`${__PYODIDE_ASSETS__}/`, document.baseURI).href),
};

export function runnerFor(language: Language): CodeRunnerPort {
  let runner = runners.get(language);
  if (!runner) {
    runner = FACTORIES[language]();
    runners.set(language, runner);
  }
  return runner;
}

export const runExercise = new RunExercise(runnerFor);

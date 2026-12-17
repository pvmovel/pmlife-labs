// Rodar um exercício: escolhe o runner da linguagem, aplica o limite de tempo do exercício, confere a saída e conta a
// tentativa. Nada disso sai do aparelho.
import { timeoutOf, type Exercise, type Language } from '../../Domain/Exercise';
import { recordRun, type Attempts } from '../../Domain/Attempts';
import { verdictOf, type Verdict } from '../../Domain/OutputCheck';
import type { RunResult } from '../../Domain/RunResult';
import type { CodeRunnerPort } from '../Ports/CodeRunnerPort';

export interface ExerciseRun {
  run: RunResult;
  verdict: Verdict;
  attempts: Attempts;
}

export type RunnerProvider = (language: Language) => CodeRunnerPort;

export class RunExercise {
  constructor(private readonly runners: RunnerProvider) {}

  async execute(exercise: Exercise, code: string, attempts: Attempts): Promise<ExerciseRun> {
    const runner = this.runners(exercise.language);
    const run = await runner.run({ code, setup: exercise.setup, timeoutMs: timeoutOf(exercise) });
    const verdict = verdictOf(exercise, run);
    return { run, verdict, attempts: recordRun(attempts, verdict) };
  }
}

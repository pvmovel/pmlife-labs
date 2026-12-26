// Os casos de cases/ (os mesmos do PHP, em scripts/verify.php), lidos e executados contra o Domain.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addSignals,
  apply,
  examConfig,
  progressView,
  startAttempt,
  takeover,
  type AnswerKey,
  type AnswerValue,
  type AttemptState,
  type ExamError,
  type ExamOp,
} from '../Domain/Exam';

export interface Step {
  readonly at: number;
  readonly op: 'start' | 'takeover' | ExamOp['op'];
  readonly device?: string;
  readonly ip?: string;
  readonly exits?: number;
  readonly index?: number;
  readonly value?: AnswerValue;
  readonly flagged?: boolean;
  readonly expect?: { readonly error?: ExamError; readonly view?: Record<string, unknown> };
}

export type Case =
  | { readonly kind: 'run'; readonly description: string; readonly config: Record<string, unknown>; readonly questions: number; readonly steps: readonly Step[]; readonly final: Record<string, unknown> }
  | { readonly kind: 'grade'; readonly description: string; readonly passPercent: number; readonly keys: readonly AnswerKey[]; readonly answers: readonly (AnswerValue | null)[]; readonly expect: Record<string, unknown> }
  | { readonly kind: 'signals'; readonly description: string; readonly state: Pick<AttemptState, 'tabExits' | 'takeovers' | 'lateAnswers' | 'ips'>; readonly expect: readonly unknown[] }
  | { readonly kind: 'config'; readonly description: string; readonly raw: Record<string, unknown>; readonly expect: Record<string, unknown> };

const DIR = join(__dirname, '..', '..', 'cases');

export const cases: readonly (readonly [string, Case])[] = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Case] as const);

/** Uma falha do cenário: o passo, o que veio e o que se esperava. */
export interface RunProblem {
  readonly step: number;
  readonly what: string;
  readonly got: unknown;
  readonly want: unknown;
}

/** O mapa como o caso o escreve: o estado e um * quando a questão está marcada. */
const slotText = (s: { status: string; flagged: boolean }): string => `${s.status}${s.flagged ? '*' : ''}`;

/** O estado final como o caso o escreve (só os campos que o caso pede são comparados). */
export function finalOf(s: AttemptState): Record<string, unknown> {
  return {
    submittedAt: s.submittedAt,
    autoSubmitted: s.autoSubmitted,
    current: s.current,
    pausedSeconds: s.pausedSeconds,
    pauses: s.pauses,
    takeovers: s.takeovers,
    tabExits: s.tabExits,
    lateAnswers: s.lateAnswers,
    device: s.device,
    ipCount: s.ips.length,
    answers: s.slots.map((x) => x.answer),
    closed: s.slots.map((x) => x.closedBy),
    spent: s.slots.map((x) => x.spent),
  };
}

/** Executa um cenário: cada passo na ordem, com o código de recusa e a vista conferidos. */
export function runCase(c: Extract<Case, { kind: 'run' }>): { readonly state: AttemptState; readonly problems: RunProblem[] } {
  const config = examConfig(c.config);
  const ids = Array.from({ length: c.questions }, (_, i) => `q${i + 1}`);
  let state: AttemptState | null = null;
  const problems: RunProblem[] = [];
  c.steps.forEach((step, i) => {
    const device = step.device ?? 'A';
    let error: ExamError | null = null;
    if (step.op === 'start') {
      state = startAttempt(ids, device, step.ip ?? null, step.at);
    } else if (state !== null) {
      let s: AttemptState = state;
      if (step.op === 'takeover') {
        const out = takeover(s, device);
        s = out.state;
        error = out.error;
        if (error === null) s = addSignals(s, step.exits ?? 0, step.ip ?? null);
      } else {
        if (device === s.device) s = addSignals(s, step.exits ?? 0, step.ip ?? null);
        const op = { op: step.op, index: step.index ?? 0, value: step.value ?? '', flagged: step.flagged ?? false } as ExamOp;
        const out = apply(s, config, op, device, step.at);
        s = out.state;
        error = out.error;
      }
      state = s;
    }
    const wantError = step.expect?.error ?? null;
    if (error !== wantError) problems.push({ step: i, what: 'error', got: error, want: wantError });
    if (step.expect?.view && state !== null) {
      const v = progressView(state, config, step.at);
      const got: Record<string, unknown> = { ...v, slots: v.slots.map(slotText) };
      for (const [k, want] of Object.entries(step.expect.view)) {
        if (JSON.stringify(got[k]) !== JSON.stringify(want)) problems.push({ step: i, what: `view.${k}`, got: got[k], want });
      }
    }
  });
  if (state === null) throw new Error('o caso não começa com start');
  const final = finalOf(state);
  for (const [k, want] of Object.entries(c.final)) {
    if (JSON.stringify(final[k]) !== JSON.stringify(want)) problems.push({ step: -1, what: `final.${k}`, got: final[k], want });
  }
  return { state, problems };
}

// Um servidor do simulado em memória para os testes da tela: as mesmas regras do Domain, com um relógio que o teste
// avança. Responde como o exam.php: a tentativa sem o gabarito no modo prova, a devolutiva no modo estudo, e só
// EXAM_MOVED para o aparelho que perdeu a prova.
import { addSignals, apply, examConfig, grade, progressView, signalsOf, startAttempt, takeover, type AnswerKey, type AttemptState, type ExamOp } from '../Domain/Exam';
import type { AttemptView, ExamAction, ExamPort, ExamSummary, Outcome, TeacherRow } from '../Domain/ExamPort';

export interface FakeQuestion extends AnswerKey {
  readonly prompt: string;
  readonly options: readonly { readonly id: string; readonly text: string }[];
  readonly rationale: string;
}

export interface FakeExam {
  readonly id: string;
  readonly title: string;
  readonly passPercent: number;
  readonly exam: Record<string, unknown>;
  readonly questions: readonly FakeQuestion[];
}

export class FakeExamPort implements ExamPort {
  now = 1_000;
  readonly calls: { action: string; exits: number }[] = [];
  private attempts: { id: number; examId: string; state: AttemptState }[] = [];

  constructor(
    private readonly exams_: readonly FakeExam[],
    private readonly device = 'esta-aba',
  ) {}

  private exam(id: string): FakeExam {
    const e = this.exams_.find((x) => x.id === id);
    if (!e) throw new Error(`sem o simulado ${id}`);
    return e;
  }

  async exams(): Promise<readonly ExamSummary[]> {
    return this.exams_.map((e) => ({ id: e.id, title: e.title, questions: e.questions.length, passPercent: e.passPercent, config: this.publicConfig(e) }));
  }

  private publicConfig(e: FakeExam) {
    const c = examConfig(e.exam);
    return { allowBack: c.allowBack, allowEdit: c.allowEdit, allowPause: c.allowPause, maxPauses: c.maxPauses, maxPauseSeconds: c.maxPauseSeconds, totalSeconds: c.totalSeconds, perQuestionSeconds: c.perQuestionSeconds, mode: c.mode, blockCopy: c.blockCopy };
  }

  /** Outro aparelho assume a prova (como a aba nova da demo). */
  takeoverBy(device: string): void {
    const a = this.attempts.at(-1);
    if (a) a.state = takeover(a.state, device).state;
  }

  async start(examId: string, _lang: string, exits: number): Promise<Outcome> {
    this.calls.push({ action: 'start', exits });
    const open = this.attempts.find((a) => a.examId === examId && a.state.submittedAt === null);
    if (open) return this.act(open.id, { action: 'takeover' }, '', exits);
    const e = this.exam(examId);
    const id = this.attempts.length + 1;
    this.attempts.push({ id, examId, state: startAttempt(e.questions.map((q) => q.id), this.device, null, this.now) });
    return { ok: true, attempt: this.view(id), resumed: false };
  }

  async act(attemptId: number, action: ExamAction, _lang: string, exits: number): Promise<Outcome> {
    this.calls.push({ action: action.action, exits });
    const a = this.attempts.find((x) => x.id === attemptId)!;
    const e = this.exam(a.examId);
    const c = examConfig(e.exam);
    let error: string | null;
    if (action.action === 'takeover') {
      const out = takeover(a.state, this.device);
      a.state = out.state;
      error = out.error;
    } else {
      if (a.state.device === this.device) a.state = addSignals(a.state, exits, null);
      const index = 'questionId' in action ? a.state.slots.findIndex((s) => s.id === action.questionId) : 'index' in action ? action.index : 0;
      const op = { op: action.action, index, value: 'value' in action ? action.value : '', flagged: 'flagged' in action ? action.flagged : false } as ExamOp;
      const out = apply(a.state, c, op, this.device, this.now);
      a.state = out.state;
      error = out.error;
    }
    if (error === 'EXAM_MOVED') return { ok: false, code: error, attempt: null };
    return error === null ? { ok: true, attempt: this.view(attemptId), resumed: false } : { ok: false, code: error, attempt: this.view(attemptId) };
  }

  private view(id: number): AttemptView {
    const a = this.attempts.find((x) => x.id === id)!;
    const e = this.exam(a.examId);
    const c = examConfig(e.exam);
    const s = a.state;
    const byId = new Map(e.questions.map((q) => [q.id, q]));
    const answers: Record<string, string | readonly string[]> = {};
    const feedback: Record<string, { correct: boolean; key: string | readonly string[]; rationale: string }> = {};
    for (const slot of s.slots) {
      if (slot.answer === null) continue;
      answers[slot.id] = slot.answer;
      const q = byId.get(slot.id)!;
      if (c.mode === 'study') feedback[slot.id] = { correct: grade([q], [slot], 0).correct === 1, key: q.key, rationale: q.rationale };
    }
    const g = s.submittedAt === null ? null : grade(e.questions, s.slots, e.passPercent);
    return {
      id,
      examId: e.id,
      title: e.title,
      config: this.publicConfig(e),
      questions: s.slots.map((slot) => {
        const q = byId.get(slot.id)!;
        return { id: q.id, kind: q.kind, prompt: q.prompt, options: q.options };
      }),
      answers,
      feedback,
      progress: progressView(s, c, this.now),
      result:
        g === null
          ? null
          : {
              correct: g.correct,
              total: g.total,
              score: g.score,
              passed: g.passed,
              autoSubmitted: s.autoSubmitted,
              results: g.results.map((r) => ({ id: r.id, correct: r.correct, rationale: byId.get(r.id)!.rationale, ...(c.mode === 'study' ? { key: byId.get(r.id)!.key } : {}) })),
              rooms: g.rooms,
            },
      serverNow: this.now,
    };
  }

  async teacher(examId: string): Promise<readonly TeacherRow[]> {
    return this.attempts
      .filter((a) => a.examId === examId)
      .map((a) => ({ student: 'Você', startedAt: a.state.startedAt, seconds: 60, status: a.state.submittedAt === null ? 'running' : 'submitted', autoSubmitted: a.state.autoSubmitted, score: null, passed: null, signals: signalsOf(a.state) }));
  }

  async reset(): Promise<void> {
    this.attempts = [];
  }
}

const opts = (texts: readonly string[]) => texts.map((text, i) => ({ id: String.fromCharCode(97 + i), text }));

/** Os dois simulados dos testes: a prova com os dois relógios e a pausa, e o estudo. */
export const EXAMS: readonly FakeExam[] = [
  {
    id: 'prova',
    title: 'Prova de Git',
    passPercent: 70,
    exam: { mode: 'exam', totalMinutes: 10, perQuestionSeconds: 60, allowPause: true, maxPauses: 1, blockCopy: true },
    questions: [
      { id: 'q1', kind: 'single', key: 'a', prompt: 'O que grava o stage?', options: opts(['git commit', 'git push']), rationale: 'O commit grava.', roomRef: { phaseId: 'fase-git', building: 'git' } },
      { id: 'q2', kind: 'multiple', key: ['a', 'b'], prompt: 'Quais juntam tabelas?', options: opts(['INNER JOIN', 'LEFT JOIN', 'GROUP BY']), rationale: 'Os JOINs.', roomRef: { phaseId: 'fase-sql', building: 'sql' } },
      { id: 'q3', kind: 'single', key: 'b', prompt: 'O que lista os contêineres?', options: opts(['docker images', 'docker ps']), rationale: 'O ps.', roomRef: { phaseId: 'fase-docker', building: 'docker' } },
    ],
  },
  {
    id: 'estudo',
    title: 'Estudo de RICE',
    passPercent: 70,
    exam: { mode: 'study' },
    questions: [
      { id: 'r1', kind: 'single', key: 'a', prompt: 'O que é o R?', options: opts(['Reach', 'Revenue']), rationale: 'R é o alcance.', roomRef: { phaseId: 'fase-produto', building: 'rice' } },
      { id: 'r2', kind: 'single', key: 'a', prompt: 'O que divide?', options: opts(['Effort', 'Impact']), rationale: 'O esforço divide.' },
    ],
  },
];

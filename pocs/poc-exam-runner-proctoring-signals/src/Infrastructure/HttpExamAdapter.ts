// O adapter HTTP do simulado: fala com public/api/exam.php e confere cada resposta antes de a tela usar. Recusa a
// resposta fora do formato, e a do modo prova que traga a resposta certa (a devolutiva ou a `key`): a tela nunca mostra
// um gabarito que não deveria ter chegado.
import type { AnswerValue, ProgressView, RoomRef, Signal } from '../Domain/Exam';
import type { AttemptView, ExamAction, ExamPort, ExamSummary, Feedback, Outcome, PublicConfig, QuestionView, ResultView, TeacherRow } from '../Domain/ExamPort';

/** A resposta do servidor fora do formato, ou a rede que falhou. */
export class ExamApiError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const intOrNull = (v: unknown): v is number | null => v === null || isInt(v);
const bad = (): never => {
  throw new ExamApiError('BAD_RESPONSE');
};

function answerOf(v: unknown): AnswerValue {
  if (isStr(v)) return v;
  if (Array.isArray(v) && v.every(isStr)) return v;
  return bad();
}

function configOf(v: unknown): PublicConfig {
  if (!isObj(v)) return bad();
  const ok = isBool(v.allowBack) && isBool(v.allowEdit) && isBool(v.allowPause) && isInt(v.maxPauses) && isInt(v.maxPauseSeconds) && intOrNull(v.totalSeconds) && intOrNull(v.perQuestionSeconds) && (v.mode === 'exam' || v.mode === 'study') && isBool(v.blockCopy);
  return ok ? (v as unknown as PublicConfig) : bad();
}

function progressOf(v: unknown, count: number): ProgressView {
  if (!isObj(v) || !Array.isArray(v.slots) || v.slots.length !== count) return bad();
  const slotsOk = v.slots.every((s) => isObj(s) && (s.status === 'answered' || s.status === 'open' || s.status === 'closed') && isBool(s.flagged));
  const ok = (v.status === 'running' || v.status === 'paused' || v.status === 'submitted') && isInt(v.current) && v.current >= 0 && v.current < count && intOrNull(v.remainingTotal) && intOrNull(v.remainingQuestion) && intOrNull(v.remainingPause) && isInt(v.pausesLeft);
  return ok && slotsOk ? (v as unknown as ProgressView) : bad();
}

function questionOf(v: unknown): QuestionView {
  if (!isObj(v) || !isStr(v.id) || (v.kind !== 'single' && v.kind !== 'multiple') || !isStr(v.prompt) || !Array.isArray(v.options)) return bad();
  // A questão chega só com o enunciado e as alternativas: qualquer campo a mais (a `key`) é recusado.
  if (Object.keys(v).some((k) => !['id', 'kind', 'prompt', 'options'].includes(k))) return bad();
  const options = v.options.map((o) => (isObj(o) && isStr(o.id) && isStr(o.text) && Object.keys(o).length === 2 ? { id: o.id, text: o.text } : bad()));
  return { id: v.id, kind: v.kind, prompt: v.prompt, options };
}

const roomOf = (v: unknown): RoomRef => (isObj(v) && isStr(v.phaseId) && isStr(v.building) ? { phaseId: v.phaseId, building: v.building } : bad());

function resultOf(v: unknown, study: boolean): ResultView | null {
  if (v === null) return null;
  if (!isObj(v) || !isInt(v.correct) || !isInt(v.total) || !isInt(v.score) || !isBool(v.passed) || !isBool(v.autoSubmitted) || !Array.isArray(v.results) || !Array.isArray(v.rooms)) return bad();
  const results = v.results.map((r) => {
    if (!isObj(r) || !isStr(r.id) || !isBool(r.correct) || !isStr(r.rationale)) return bad();
    if (!study && 'key' in r) return bad();
    return study && r.key !== undefined ? { id: r.id, correct: r.correct, rationale: r.rationale, key: answerOf(r.key) } : { id: r.id, correct: r.correct, rationale: r.rationale };
  });
  return { correct: v.correct, total: v.total, score: v.score, passed: v.passed, autoSubmitted: v.autoSubmitted, results, rooms: v.rooms.map(roomOf) };
}

/** Confere a tentativa inteira (exportada para o teste). */
export function attemptOf(v: unknown): AttemptView {
  if (!isObj(v) || !isInt(v.id) || !isStr(v.examId) || !isStr(v.title) || !Array.isArray(v.questions) || !isObj(v.answers) || !isObj(v.feedback) || !isInt(v.serverNow)) return bad();
  const config = configOf(v.config);
  const questions = v.questions.map(questionOf);
  const answers: Record<string, AnswerValue> = {};
  for (const [k, a] of Object.entries(v.answers)) answers[k] = answerOf(a);
  const feedback: Record<string, Feedback> = {};
  const entries = Object.entries(v.feedback);
  // O modo prova não tem devolutiva antes do envio (ADR-028).
  if (config.mode === 'exam' && entries.length > 0) return bad();
  for (const [k, f] of entries) {
    if (!isObj(f) || !isBool(f.correct) || !isStr(f.rationale)) return bad();
    feedback[k] = { correct: f.correct, key: answerOf(f.key), rationale: f.rationale };
  }
  return { id: v.id, examId: v.examId, title: v.title, config, questions, answers, feedback, progress: progressOf(v.progress, questions.length), result: resultOf(v.result, config.mode === 'study'), serverNow: v.serverNow };
}

const signalOf = (v: unknown): Signal =>
  isObj(v) && (v.code === 'tab-exits' || v.code === 'device-switches' || v.code === 'late-answers' || v.code === 'ip-changes') && isInt(v.count) && v.count > 0 ? { code: v.code, count: v.count } : bad();

function rowOf(v: unknown): TeacherRow {
  if (!isObj(v) || !isStr(v.student) || !isInt(v.startedAt) || !isInt(v.seconds) || (v.status !== 'running' && v.status !== 'submitted') || !isBool(v.autoSubmitted) || !intOrNull(v.score) || !(v.passed === null || isBool(v.passed)) || !Array.isArray(v.signals)) return bad();
  return { student: v.student, startedAt: v.startedAt, seconds: v.seconds, status: v.status, autoSubmitted: v.autoSubmitted, score: v.score, passed: v.passed, signals: v.signals.map(signalOf) };
}

function summaryOf(v: unknown): ExamSummary {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.title) || !isInt(v.questions) || !isInt(v.passPercent)) return bad();
  return { id: v.id, title: v.title, questions: v.questions, passPercent: v.passPercent, config: configOf(v.config) };
}

export class HttpExamAdapter implements ExamPort {
  constructor(
    private readonly base: string,
    private readonly device: string,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
  ) {}

  private async request(method: 'GET' | 'POST', query: string, body?: Json): Promise<{ status: number; json: Json }> {
    let res: Response;
    try {
      res = await this.fetcher(`${this.base}${query}`, {
        method,
        headers: method === 'POST' ? { 'Content-Type': 'application/json', 'X-Device': this.device } : {},
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
      });
    } catch {
      throw new ExamApiError('NETWORK');
    }
    const json: unknown = await res.json().catch(() => null);
    if (!isObj(json)) throw new ExamApiError(res.ok ? 'BAD_RESPONSE' : 'UNAVAILABLE');
    return { status: res.status, json };
  }

  private outcome(status: number, json: Json): Outcome {
    if (status === 200 && isObj(json.attempt)) return { ok: true, attempt: attemptOf(json.attempt), resumed: json.resumed === true };
    const err = json.error;
    if (!isObj(err) || !isStr(err.code)) return bad();
    if (status >= 500) throw new ExamApiError(err.code);
    return { ok: false, code: err.code, attempt: json.attempt === undefined ? null : attemptOf(json.attempt) };
  }

  async exams(lang: string): Promise<readonly ExamSummary[]> {
    const { status, json } = await this.request('GET', `?lang=${encodeURIComponent(lang)}`);
    if (status !== 200 || !Array.isArray(json.exams)) throw new ExamApiError('UNAVAILABLE');
    return json.exams.map(summaryOf);
  }

  async start(examId: string, lang: string, exits: number): Promise<Outcome> {
    const { status, json } = await this.request('POST', '', { action: 'start', examId, lang, exits });
    return this.outcome(status, json);
  }

  async act(attemptId: number, action: ExamAction, lang: string, exits: number): Promise<Outcome> {
    const { status, json } = await this.request('POST', '', { ...action, attemptId, lang, exits });
    return this.outcome(status, json);
  }

  async teacher(examId: string, lang: string): Promise<readonly TeacherRow[]> {
    const { status, json } = await this.request('GET', `?teacher=${encodeURIComponent(examId)}&lang=${encodeURIComponent(lang)}`);
    if (status !== 200 || !Array.isArray(json.attempts)) throw new ExamApiError('UNAVAILABLE');
    return json.attempts.map(rowOf);
  }

  async reset(): Promise<void> {
    await this.request('POST', '', { action: 'reset' });
  }
}

// O adapter HTTP: o pedido (o JSON e o X-Device), as recusas (com e sem a tentativa) e as respostas fora do formato,
// em especial o gabarito que não deveria ter chegado no modo prova.
import { describe, expect, it } from 'vitest';
import { attemptOf, ExamApiError, HttpExamAdapter } from '../Infrastructure/HttpExamAdapter';

const config = { allowBack: true, allowEdit: true, allowPause: false, maxPauses: 2, maxPauseSeconds: 600, totalSeconds: 600, perQuestionSeconds: null, mode: 'exam', blockCopy: false };
const attempt = (over: Record<string, unknown> = {}) => ({
  id: 3,
  examId: 'prova',
  title: 'Prova',
  config,
  questions: [{ id: 'q1', kind: 'single', prompt: 'P?', options: [{ id: 'a', text: 'A' }] }],
  answers: {},
  feedback: {},
  progress: { status: 'running', current: 0, remainingTotal: 600, remainingQuestion: null, remainingPause: null, pausesLeft: 0, slots: [{ status: 'open', flagged: false }] },
  result: null,
  serverNow: 100,
  ...over,
});

function fake(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, adapter: new HttpExamAdapter('/api/exam.php', 'aba-123', fetcher) };
}

describe('o adapter HTTP do simulado', () => {
  it('o POST leva o JSON, o X-Device da aba e as saídas da aba', async () => {
    const { calls, adapter } = fake(200, { attempt: attempt() });
    const out = await adapter.act(3, { action: 'answer', questionId: 'q1', value: 'a' }, 'pt-BR', 2);
    expect(out.ok).toBe(true);
    expect(calls[0].url).toBe('/api/exam.php');
    expect(calls[0].init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Device': 'aba-123' });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ action: 'answer', questionId: 'q1', value: 'a', attemptId: 3, lang: 'pt-BR', exits: 2 });
  });

  it('a recusa traz a tentativa como ficou; o aparelho que perdeu a prova, só o código', async () => {
    const late = await fake(409, { error: { code: 'QUESTION_TIME_UP' }, attempt: attempt() }).adapter.act(3, { action: 'view' }, 'pt-BR', 0);
    expect(late).toMatchObject({ ok: false, code: 'QUESTION_TIME_UP' });
    expect(late.attempt?.id).toBe(3);
    const moved = await fake(409, { error: { code: 'EXAM_MOVED' } }).adapter.act(3, { action: 'view' }, 'pt-BR', 0);
    expect(moved).toEqual({ ok: false, code: 'EXAM_MOVED', attempt: null });
  });

  it('recusa o gabarito no modo prova: a key na questão, a devolutiva e a resposta certa no resultado', () => {
    expect(() => attemptOf(attempt({ questions: [{ id: 'q1', kind: 'single', prompt: 'P?', options: [{ id: 'a', text: 'A' }], key: 'a' }] }))).toThrow(ExamApiError);
    expect(() => attemptOf(attempt({ feedback: { q1: { correct: true, key: 'a', rationale: 'R' } } }))).toThrow(ExamApiError);
    const result = { correct: 1, total: 1, score: 100, passed: true, autoSubmitted: false, results: [{ id: 'q1', correct: true, rationale: 'R', key: 'a' }], rooms: [] };
    expect(() => attemptOf(attempt({ progress: { ...attempt().progress, status: 'submitted' }, result }))).toThrow(ExamApiError);
  });

  it('aceita a devolutiva e a resposta certa no modo estudo', () => {
    const study = attemptOf(attempt({ config: { ...config, mode: 'study' }, answers: { q1: 'a' }, feedback: { q1: { correct: true, key: 'a', rationale: 'R' } } }));
    expect(study.feedback.q1).toEqual({ correct: true, key: 'a', rationale: 'R' });
  });

  it('recusa a resposta fora do formato', () => {
    expect(() => attemptOf(attempt({ progress: { ...attempt().progress, current: 5 } }))).toThrow(ExamApiError);
    expect(() => attemptOf(attempt({ progress: { ...attempt().progress, slots: [] } }))).toThrow(ExamApiError);
    expect(() => attemptOf(attempt({ config: { ...config, mode: 'livre' } }))).toThrow(ExamApiError);
    expect(() => attemptOf(attempt({ answers: { q1: 3 } }))).toThrow(ExamApiError);
  });

  it('a lista do professor: o sinal com contagem zero é recusado', async () => {
    const row = { student: 'Ana', startedAt: 1, seconds: 60, status: 'submitted', autoSubmitted: false, score: 80, passed: true, signals: [{ code: 'tab-exits', count: 2 }] };
    expect(await fake(200, { attempts: [row] }).adapter.teacher('prova', 'pt-BR')).toEqual([row]);
    await expect(fake(200, { attempts: [{ ...row, signals: [{ code: 'tab-exits', count: 0 }] }] }).adapter.teacher('prova', 'pt-BR')).rejects.toThrow(ExamApiError);
  });

  it('o servidor fora (503) e a rede que falha viram erro', async () => {
    await expect(fake(503, { error: { code: 'UNAVAILABLE' } }).adapter.act(3, { action: 'view' }, 'pt-BR', 0)).rejects.toThrow('UNAVAILABLE');
    const down = new HttpExamAdapter('/x', 'aba', (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch);
    await expect(down.exams('pt-BR')).rejects.toThrow('NETWORK');
  });
});

// O adapter HTTP do painel: GET public/api/engagement.php, com a resposta conferida antes de chegar à tela (o formato
// errado vira INVALID_RESPONSE, nunca um painel pela metade).
import type { Moment } from '../Domain/Engagement';
import { EngagementError, type EngagementPort, type EngagementQuery, type EngagementView } from '../Domain/EngagementPort';

const MOMENT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isText = (v: unknown) => isObj(v) && typeof v['pt-BR'] === 'string' && typeof v['en-US'] === 'string';
const isMoment = (v: unknown): v is Moment => typeof v === 'string' && MOMENT.test(v);

/** Confere a resposta: os números inteiros, os textos nos dois idiomas, a lista por aluno sem nada além de nome, fase e data. */
export function viewOf(body: unknown): EngagementView {
  const d = isObj(body) ? body.data : undefined;
  const ok =
    isObj(d) &&
    isText(d.institution) &&
    (d.visibility === 'learners' || d.visibility === 'aggregate') &&
    Array.isArray(d.courses) &&
    d.courses.every((c) => isObj(c) && typeof c.id === 'string' && isText(c.title)) &&
    isObj(d.course) &&
    Array.isArray(d.course.phases) &&
    d.course.phases.every((p) => isObj(p) && typeof p.id === 'string' && isText(p.title) && Array.isArray(p.missions) && p.missions.every((m) => isObj(m) && typeof m.id === 'string' && isText(m.title))) &&
    Array.isArray(d.cohorts) &&
    d.cohorts.every((c) => isObj(c) && isInt(c.id) && typeof c.slug === 'string') &&
    (d.cohortId === null || isInt(d.cohortId)) &&
    isMoment(d.now) &&
    isObj(d.report) &&
    isObj(d.report.summary) &&
    ['enrolled', 'pending', 'active7', 'active30', 'completed', 'completedPercent'].every((k) => isInt((d.report as { summary: Record<string, unknown> }).summary[k])) &&
    Array.isArray(d.report.funnel) &&
    d.report.funnel.length === d.course.phases.length &&
    d.report.funnel.every((f) => isObj(f) && typeof f.phaseId === 'string' && isInt(f.completed) && isInt(f.percent)) &&
    (d.report.stop === null || (isObj(d.report.stop) && typeof d.report.stop.phaseId === 'string' && isInt(d.report.stop.reached) && isInt(d.report.stop.completed) && isInt(d.report.stop.dropPercent) && (d.report.stop.mission === null || (isObj(d.report.stop.mission) && typeof d.report.stop.mission.id === 'string' && isInt(d.report.stop.mission.stuck))))) &&
    Array.isArray(d.report.cohorts) &&
    d.report.cohorts.every((c) => isObj(c) && isInt(c.cohortId) && isInt(c.enrolled) && isInt(c.active7) && isInt(c.active30) && Array.isArray(c.completedByPhase) && c.completedByPhase.every(isInt)) &&
    Array.isArray(d.report.learners) &&
    d.report.learners.every((l) => isObj(l) && Object.keys(l).length === 3 && typeof l.name === 'string' && (l.phase === null || isInt(l.phase)) && (l.lastActivity === null || isMoment(l.lastActivity))) &&
    (d.visibility === 'learners' || d.report.learners.length === 0);
  if (!ok) throw new EngagementError('INVALID_RESPONSE');
  return d as unknown as EngagementView;
}

export class HttpEngagementAdapter implements EngagementPort {
  constructor(
    private readonly url: string,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
  ) {}

  async load(q: EngagementQuery): Promise<EngagementView> {
    const params = new URLSearchParams({ role: q.role });
    if (q.course !== null) params.set('course', q.course);
    if (q.cohort !== null) params.set('cohort', String(q.cohort));
    let res: Response;
    try {
      res = await this.fetcher(`${this.url}?${params}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    } catch {
      throw new EngagementError('NETWORK');
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const code = isObj(body) && isObj(body.error) && typeof body.error.code === 'string' ? body.error.code : 'UNAVAILABLE';
      throw new EngagementError(code);
    }
    return viewOf(body);
  }
}

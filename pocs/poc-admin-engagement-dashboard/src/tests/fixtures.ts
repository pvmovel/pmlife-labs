// Uma resposta do servidor montada com o Domain sobre o caso 001 (20 alunos, a parada na fase 2), para a tela e o adapter.
import { forViewer, report, type Course } from '../Domain/Engagement';
import { EngagementError, type DemoRole, type EngagementPort, type EngagementQuery, type EngagementView } from '../Domain/EngagementPort';
import { CASES, learnersOf } from './cases';

const [, first] = CASES[0];
if (first.kind !== 'report') throw new Error('o caso 001 é um relatório');

const titles: Record<string, [string, string]> = { f1: ['Planilhas', 'Spreadsheets'], f2: ['Consultas SQL', 'SQL queries'], f3: ['Projeto', 'Project'], m3: ['JOIN entre tabelas', 'Joining tables'] };
const text = (id: string) => ({ 'pt-BR': titles[id]?.[0] ?? id, 'en-US': titles[id]?.[1] ?? id });

export const COURSE: Course = {
  id: 'dados',
  title: { 'pt-BR': 'Análise de dados', 'en-US': 'Data analysis' },
  phases: first.course.phases.map((p) => ({ id: p.id, title: text(p.id), missions: p.missions.map((m) => ({ id: m, title: text(m) })) })),
};

export function viewFor(role: DemoRole, cohortId: number | null = null): EngagementView {
  const visibility = role === 'author' ? 'aggregate' : 'learners';
  const r = forViewer(report(COURSE, [{ id: 1, slug: 'turma-a' }], learnersOf(first.kind === 'report' ? first.learners : []), first.kind === 'report' ? first.now : '', cohortId), visibility);
  return {
    institution: { 'pt-BR': 'Escola Horizonte (fictícia)', 'en-US': 'Horizonte School (fictional)' },
    role,
    visibility,
    courses: [{ id: COURSE.id, title: COURSE.title }],
    course: COURSE,
    cohorts: [{ id: 1, slug: 'turma-a' }],
    cohortId,
    now: '2026-12-25 12:00:00',
    report: r!,
  };
}

/** A porta falsa: o aluno recebe FORBIDDEN, como no servidor; guarda os pedidos. */
export class FakePort implements EngagementPort {
  readonly calls: EngagementQuery[] = [];
  async load(q: EngagementQuery): Promise<EngagementView> {
    this.calls.push(q);
    if (q.role === 'student') throw new EngagementError('FORBIDDEN');
    return viewFor(q.role, q.cohort);
  }
}

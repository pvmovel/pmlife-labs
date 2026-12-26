// O CSV do painel (Gherkin "Exportar"): só os números do curso ou da turma, nunca a lista por aluno, mesmo para quem a vê.
import { engagementCsv, type Locale } from '../Domain/Engagement';
import type { EngagementView } from '../Domain/EngagementPort';
import type { Translate } from './i18n';

export function csvFor(view: EngagementView, locale: Locale, t: Translate): { name: string; text: string } {
  const r = view.report;
  const cohort = view.cohorts.find((c) => c.id === view.cohortId);
  const rows: (string | number)[][] = [
    [t('csv.course'), view.course.title[locale]],
    [t('csv.cohort'), cohort ? cohort.slug : t('csv.all')],
    [t('csv.generated'), view.now],
    [],
    [t('csv.metric'), t('csv.value')],
    [t('cards.enrolled'), r.summary.enrolled],
    [t('cards.pending', { n: '' }).trim(), r.summary.pending],
    [t('cards.active7'), r.summary.active7],
    [t('cards.active30'), r.summary.active30],
    [t('cards.completed'), r.summary.completed],
    [],
    [t('csv.phase'), t('csv.completed'), t('csv.percent')],
    ...view.course.phases.map((p, k) => [p.title[locale], r.funnel[k].completed, r.funnel[k].percent]),
  ];
  const name = `${t('csv.file')}-${view.course.id}-${cohort ? cohort.slug : t('csv.allFile')}-${view.now.slice(0, 10)}.csv`;
  return { name, text: engagementCsv(rows) };
}

/** Baixa o arquivo, com o BOM para o Excel abrir os acentos. */
export function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

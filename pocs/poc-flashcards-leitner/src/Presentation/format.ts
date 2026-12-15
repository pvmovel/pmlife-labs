// A data do aluno ("AAAA-MM-DD") no formato do idioma. É formatada em UTC porque o dia já é o dia local: sem isso, a
// meia-noite UTC viraria o dia anterior em quem está a oeste de Greenwich.
export function formatDay(day: string, language: string): string {
  return new Intl.DateTimeFormat(language, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

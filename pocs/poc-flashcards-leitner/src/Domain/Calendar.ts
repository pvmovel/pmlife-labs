// O dia do aluno é a data local do aparelho ("AAAA-MM-DD"), e não um instante: o cartão que vence "amanhã" vence à
// meia-noite de quem estuda, em qualquer fuso, e a conta de dias não sofre com o horário de verão (é feita em UTC
// sobre a data, sem hora).

/** Um dia do calendário, "AAAA-MM-DD". */
export type Day = string;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A data local de um instante, no fuso do aparelho. */
export function localDay(at: Date): Day {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** Diz se o texto é um dia que existe ("2026-02-30" não é). */
export function isDay(value: unknown): value is Day {
  if (typeof value !== 'string') return false;
  const m = DAY.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** O dia `n` dias depois (ou antes, com `n` negativo). */
export function addDays(day: Day, n: number): Day {
  const m = DAY.exec(day);
  if (!m) throw new Error(`dia inválido: ${day}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  return d.toISOString().slice(0, 10);
}

/** Quantos dias de `from` até `to` (negativo se `to` vem antes). */
export function daysBetween(from: Day, to: Day): number {
  const ms = (day: Day) => Date.parse(`${day}T00:00:00Z`);
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}

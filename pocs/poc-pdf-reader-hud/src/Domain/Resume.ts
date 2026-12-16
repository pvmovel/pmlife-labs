// Onde o aluno parou (decisão do Pablo, 2026-12-16: só no aparelho). Guarda a página e o modo de cada arquivo; ao
// reabrir, o leitor volta à página e ao modo em que o aluno estava. Sem nada guardado (ou com algo que não se lê mais,
// como uma página que deixou de existir numa versão nova do PDF), vale o modo inicial que o autor escolheu e a página 1.
import { clampPage, READER_MODES, type ReaderMode } from './Reader';

export interface Resume {
  page: number;
  mode: ReaderMode;
}

export function resumeFrom(saved: unknown, pageCount: number, startMode: ReaderMode): Resume {
  const s = typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : null;
  const mode = s && READER_MODES.includes(s.mode as ReaderMode) ? (s.mode as ReaderMode) : startMode;
  const page = s && typeof s.page === 'number' && Number.isInteger(s.page) && s.page >= 1 && s.page <= pageCount ? s.page : 1;
  return { page: clampPage(page, pageCount), mode };
}

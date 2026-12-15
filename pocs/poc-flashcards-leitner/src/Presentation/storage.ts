// Onde a demo guarda o progresso: no localStorage do navegador, com o dia simulado. No produto, o lugar é o SQLite
// WASM do aparelho (ADR-008), com a sincronização pela conta; o formato da linha é o mesmo (`CardState`). O que vem
// do armazenamento passa pelo `readProgress` do domínio, que descarta a linha fora do formato.
import { readProgress, type Progress } from '../Domain/Session';

export const STORAGE_KEY = 'poc-flashcards-leitner/v1';

export interface Saved {
  /** Quantos dias a demo avançou. */
  offset: number;
  progress: Progress;
  last?: { right: number; wrong: number; day: string };
}

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function load(storage: KeyValue): Saved {
  try {
    const raw = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null') as Partial<Saved> | null;
    const offset = Number.isInteger(raw?.offset) && (raw?.offset as number) >= 0 && (raw?.offset as number) <= 3650 ? (raw?.offset as number) : 0;
    const l = raw?.last;
    const last =
      l && Number.isInteger(l.right) && Number.isInteger(l.wrong) && typeof l.day === 'string' ? { right: l.right, wrong: l.wrong, day: l.day } : undefined;
    return { offset, progress: readProgress(raw?.progress), last };
  } catch {
    return { offset: 0, progress: {} };
  }
}

export function save(storage: KeyValue, saved: Saved): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Sem espaço ou no modo privado: a demo segue só na memória.
  }
}

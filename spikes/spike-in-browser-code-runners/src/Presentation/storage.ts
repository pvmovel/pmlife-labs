// Onde a demo guarda o rascunho do aluno e a confirmação do download do Python: no localStorage do navegador. No
// produto, o lugar é o SQLite WASM do aparelho (ADR-008), só no aparelho (decisão do Pablo, 2026-12-17). O que vem do
// armazenamento passa pelo `draftFrom` do domínio.
import type { Draft } from '../Domain/Draft';

export const STORAGE_PREFIX = 'spike-in-browser-code-runners/v1/';
const PYTHON_ACCEPTED = `${STORAGE_PREFIX}python-accepted/${__PYODIDE_ASSETS__}`;

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function loadDraft(storage: KeyValue, exerciseId: string): unknown {
  try {
    return JSON.parse(storage.getItem(`${STORAGE_PREFIX}draft/${exerciseId}`) ?? 'null');
  } catch {
    return null;
  }
}

export function saveDraft(storage: KeyValue, exerciseId: string, draft: Draft): void {
  try {
    storage.setItem(`${STORAGE_PREFIX}draft/${exerciseId}`, JSON.stringify(draft));
  } catch {
    // armazenamento cheio ou bloqueado: o editor segue sem guardar
  }
}

/** A confirmação vale por versão do Pyodide: uma versão nova é um download novo, e o aviso volta. */
export function pythonAccepted(storage: KeyValue): boolean {
  try {
    return storage.getItem(PYTHON_ACCEPTED) === '1';
  } catch {
    return false;
  }
}

export function acceptPython(storage: KeyValue): void {
  try {
    storage.setItem(PYTHON_ACCEPTED, '1');
  } catch {
    // sem armazenamento: o aviso volta na próxima visita
  }
}

export function clearAll(storage: KeyValue & { length: number; key(i: number): string | null }): void {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}

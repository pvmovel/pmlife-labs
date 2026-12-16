// Onde a demo guarda a página em que o aluno parou: no localStorage do navegador, uma chave por arquivo. No produto, o
// lugar é o SQLite WASM do aparelho (ADR-008), só no aparelho (decisão do Pablo, 2026-12-16). O que vem do
// armazenamento passa pelo `resumeFrom` do domínio, que descarta o que não se lê mais.

export const STORAGE_PREFIX = 'poc-pdf-reader-hud/v1/';

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function loadResume(storage: KeyValue, file: string): unknown {
  try {
    return JSON.parse(storage.getItem(STORAGE_PREFIX + file) ?? 'null');
  } catch {
    return null;
  }
}

export function saveResume(storage: KeyValue, file: string, value: { page: number; mode: string }): void {
  try {
    storage.setItem(STORAGE_PREFIX + file, JSON.stringify(value));
  } catch {
    // armazenamento cheio ou bloqueado (aba privada em alguns navegadores): o leitor segue sem guardar
  }
}

export function clearResume(storage: KeyValue, files: readonly string[]): void {
  for (const file of files) storage.removeItem(STORAGE_PREFIX + file);
}

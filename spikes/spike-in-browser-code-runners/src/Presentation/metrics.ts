// O painel "O que já foi baixado" da demo: o chunk do editor e cada runner, com o tempo do carregamento, da primeira
// execução e da última. Fica no bundle inicial (é pequeno); quem escreve é o editor, carregado sob demanda.
import { useSyncExternalStore } from 'react';
import type { Language } from '../Domain/Exercise';

export interface RunnerMetrics {
  loadMs?: number;
  firstRunMs?: number;
  lastRunMs?: number;
  runs: number;
}

export interface Metrics {
  editorLoaded: boolean;
  runners: Partial<Record<Language, RunnerMetrics>>;
}

let state: Metrics = { editorLoaded: false, runners: {} };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const metrics = {
  editorLoaded(): void {
    if (state.editorLoaded) return;
    state = { ...state, editorLoaded: true };
    emit();
  },
  loaded(language: Language, ms: number): void {
    if (ms <= 0) return;
    const current = state.runners[language] ?? { runs: 0 };
    state = { ...state, runners: { ...state.runners, [language]: { ...current, loadMs: ms } } };
    emit();
  },
  ran(language: Language, ms: number): void {
    const current = state.runners[language] ?? { runs: 0 };
    const next = { ...current, runs: current.runs + 1, lastRunMs: ms, firstRunMs: current.firstRunMs ?? ms };
    state = { ...state, runners: { ...state.runners, [language]: next } };
    emit();
  },
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useMetrics(): Metrics {
  return useSyncExternalStore(subscribe, () => state);
}

// O "servidor" da demo: a lista da instituição fica no localStorage, e o salvar confere as mesmas regras que o PHP vai
// conferir (settingsProblems). No produto, isto é a rota do admin com CSRF e a linha na tabela da instituição.
import type { AvatarCatalog } from '../Domain/AvatarLook';
import { normalizeSettings, settingsProblems, type AvatarSettings, type SettingsProblem } from '../Domain/InstitutionAvatars';

export const STORAGE_KEY = 'pmlife-labs:avatar-settings';

export function loadSettings(): AvatarSettings | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as AvatarSettings;
    return Array.isArray(v.enabled) && typeof v.defaultModel === 'string' ? v : null;
  } catch {
    return null;
  }
}

/** Grava a lista, ou devolve o que o servidor recusaria (nada é gravado). */
export function serverSave(catalog: AvatarCatalog, settings: AvatarSettings): { ok: true; saved: AvatarSettings } | { ok: false; problems: SettingsProblem[] } {
  const problems = settingsProblems(catalog, settings);
  if (problems.length) return { ok: false, problems };
  const saved = normalizeSettings(catalog, settings);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  return { ok: true, saved };
}

export function clearSettings(): void {
  localStorage.removeItem(STORAGE_KEY);
}

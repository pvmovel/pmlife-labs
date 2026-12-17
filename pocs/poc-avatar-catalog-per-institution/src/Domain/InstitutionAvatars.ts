// Domain: os personagens que a instituição libera para os alunos dela (US91). TypeScript puro.
//
// A instituição guarda uma linha só: a lista dos personagens liberados (por id, `pacote:personagem`) e o personagem
// padrão, escolhido entre eles. Sem a linha (`null`), vale o catálogo inteiro e o padrão da plataforma: é o caso da
// instituição que nunca abriu a seção e o do visitante da vitrine. O pacote é só um atalho da tela para marcar e
// desmarcar os personagens dele de uma vez; o que se grava é sempre a lista de personagens, para um pacote que ganhar
// personagens novos não liberar nada sozinho.
import type { AvatarCatalog, AvatarModel } from './AvatarLook';
import { decodeLook } from './AvatarLook';

/** O que a instituição salvou. */
export interface AvatarSettings {
  readonly enabled: readonly string[];
  readonly defaultModel: string;
}

/** O que o servidor recusaria ao salvar a lista. */
export type SettingsProblem = 'LIST_EMPTY' | 'MODEL_UNKNOWN' | 'DEFAULT_NOT_ENABLED';

/** Os personagens que o aluno pode escolher, na ordem do catálogo. */
export function availableModels(catalog: AvatarCatalog, settings?: AvatarSettings | null): readonly AvatarModel[] {
  if (!settings) return catalog.models;
  const set = new Set(settings.enabled);
  return catalog.models.filter((m) => set.has(m.id));
}

/** O personagem de quem ainda não escolheu, e o de quem escolheu um que não vale mais. */
export function defaultModelOf(catalog: AvatarCatalog, settings?: AvatarSettings | null): string {
  return settings?.defaultModel ?? catalog.defaultModel;
}

/** A lista vale? Não pode ficar vazia, só tem personagens do catálogo, e o padrão está entre os liberados. */
export function settingsProblems(catalog: AvatarCatalog, settings: AvatarSettings): SettingsProblem[] {
  const ids = new Set(catalog.models.map((m) => m.id));
  const problems: SettingsProblem[] = [];
  if (settings.enabled.length === 0) problems.push('LIST_EMPTY');
  if (settings.enabled.some((id) => !ids.has(id)) || !ids.has(settings.defaultModel)) problems.push('MODEL_UNKNOWN');
  else if (!settings.enabled.includes(settings.defaultModel)) problems.push('DEFAULT_NOT_ENABLED');
  return problems;
}

/** A lista como se grava: sem repetidos e na ordem do catálogo (duas listas iguais viram o mesmo texto). */
export function normalizeSettings(catalog: AvatarCatalog, settings: AvatarSettings): AvatarSettings {
  const set = new Set(settings.enabled);
  return { enabled: catalog.models.filter((m) => set.has(m.id)).map((m) => m.id), defaultModel: settings.defaultModel };
}

/** O estado do atalho do pacote: todos marcados, nenhum, ou parte (a caixa fica "meio marcada"). */
export type PackState = 'all' | 'none' | 'some';

export function packState(catalog: AvatarCatalog, enabled: readonly string[], pack: string): PackState {
  const models = catalog.models.filter((m) => m.pack === pack);
  const on = models.filter((m) => enabled.includes(m.id)).length;
  return on === 0 ? 'none' : on === models.length ? 'all' : 'some';
}

/**
 * Marca ou desmarca um personagem.
 *
 * @remarks
 * O padrão não sai da lista: para tirá-lo, a instituição primeiro escolhe outro padrão. Assim a tela nunca chega a um
 * estado que o servidor recusaria por `DEFAULT_NOT_ENABLED`.
 */
export function toggleModel(settings: AvatarSettings, id: string): AvatarSettings {
  if (settings.enabled.includes(id)) {
    if (id === settings.defaultModel) return settings;
    return { ...settings, enabled: settings.enabled.filter((x) => x !== id) };
  }
  return { ...settings, enabled: [...settings.enabled, id] };
}

/** O atalho do pacote: com todos marcados, desmarca todos (menos o padrão); senão, marca todos. */
export function togglePack(catalog: AvatarCatalog, settings: AvatarSettings, pack: string): AvatarSettings {
  const ids = catalog.models.filter((m) => m.pack === pack).map((m) => m.id);
  if (packState(catalog, settings.enabled, pack) === 'all') {
    return { ...settings, enabled: settings.enabled.filter((id) => !ids.includes(id) || id === settings.defaultModel) };
  }
  return { ...settings, enabled: [...settings.enabled, ...ids.filter((id) => !settings.enabled.includes(id))] };
}

/** Escolhe o padrão: precisa estar liberado (a tela só oferece os liberados). */
export function chooseDefault(settings: AvatarSettings, id: string): AvatarSettings {
  return settings.enabled.includes(id) ? { ...settings, defaultModel: id } : settings;
}

/** A lista de partida da tela: a salva, ou (sem nada salvo) o catálogo inteiro com o padrão da plataforma. */
export function settingsOrAll(catalog: AvatarCatalog, settings?: AvatarSettings | null): AvatarSettings {
  return settings ?? { enabled: catalog.models.map((m) => m.id), defaultModel: catalog.defaultModel };
}

/** Uma escolha salva por um aluno (o texto como o servidor guarda). */
export interface SavedLook {
  readonly person: string;
  readonly look: string;
}

/**
 * Os alunos que a lista nova tira do personagem que eles escolheram: o número que o Salvar mostra antes de gravar.
 *
 * @remarks
 * Conta só quem tinha um personagem válido e liberado antes e deixa de ter depois. Quem nunca escolheu (ou tem uma
 * escolha quebrada) já usava o padrão e não conta.
 */
export function affectedBy(catalog: AvatarCatalog, before: AvatarSettings | null, after: AvatarSettings, looks: readonly SavedLook[]): SavedLook[] {
  const was = new Set(availableModels(catalog, before).map((m) => m.id));
  const now = new Set(availableModels(catalog, after).map((m) => m.id));
  return looks.filter((s) => {
    const look = decodeLook(s.look);
    return !!look && was.has(look.model) && !now.has(look.model);
  });
}

/**
 * O aviso que o aluno vê ao entrar: o personagem salvo dele não está mais liberado e ele está com o padrão.
 *
 * @remarks
 * Some sozinho quando ele salva outro personagem (a escolha volta a valer). Escolha quebrada e "nunca escolheu" não
 * avisam: não havia um personagem dele para perder.
 */
export function notice(catalog: AvatarCatalog, saved: string | null, settings?: AvatarSettings | null): { lost: string; now: string } | null {
  const look = decodeLook(saved);
  if (!look || !catalog.models.some((m) => m.id === look.model)) return null;
  if (availableModels(catalog, settings).some((m) => m.id === look.model)) return null;
  return { lost: look.model, now: defaultModelOf(catalog, settings) };
}

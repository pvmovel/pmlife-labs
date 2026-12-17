// O catálogo da plataforma: os 44 personagens já preparados pela PoC da US65 (pasta vizinha), lidos de lá sem cópia.
// Cada GLB e cada paleta é importado pelo código, com hash no nome (a regra de cache do produto). Fica fora do chunk do
// three.js: a grade e as regras abrem antes de qualquer miniatura.
import { toCatalog, type AvatarCatalog, type AvatarModel } from '../Domain/AvatarLook';
import generated from '../../../poc-r3f-lowpoly-avatar-selection/src/Content/avatars.generated.json';
import palettes from '../../../poc-r3f-lowpoly-avatar-selection/src/Content/avatarPalettes.json';

export const CATALOG: AvatarCatalog = toCatalog(generated as Parameters<typeof toCatalog>[0], palettes);

const modelUrls = import.meta.glob('../../../poc-r3f-lowpoly-avatar-selection/src/Content/avatars/models/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
// A miniatura usa a paleta de 256 px: no quadrado de 128 px a de 512 não muda nada e pesa o dobro.
const textureUrls = import.meta.glob('../../../poc-r3f-lowpoly-avatar-selection/src/Content/avatars/textures/*-256.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const byName = (urls: Record<string, string>) => Object.fromEntries(Object.entries(urls).map(([k, v]) => [k.split('/').pop()!, v]));
const MODEL_URL = byName(modelUrls);
const TEXTURE_URL = byName(textureUrls);

/** Os arquivos de um personagem, com hash: o GLB, a paleta do pacote e a de brilho (só alguns têm). */
export interface ModelFiles {
  readonly glb: string;
  readonly map: string | null;
  readonly emissive: string | null;
  readonly nearest: boolean;
}

export function filesOf(model: AvatarModel): ModelFiles {
  const glb = MODEL_URL[model.file];
  if (!glb) throw new Error(`sem o arquivo ${model.file}`);
  const tex = (key: string | null | undefined) => (key ? (TEXTURE_URL[`${key}-256.png`] ?? null) : null);
  const pack = CATALOG.packs.find((p) => p.id === model.pack)!;
  return { glb, map: tex(model.map), emissive: tex(model.emissive), nearest: pack.filter === 'nearest' };
}

/** O nome que a tela mostra: `female-b` ➔ `Female B`. */
export function displayName(id: string): string {
  return id
    .split(':')[1]
    .split('-')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

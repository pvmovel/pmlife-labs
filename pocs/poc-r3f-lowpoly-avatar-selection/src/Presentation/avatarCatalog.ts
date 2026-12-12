// O catálogo dos avatares (US65), sem o three.js: a página inteira lê daqui (a janela, a lista da instituição, o
// painel), e o three fica só no pedaço da cena, carregado sob demanda. Cada GLB e cada paleta é importado pelo código,
// com hash no nome (a regra de cache do produto).
import { toCatalog, type AvatarCatalog, type AvatarModel } from '../Domain/AvatarLook';
import generated from '../Content/avatars.generated.json';
import palettes from '../Content/avatarPalettes.json';
import bench from '../Content/avatars-bench.json';

export const CATALOG: AvatarCatalog = toCatalog(generated as Parameters<typeof toCatalog>[0], palettes);

export type TextureQuality = 512 | 256;

const modelUrls = import.meta.glob('../Content/avatars/models/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const textureUrls = import.meta.glob('../Content/avatars/textures/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const byName = (urls: Record<string, string>) => Object.fromEntries(Object.entries(urls).map(([k, v]) => [k.split('/').pop()!, v]));
const MODEL_URL = byName(modelUrls);
const TEXTURE_URL = byName(textureUrls);

export function modelUrl(model: AvatarModel): string {
  const url = MODEL_URL[model.file];
  if (!url) throw new Error(`sem o arquivo ${model.file}`);
  return url;
}

/** A URL (com hash) da paleta `<chave>-<px>.png`. */
export function textureUrl(id: string): string {
  const url = TEXTURE_URL[`${id}.png`];
  if (!url) throw new Error(`sem a textura ${id}`);
  return url;
}

/** O peso de cada GLB (Meshopt), medido pelo script de preparo: o painel soma os que a cena baixou. */
export const MODEL_BYTES: Record<string, number> = Object.fromEntries(bench.map((b) => [b.id, b.meshopt]));

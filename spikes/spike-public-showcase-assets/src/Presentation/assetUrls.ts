// A tela: cada arquivo do acervo é importado pelo código (import.meta.glob com ?url), e o Vite o publica em assets/ com o
// hash do conteúdo no nome. Assim o Cloudflare pode guardá-lo por um ano (immutable): a versão nova tem outro nome, e
// ninguém vê a antiga. O manifesto liga o nome do documento ao arquivo.
import manifest from '../Content/showcase-assets.json';
import { publicAssetName } from '../Domain/PublicAssets';

const files = import.meta.glob<string>('../Content/showcase-assets/*', { query: '?url', import: 'default', eager: true });
const byName = new Map(manifest.assets.map((a) => [a.name, files[`../Content/showcase-assets/${a.file}`]] as const));

/**
 * A URL do arquivo do acervo (com hash no build), ou null para um nome fora do manifesto.
 *
 * @param name - O nome.
 */
export const assetUrl = (name: string): string | null => byName.get(name) ?? null;

/**
 * A URL do arquivo de uma placa: o acervo público pela URL do build; a biblioteca do curso pela rota protegida.
 *
 * @param ref - O valor do campo `image` ou `actionFile`.
 * @param libraryUrl - A rota da biblioteca do curso (a da sessão).
 */
export function signFileUrl(ref: string, libraryUrl: (fileId: string) => string): string | null {
  const name = publicAssetName(ref);
  if (name !== null) return assetUrl(name);
  return ref.startsWith('public:') ? null : libraryUrl(ref);
}

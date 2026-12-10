// A regra do acervo público (US86) no TypeScript, com os mesmos casos do PHP (cases/documents.json), e o mapa que a tela
// usa para achar o arquivo com hash de cada nome do manifesto.
import { describe, expect, it } from 'vitest';
import cases from '../../cases/documents.json';
import manifest from '../Content/showcase-assets.json';
import { assetRefProblems, publicAssetName, signRefs, type PublicAsset, type PublishContext } from '../Domain/PublicAssets';
import { assetUrl, signFileUrl } from '../Presentation/assetUrls';

const assets = manifest.assets as PublicAsset[];

describe('a regra do acervo público: os casos compartilhados com o PHP', () => {
  for (const c of cases.cases as { name: string; context: 'platform' | 'tenant' | 'overlay' | 'copy'; base?: unknown; doc: unknown; expected: unknown[] }[]) {
    it(c.name, () => {
      const context: PublishContext = c.context === 'overlay' || c.context === 'copy' ? { kind: c.context, base: c.base } : { kind: c.context };
      expect(assetRefProblems(c.doc, assets, context)).toEqual(c.expected);
    });
  }
});

describe('a referência', () => {
  it('o nome só sai de public: com um nome seguro', () => {
    expect(publicAssetName('public:jornada-discovery')).toBe('jornada-discovery');
    expect(publicAssetName('public:../x')).toBeNull();
    expect(publicAssetName('0123456789abcdef0123456789abcdef')).toBeNull();
  });

  it('o lugar da placa usa os ids, não a posição: a camada pode acrescentar objetos', () => {
    const doc = { phases: [{ id: 'f', city: { interiors: [{ buildingId: 'b', wallItems: [{ id: 's', kind: 'sign', image: 'public:x' }] }] } }] };
    expect(signRefs(doc)).toEqual([{ key: 'f/b/s.image', path: '/phases/0/city/interiors/0/wallItems/0/image', field: 'image', value: 'public:x' }]);
  });
});

describe('a tela: cada nome do manifesto vira o arquivo importado pelo código', () => {
  it('todo nome tem a URL do arquivo, e nenhum é data: (o PDF precisa abrir em outra aba)', () => {
    for (const a of assets) {
      const url = assetUrl(a.name);
      expect(url, a.name).toBeTruthy();
      expect(url, a.name).not.toMatch(/^data:/);
      expect(url, a.name).toContain(a.file.replace(/\.[a-z]+$/, ''));
    }
    expect(assetUrl('nao-existe')).toBeNull();
  });

  it('a placa resolve o acervo pela URL do build e a biblioteca pela rota protegida de sempre', () => {
    const library = (id: string) => `/api/files.php?id=${id}`;
    expect(signFileUrl('public:template-entrevista', library)).toBe(assetUrl('template-entrevista'));
    expect(signFileUrl('0123456789abcdef0123456789abcdef', library)).toBe('/api/files.php?id=0123456789abcdef0123456789abcdef');
    expect(signFileUrl('public:nao-existe', library)).toBeNull();
  });
});

// O acervo público da vitrine (US86): a placa de imagem (US81) aponta para a biblioteca do curso pelo id do arquivo (32
// hex), que só abre para quem tem matrícula. O curso da plataforma, que o visitante vê sem conta, aponta também para o
// acervo público com `public:<nome>`, nos mesmos campos (`image` e `actionFile`): o registro de tipos e o editor não mudam.
// Quem pode usar o acervo: o curso da plataforma, sim; o da instituição, não; a camada da instituição sobre o curso da
// plataforma e a cópia dele (que guarda de onde veio, `copiedFrom`) mantêm as referências que vieram da plataforma, mas
// não acrescentam nem trocam nenhuma. TypeScript puro; a mesma
// regra está em php/PublicAssets.php, e os dois rodam os casos de cases/documents.json.

/** O prefixo da referência ao acervo público. */
export const PUBLIC_PREFIX = 'public:';

/** O nome de um arquivo do acervo: minúsculas, números e hífen (nunca uma barra ou um ponto). */
export const ASSET_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** O id de um arquivo da biblioteca do curso (US62). */
export const FILE_ID = /^[0-9a-f]{32}$/;

/** Os campos da placa que apontam para um arquivo, e o tipo de arquivo que cada um aceita. */
export const SIGN_FILE_FIELDS: Readonly<Record<string, readonly AssetKind[]>> = { image: ['image'], actionFile: ['image', 'pdf'] };

/** O tipo de um arquivo do acervo. */
export type AssetKind = 'image' | 'pdf';

/** Um arquivo do acervo, como está no manifesto. */
export interface PublicAsset {
  /** O nome que o documento guarda. */
  readonly name: string;
  /** O arquivo em showcase-assets/. */
  readonly file: string;
  /** O tipo. */
  readonly kind: AssetKind;
}

/** Quem publica o documento. */
export type PublishContext =
  | {
      /** O curso da plataforma (o build). */
      readonly kind: 'platform';
    }
  | {
      /** O curso ou a sede de uma instituição. */
      readonly kind: 'tenant';
    }
  | {
      /**
       * A camada da instituição sobre o curso da plataforma (`base` é o curso da plataforma, sem a camada), ou a cópia
       * dele (`base` é a versão copiada, a do `copiedFrom`).
       */
      readonly kind: 'overlay' | 'copy';
      /** O curso da plataforma de origem. */
      readonly base: unknown;
    };

/** Um problema, com o código (o mesmo nos dois validadores) e o caminho JSON Pointer do campo. */
export interface AssetProblem {
  /** O código. */
  readonly code: 'PUBLIC_ASSET_UNKNOWN' | 'PUBLIC_ASSET_KIND' | 'PUBLIC_ASSET_NOT_ALLOWED' | 'FILE_ID_INVALID';
  /** O caminho. */
  readonly path: string;
}

/** Uma referência de placa encontrada no documento. */
export interface SignRef {
  /** O lugar estável: os ids da fase, do prédio e da placa, e o campo (não muda se a camada acrescentar objetos). */
  readonly key: string;
  /** O caminho JSON Pointer. */
  readonly path: string;
  /** O campo. */
  readonly field: string;
  /** O valor. */
  readonly value: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * As referências a arquivo de todas as placas do documento, onde quer que estejam (as salas das fases e as da cidade).
 *
 * @param doc - O documento.
 * @returns As referências, na ordem do documento.
 */
export function signRefs(doc: unknown): SignRef[] {
  const out: SignRef[] = [];
  const walk = (node: unknown, path: string, ids: readonly string[]): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => walk(child, `${path}/${i}`, ids));
      return;
    }
    if (!isObject(node)) return;
    const own = typeof node.id === 'string' ? node.id : typeof node.buildingId === 'string' ? node.buildingId : null;
    const here = own === null ? ids : [...ids, own];
    if (node.kind === 'sign') {
      for (const field of Object.keys(SIGN_FILE_FIELDS)) {
        if (field in node) out.push({ key: `${here.join('/')}.${field}`, path: `${path}/${field}`, field, value: node[field] });
      }
    }
    for (const [k, v] of Object.entries(node)) if (typeof v === 'object' && v !== null) walk(v, `${path}/${k}`, here);
  };
  walk(doc, '', []);
  return out;
}

/**
 * Os problemas das referências a arquivo das placas, conforme quem publica. O resto do documento é com o validador de
 * sempre; aqui só a regra do acervo.
 *
 * @param doc - O documento (na camada, o curso já combinado com ela, como o servidor valida).
 * @param assets - O manifesto do acervo.
 * @param context - Quem publica.
 * @returns Os problemas, na ordem do documento.
 */
export function assetRefProblems(doc: unknown, assets: readonly PublicAsset[], context: PublishContext): AssetProblem[] {
  const byName = new Map(assets.map((a) => [a.name, a]));
  const inherited = context.kind === 'overlay' || context.kind === 'copy' ? new Set(signRefs(context.base).map((r) => `${r.key}=${String(r.value)}`)) : new Set<string>();
  const problems: AssetProblem[] = [];
  for (const ref of signRefs(doc)) {
    if (typeof ref.value !== 'string') continue; // o tipo do campo é com o validador de sempre
    if (!ref.value.startsWith(PUBLIC_PREFIX)) {
      if (!FILE_ID.test(ref.value)) problems.push({ code: 'FILE_ID_INVALID', path: ref.path });
      continue;
    }
    const allowed = context.kind === 'platform' || ((context.kind === 'overlay' || context.kind === 'copy') && inherited.has(`${ref.key}=${ref.value}`));
    if (!allowed) {
      problems.push({ code: 'PUBLIC_ASSET_NOT_ALLOWED', path: ref.path });
      continue;
    }
    const name = ref.value.slice(PUBLIC_PREFIX.length);
    const asset = ASSET_NAME.test(name) ? byName.get(name) : undefined;
    if (!asset) problems.push({ code: 'PUBLIC_ASSET_UNKNOWN', path: ref.path });
    else if (!SIGN_FILE_FIELDS[ref.field].includes(asset.kind)) problems.push({ code: 'PUBLIC_ASSET_KIND', path: ref.path });
  }
  return problems;
}

/**
 * O nome do acervo numa referência, ou null quando ela aponta para a biblioteca do curso.
 *
 * @param ref - O valor do campo.
 * @returns O nome, ou null.
 */
export const publicAssetName = (ref: string): string | null => (ref.startsWith(PUBLIC_PREFIX) && ASSET_NAME.test(ref.slice(PUBLIC_PREFIX.length)) ? ref.slice(PUBLIC_PREFIX.length) : null);

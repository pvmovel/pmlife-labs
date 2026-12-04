// A biblioteca da demo: os arquivos fictícios de src/Content/library.json com o endereço de cada um. As amostras são
// importadas pelo Vite (com hash no nome: o Cloudflare guarda estático por horas, e o nome muda a cada versão). As
// imagens enviadas no editor entram com um endereço blob: do próprio navegador (a demo não grava nada no servidor).
import libraryData from '../Content/library.json';
import { libraryOf, type Library, type LibraryFile, type LibraryKind } from '../Domain/Library';

/** Um arquivo da biblioteca com o endereço que a tela usa (a textura da placa ou a aba do PDF). */
export interface LibraryEntry extends LibraryFile {
  readonly url: string;
  /** Enviado nesta visita (blob:), com o tamanho em bytes. */
  readonly uploadedBytes?: number;
}

const ASSETS = import.meta.glob('../Content/samples/*', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

export const SAMPLE_FILES: readonly LibraryEntry[] = libraryData.files.map((f) => {
  const url = ASSETS[`../Content/samples/${f.file}`];
  if (!url) throw new Error(`library.json: a amostra ${f.file} não existe em src/Content/samples/`);
  return { id: f.id, kind: f.kind as LibraryKind, name: f.name, url, ...('width' in f ? { width: f.width, height: f.height } : {}) };
});

/** A biblioteca do domínio (só o que as regras precisam), a partir das entradas da tela. */
export const asLibrary = (entries: readonly LibraryEntry[]): Library => libraryOf(entries);

// Domain: a biblioteca de arquivos da instituição (no produto, a pasta com cota da US62). A placa aponta para uma
// imagem dela, e a ação "arquivo" para um PDF ou uma imagem dela. TypeScript puro.

export type LibraryKind = 'image' | 'pdf';

/** Um arquivo da biblioteca: o id (no produto, a chave de 32 hex), o tipo, o nome para mostrar e, na imagem, o tamanho. */
export interface LibraryFile {
  readonly id: string;
  readonly kind: LibraryKind;
  readonly name: string;
  /** Imagem: largura e altura em pixels (a placa usa a proporção). */
  readonly width?: number;
  readonly height?: number;
}

export type Library = ReadonlyMap<string, LibraryFile>;

export const libraryOf = (files: readonly LibraryFile[]): Library => new Map(files.map((f) => [f.id, f]));

/** A proporção altura/largura da imagem (1 quando não se sabe). */
export function aspectOf(file: LibraryFile | undefined): number {
  return file?.width && file.height ? file.height / file.width : 1;
}

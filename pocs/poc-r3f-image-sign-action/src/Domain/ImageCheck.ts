// Domain: o tipo da imagem da placa pelos primeiros bytes (a assinatura), nunca pela extensão nem pelo tipo que o
// navegador informa. A mesma regra do PHP (php/Signs/ImageSniffer.php), conferida pelos mesmos casos
// (cases/image-heads.json). Aqui ela só poupa o envio de um arquivo que o servidor vai recusar. TypeScript puro.

/** Os tipos de imagem aceitos na placa (decisão do Pablo, 2026-11-18): JPG, PNG, WebP e GIF (só o 1º quadro). */
export const SIGN_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export type SignImageType = (typeof SIGN_IMAGE_TYPES)[number];

/** Quantos bytes do começo bastam. */
export const IMAGE_HEAD_BYTES = 16;

/** O maior arquivo que o servidor aceita antes de regravar (no envio e no download pelo link). */
export const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

/** O lado maior da imagem regravada pelo servidor: cabe no orçamento de textura do celular. */
export const MAX_SIDE_PX = 1024;

const startsWith = (h: Uint8Array, at: number, values: readonly number[]): boolean => h.length >= at + values.length && values.every((v, i) => h[at + i] === v);
const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

/**
 * O tipo conferido pelo conteúdo, ou null (SVG, script, PDF, executável ou qualquer outro).
 *
 * @param head - Os primeiros bytes do arquivo.
 */
export function detectImageType(head: Uint8Array): SignImageType | null {
  if (startsWith(head, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(head, 0, ascii('GIF87a')) || startsWith(head, 0, ascii('GIF89a'))) return 'image/gif';
  if (startsWith(head, 0, ascii('RIFF')) && startsWith(head, 8, ascii('WEBP'))) return 'image/webp';
  return null;
}

export type ImageFileCheck = { readonly ok: true; readonly type: SignImageType } | { readonly ok: false; readonly reason: 'EMPTY_FILE' | 'FILE_TOO_LARGE' | 'TYPE_NOT_ALLOWED' };

/**
 * O que o navegador confere antes de enviar (o servidor confere de novo).
 *
 * @param size - O tamanho em bytes.
 * @param head - Os primeiros bytes.
 */
export function checkImageFile(size: number, head: Uint8Array): ImageFileCheck {
  if (size === 0) return { ok: false, reason: 'EMPTY_FILE' };
  if (size > MAX_SOURCE_BYTES) return { ok: false, reason: 'FILE_TOO_LARGE' };
  const type = detectImageType(head);
  return type === null ? { ok: false, reason: 'TYPE_NOT_ALLOWED' } : { ok: true, type };
}

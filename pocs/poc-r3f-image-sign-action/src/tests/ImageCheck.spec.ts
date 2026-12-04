// O tipo da imagem pelo conteúdo: os casos de cases/image-heads.json, os mesmos do PHP (ImageSniffer).
import { describe, expect, it } from 'vitest';
import { checkImageFile, detectImageType, MAX_SOURCE_BYTES } from '../Domain/ImageCheck';
import { hexBytes, loadCases } from './cases';

type Case = { name: string; hex: string; type: string | null };

describe('ImageCheck: JPG, PNG, WebP e GIF pela assinatura; SVG, script, PDF e executável recusados', () => {
  for (const c of loadCases<Case>('image-heads')) {
    it(`${c.name} -> ${c.type ?? 'recusado'}`, () => expect(detectImageType(hexBytes(c.hex))).toBe(c.type));
  }

  it('antes do envio: o vazio, o grande demais e o tipo falso param no navegador', () => {
    const png = hexBytes('89504e470d0a1a0a0000000d49484452');
    expect(checkImageFile(0, png)).toEqual({ ok: false, reason: 'EMPTY_FILE' });
    expect(checkImageFile(MAX_SOURCE_BYTES + 1, png)).toEqual({ ok: false, reason: 'FILE_TOO_LARGE' });
    expect(checkImageFile(100, hexBytes('3c73766720786d6c6e733d22'))).toEqual({ ok: false, reason: 'TYPE_NOT_ALLOWED' });
    expect(checkImageFile(100, png)).toEqual({ ok: true, type: 'image/png' });
  });
});

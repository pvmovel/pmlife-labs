import { describe, expect, it } from 'vitest';
import { flattenOutline } from '../Domain/Outline';
import { parseReaderOptions } from '../Domain/ReaderOptions';
import { resumeFrom } from '../Domain/Resume';

describe('as opções do autor no objeto PDF', () => {
  it('sem os campos opcionais: abre no slide e sem o botão de baixar (as decisões do Pablo)', () => {
    expect(parseReaderOptions({ file: 'apostila' })).toEqual({ options: { file: 'apostila', startMode: 'slide', allowDownload: false }, problems: [] });
  });

  it('o autor escolhe a rolagem e liga o baixar', () => {
    expect(parseReaderOptions({ file: 'f', startMode: 'scroll', allowDownload: true }).options).toEqual({ file: 'f', startMode: 'scroll', allowDownload: true });
  });

  it('cada campo errado vira um problema com o código e o caminho, e nenhuma opção sai', () => {
    expect(parseReaderOptions({ file: ' ', startMode: 'livro', allowDownload: 'sim' })).toEqual({
      options: null,
      problems: [
        { code: 'PDF_FILE_MISSING', path: '/file' },
        { code: 'PDF_START_MODE_INVALID', path: '/startMode' },
        { code: 'PDF_ALLOW_DOWNLOAD_INVALID', path: '/allowDownload' },
      ],
    });
    expect(parseReaderOptions(null).problems).toEqual([{ code: 'PDF_FILE_MISSING', path: '/file' }]);
  });
});

describe('onde o aluno parou', () => {
  it('volta à página e ao modo guardados', () => {
    expect(resumeFrom({ page: 7, mode: 'scroll' }, 12, 'slide')).toEqual({ page: 7, mode: 'scroll' });
  });

  it('sem nada guardado: a página 1, no modo que o autor escolheu', () => {
    expect(resumeFrom(null, 12, 'scroll')).toEqual({ page: 1, mode: 'scroll' });
  });

  it('o que não se lê mais é descartado: a página que sumiu numa versão nova do PDF e o modo desconhecido', () => {
    expect(resumeFrom({ page: 30, mode: 'slide' }, 12, 'scroll')).toEqual({ page: 1, mode: 'slide' });
    expect(resumeFrom({ page: 3, mode: 'livro' }, 12, 'scroll')).toEqual({ page: 3, mode: 'scroll' });
    expect(resumeFrom({ page: '3' }, 12, 'slide')).toEqual({ page: 1, mode: 'slide' });
    expect(resumeFrom('lixo', 12, 'slide')).toEqual({ page: 1, mode: 'slide' });
  });
});

describe('o índice', () => {
  it('achata a árvore com a profundidade e tira o marcador sem destino, sem título ou fora do PDF', () => {
    const tree = [
      { title: 'Capítulo 1', page: 1, children: [{ title: 'Seção 1.1', page: 2, children: [] }] },
      { title: 'Sem destino', page: null, children: [{ title: 'Filho com destino', page: 5, children: [] }] },
      { title: '   ', page: 3, children: [] },
      { title: 'Fora', page: 40, children: [] },
    ];
    expect(flattenOutline(tree, 12)).toEqual([
      { title: 'Capítulo 1', page: 1, depth: 0 },
      { title: 'Seção 1.1', page: 2, depth: 1 },
      { title: 'Filho com destino', page: 5, depth: 1 },
    ]);
  });
});

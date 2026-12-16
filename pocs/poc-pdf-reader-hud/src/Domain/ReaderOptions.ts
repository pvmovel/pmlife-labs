// Os campos que o autor põe no objeto PDF da sala (o tipo `pdf` da Etapa 2), validados como no documento do curso:
// cada problema com o código e o caminho. Decisões do Pablo (2026-12-16): o autor escolhe o modo inicial (o padrão é o
// slide) e liga, se quiser, o botão de baixar (o padrão é desligado).
import { READER_MODES, type ReaderMode } from './Reader';

export interface ReaderOptions {
  /** A referência ao arquivo (na Etapa 2, o id da biblioteca da instituição ou `public:<nome>` do acervo da vitrine). */
  file: string;
  startMode: ReaderMode;
  allowDownload: boolean;
}

export interface OptionsProblem {
  code: 'PDF_FILE_MISSING' | 'PDF_START_MODE_INVALID' | 'PDF_ALLOW_DOWNLOAD_INVALID';
  path: string;
}

export const DEFAULT_START_MODE: ReaderMode = 'slide';

export function parseReaderOptions(raw: unknown): { options: ReaderOptions | null; problems: OptionsProblem[] } {
  const obj = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const problems: OptionsProblem[] = [];
  if (typeof obj.file !== 'string' || obj.file.trim() === '') problems.push({ code: 'PDF_FILE_MISSING', path: '/file' });
  if (obj.startMode !== undefined && !READER_MODES.includes(obj.startMode as ReaderMode)) {
    problems.push({ code: 'PDF_START_MODE_INVALID', path: '/startMode' });
  }
  if (obj.allowDownload !== undefined && typeof obj.allowDownload !== 'boolean') {
    problems.push({ code: 'PDF_ALLOW_DOWNLOAD_INVALID', path: '/allowDownload' });
  }
  if (problems.length > 0) return { options: null, problems };
  return {
    options: {
      file: obj.file as string,
      startMode: (obj.startMode as ReaderMode | undefined) ?? DEFAULT_START_MODE,
      allowDownload: (obj.allowDownload as boolean | undefined) ?? false,
    },
    problems,
  };
}

// O ponto de corte do bundle: o leitor e o pdf.js só são importados quando o aluno abre um PDF (o `import()` dinâmico
// vira um chunk à parte no build). Até lá, nenhum byte do pdf.js é baixado. Quem abre primeiro espera a carga, com o
// aviso de "Abrindo o leitor…"; as próximas aberturas já têm o chunk no cache.
import { lazy, Suspense } from 'react';
import type { ReaderOptions } from '../../Domain/ReaderOptions';
import { useI18n } from '../i18n/I18n';
import type { KeyValue } from '../storage';
import { Modal } from './Modal';

/** Avisa a página quando o chunk do leitor chegou (a demo mostra isso, e o e2e confere pela rede). */
export const readerChunk = {
  loaded: false,
  listeners: new Set<() => void>(),
  /** Assina o aviso; devolve a função que cancela a assinatura. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  },
};

const LazyReader = lazy(async () => {
  const [{ default: PdfReader }, { pdfjsSource }] = await Promise.all([import('./PdfReader'), import('../pdf/pdfjsSource')]);
  readerChunk.loaded = true;
  readerChunk.listeners.forEach((listener) => listener());
  return {
    default: (props: Omit<Parameters<typeof PdfReader>[0], 'source'>) => <PdfReader {...props} source={pdfjsSource} />,
  };
});

export interface OpenPdf {
  title: string;
  url: string;
  options: ReaderOptions;
}

export function PdfReaderLoader({ pdf, storage, onClose }: { pdf: OpenPdf; storage: KeyValue; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Suspense
      fallback={
        <Modal title={pdf.title} onClose={onClose} className="reader">
          <p data-testid="reader-chunk-loading" className="viewer-loading" data-autofocus tabIndex={-1}>
            {t('reader.loadingChunk')}
          </p>
        </Modal>
      }
    >
      <LazyReader title={pdf.title} url={pdf.url} options={pdf.options} storage={storage} onClose={onClose} />
    </Suspense>
  );
}

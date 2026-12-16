// A página da demo: uma "sala" simulada com dois objetos PDF, como o autor os poria no editor do mundo (o tipo `pdf` da
// Etapa 2): os slides, que abrem no modo slide, e a apostila, que abre na rolagem. A chave "Permitir baixar" faz o papel
// do campo do autor. O pdf.js só é baixado quando um dos dois é aberto (o status mostra).
import { useEffect, useRef, useState } from 'react';
import { parseReaderOptions, type ReaderOptions } from '../Domain/ReaderOptions';
import apostilaUrl from '../Content/pdfs/apostila-ficticia.pdf?url';
import slidesUrl from '../Content/pdfs/slides-ficticios.pdf?url';
import { PdfReaderLoader, readerChunk, type OpenPdf } from './HUD/PdfReaderLoader';
import { useI18n } from './i18n/I18n';
import { clearResume, type KeyValue } from './storage';

interface RoomObject {
  id: 'slides' | 'apostila';
  url: string;
  startMode: 'slide' | 'scroll';
}

const OBJECTS: readonly RoomObject[] = [
  { id: 'slides', url: slidesUrl, startMode: 'slide' },
  { id: 'apostila', url: apostilaUrl, startMode: 'scroll' },
];

export function App({ storage = window.localStorage }: { storage?: KeyValue }) {
  const { t, language, setLanguage } = useI18n();
  const [allowDownload, setAllowDownload] = useState(false);
  const [open, setOpen] = useState<OpenPdf | null>(null);
  const [chunkLoaded, setChunkLoaded] = useState(readerChunk.loaded);
  const [notice, setNotice] = useState('');
  const opener = useRef<HTMLButtonElement | null>(null);

  // O aviso chega no momento em que o chunk do leitor (e o pdf.js) termina de baixar.
  useEffect(() => readerChunk.subscribe(() => setChunkLoaded(true)), []);

  const openObject = (obj: RoomObject, button: HTMLButtonElement) => {
    // O que o autor gravou no objeto passa pelo mesmo validador da Etapa 2 (os padrões: slide e sem baixar).
    const { options } = parseReaderOptions({ file: obj.id, startMode: obj.startMode, allowDownload });
    opener.current = button;
    setNotice('');
    setOpen({ title: t(`objects.${obj.id}.title`), url: obj.url, options: options as ReaderOptions });
  };

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1>{t('page.title')}</h1>
          <p className="muted">{t('page.subtitle')}</p>
        </div>
        <button type="button" className="ghost" onClick={() => setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR')}>
          {t('page.language')}
        </button>
      </header>

      <section className="room" aria-labelledby="room-title">
        <h2 id="room-title">{t('room.title')}</h2>
        <p className="muted">{t('room.intro')}</p>
        <ul className="objects">
          {OBJECTS.map((obj) => (
            <li key={obj.id} className="object">
              <h3>{t(`objects.${obj.id}.title`)}</h3>
              <p className="muted">{t(`objects.${obj.id}.description`)}</p>
              <p className="tag">{t('room.startMode', { mode: t(`reader.modes.${obj.startMode}`) })}</p>
              <button type="button" data-testid={`open-${obj.id}`} onClick={(e) => openObject(obj, e.currentTarget)}>
                {t('room.open')}
              </button>
            </li>
          ))}
        </ul>
        <label className="toggle">
          <input type="checkbox" data-testid="allow-download" checked={allowDownload} onChange={(e) => setAllowDownload(e.target.checked)} />
          <span>{t('room.allowDownload')}</span>
        </label>
        <p className="muted small">{t('room.allowDownloadHint')}</p>
      </section>

      <section className="status" aria-labelledby="status-title">
        <h2 id="status-title">{t('status.title')}</h2>
        <p data-testid="pdfjs-status" data-loaded={chunkLoaded ? 'true' : 'false'}>
          {t(chunkLoaded ? 'status.loaded' : 'status.notLoaded')}
        </p>
        <button
          type="button"
          className="ghost"
          data-testid="reset"
          onClick={() => {
            clearResume(storage, OBJECTS.map((o) => o.id));
            setNotice(t('status.resetDone'));
          }}
        >
          {t('status.reset')}
        </button>
        <p role="status" className="muted small">
          {notice}
        </p>
      </section>

      {open && (
        <PdfReaderLoader
          pdf={open}
          storage={storage}
          onClose={() => {
            setOpen(null);
            opener.current?.focus();
          }}
        />
      )}
    </main>
  );
}

// O adaptador do pdf.js (Apache-2.0). Ele só é importado pelo leitor, que é carregado sob demanda: o pdf.js não entra
// no bundle inicial nem é baixado antes de o aluno abrir um PDF.
// - O build "legacy" do pdf.js (decisão do Pablo, 2026-12-16): o build padrão exige os navegadores mais recentes
//   (usa `Uint8Array.prototype.toHex`, do Chrome 140, e não abriu no Chrome 139); o legacy atende Chrome e Edge 125+,
//   Firefox ESR e Safari 18+, por uns 43 KB gzip a mais, baixados só na primeira abertura.
// - O worker é importado pelo código (`?url`) e sai com hash no nome, do próprio site (nunca por CDN).
// - As fontes padrão, os CMaps, os perfis ICC e os decodificadores WASM o pdf.js busca por pasta; o plugin do
//   vite.config.ts os publica em `pdfjs-<versão>/`, um nome que muda a cada versão do pdf.js (a regra de cache vale:
//   o Cloudflare guarda estático por 4h, e a versão nova nasce noutra pasta).
import { getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { OutlineNode } from '../../Domain/Outline';
import type { PdfDocument, PdfPage, PdfSource } from './PdfSource';

GlobalWorkerOptions.workerSrc = workerUrl;

const assetsDir = (sub: string) => new URL(`${__PDFJS_ASSETS__}/${sub}/`, document.baseURI).href;

type RawOutline = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>;

async function resolveOutline(doc: PDFDocumentProxy, items: RawOutline | null): Promise<OutlineNode[]> {
  if (!items) return [];
  return Promise.all(
    items.map(async (item) => {
      let page: number | null = null;
      try {
        const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
        const ref = dest?.[0];
        if (ref && typeof ref === 'object') page = (await doc.getPageIndex(ref)) + 1;
        else if (Number.isInteger(ref)) page = (ref as number) + 1;
      } catch {
        page = null; // destino quebrado: o marcador sai do índice
      }
      return { title: item.title, page, children: await resolveOutline(doc, item.items) };
    }),
  );
}

function wrapPage(page: PDFPageProxy): PdfPage {
  const base = page.getViewport({ scale: 1 });
  let task: RenderTask | null = null;
  let text: TextLayer | null = null;
  return {
    width: base.width,
    height: base.height,
    async render(canvas, scale) {
      task?.cancel();
      const ratio = Math.min(window.devicePixelRatio || 1, 2); // nítido sem estourar a memória do celular
      const viewport = page.getViewport({ scale: scale * ratio });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
      canvas.style.height = `${Math.floor(viewport.height / ratio)}px`;
      task = page.render({ canvas, viewport });
      try {
        await task.promise;
      } catch (e) {
        if ((e as Error).name !== 'RenderingCancelledException') throw e;
      }
    },
    async renderText(container, scale) {
      text?.cancel();
      container.replaceChildren();
      const viewport = page.getViewport({ scale });
      container.style.setProperty('--total-scale-factor', String(scale));
      text = new TextLayer({ textContentSource: page.streamTextContent(), container, viewport });
      try {
        await text.render();
      } catch (e) {
        if ((e as Error).name !== 'AbortException') throw e;
      }
    },
    release() {
      task?.cancel();
      text?.cancel();
      page.cleanup();
    },
  };
}

export const pdfjsSource: PdfSource = async (url) => {
  const task = getDocument({
    url,
    cMapUrl: assetsDir('cmaps'),
    standardFontDataUrl: assetsDir('standard_fonts'),
    wasmUrl: assetsDir('wasm'),
    iccUrl: assetsDir('iccs'),
  });
  const doc = await task.promise;
  const result: PdfDocument = {
    pageCount: doc.numPages,
    outline: async () => resolveOutline(doc, await doc.getOutline()),
    page: async (n) => wrapPage(await doc.getPage(n)),
    destroy: () => void task.destroy(),
  };
  return result;
};

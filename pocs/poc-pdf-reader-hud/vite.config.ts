// O pdf.js busca as fontes padrão, os CMaps, os perfis ICC e os decodificadores WASM por pasta (não dá para pôr hash
// arquivo a arquivo). O plugin abaixo os publica em `pdfjs-<versão>/`: a pasta muda de nome a cada versão do pdf.js,
// então o cache longo do Cloudflare nunca serve a versão antiga (regra de cache do pmlife). No `vite dev`, a mesma pasta
// é servida direto do node_modules.
import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

const PDFJS_ROOT = join(import.meta.dirname, 'node_modules/pdfjs-dist');
const PDFJS_VERSION = (JSON.parse(readFileSync(join(PDFJS_ROOT, 'package.json'), 'utf8')) as { version: string }).version;
export const PDFJS_ASSETS = `pdfjs-${PDFJS_VERSION}`;
const DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];

function pdfjsAssets(): Plugin {
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const prefix = `/${PDFJS_ASSETS}/`;
        if (!req.url?.startsWith(prefix)) return next();
        const [dir, file] = req.url.slice(prefix.length).split('?')[0].split('/');
        if (!DIRS.includes(dir) || !file || file.includes('..')) return next();
        createReadStream(join(PDFJS_ROOT, dir, file)).on('error', () => next()).pipe(res);
      });
    },
    generateBundle() {
      for (const dir of DIRS) {
        for (const file of readdirSync(join(PDFJS_ROOT, dir))) {
          const path = join(PDFJS_ROOT, dir, file);
          if (statSync(path).isFile()) this.emitFile({ type: 'asset', fileName: `${PDFJS_ASSETS}/${dir}/${file}`, source: readFileSync(path) });
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), pdfjsAssets()],
  base: './',
  define: { __PDFJS_ASSETS__: JSON.stringify(PDFJS_ASSETS) },
  // O worker do pdf.js passa de 500 KB (387 KB gzip) e é esperado: ele só é baixado quando o aluno abre um PDF.
  build: { chunkSizeWarningLimit: 1500 },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
    include: ['src/**/*.spec.{ts,tsx}'],
  },
});

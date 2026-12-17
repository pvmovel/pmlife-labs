// O Pyodide carrega o `pyodide.asm.mjs`, o `.wasm`, a biblioteca padrão e o lockfile por pasta (não dá para pôr hash
// arquivo a arquivo). O plugin abaixo os publica em `assets/pyodide-<versão>/`: a pasta muda de nome a cada versão e fica
// sob `assets/`, onde o cache é longo e imutável (regra de cache do pmlife). Nada do Pyodide entra no bundle: o worker
// importa o `pyodide.mjs` da própria pasta. No `vite dev`, a mesma pasta é servida direto do node_modules.
import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

const PYODIDE_ROOT = join(import.meta.dirname, 'node_modules/pyodide');
const PYODIDE_VERSION = (JSON.parse(readFileSync(join(PYODIDE_ROOT, 'package.json'), 'utf8')) as { version: string }).version;
export const PYODIDE_ASSETS = `assets/pyodide-${PYODIDE_VERSION}`;
const PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
/** O que o aluno baixa na primeira vez (gzip, como o Cloudflare entrega): vai no aviso que pede a confirmação. */
const PYODIDE_GZIP_BYTES = PYODIDE_FILES.reduce((sum, f) => sum + gzipSync(readFileSync(join(PYODIDE_ROOT, f))).length, 0);
const MIME: Record<string, string> = { mjs: 'text/javascript', wasm: 'application/wasm', zip: 'application/zip', json: 'application/json' };

function pyodideAssets(): Plugin {
  return {
    name: 'pyodide-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const prefix = `/${PYODIDE_ASSETS}/`;
        if (!req.url?.startsWith(prefix)) return next();
        const file = req.url.slice(prefix.length).split('?')[0];
        if (!PYODIDE_FILES.includes(file)) return next();
        res.setHeader('Content-Type', MIME[file.split('.').pop() ?? ''] ?? 'application/octet-stream');
        createReadStream(join(PYODIDE_ROOT, file)).on('error', () => next()).pipe(res);
      });
    },
    generateBundle() {
      for (const file of PYODIDE_FILES) {
        this.emitFile({ type: 'asset', fileName: `${PYODIDE_ASSETS}/${file}`, source: readFileSync(join(PYODIDE_ROOT, file)) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), pyodideAssets()],
  base: './',
  define: {
    __PYODIDE_ASSETS__: JSON.stringify(PYODIDE_ASSETS),
    __PYODIDE_GZIP_BYTES__: String(PYODIDE_GZIP_BYTES),
  },
  // O pacote do SQLite carrega o sqlite3.wasm por new URL(..., import.meta.url): o pré-bundle do Vite quebraria o caminho.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
    include: ['src/**/*.spec.{ts,tsx}'],
  },
});

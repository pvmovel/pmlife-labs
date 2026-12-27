import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// No `yarn dev`, a API vem do PHP embutido (php -S 127.0.0.1:8080 -t public): a página pede ../public/api/.
export default defineConfig({
  plugins: [react()],
  base: './',
  // O chunk da cena (three.js, ~1 MB; ~290 KB com gzip) é carregado sob demanda pelo React.lazy: o aviso de 500 KB não se aplica.
  build: { chunkSizeWarningLimit: 1200 },
  server: { proxy: { '/public': { target: 'http://127.0.0.1:8080', rewrite: (path) => path.replace(/^\/public/, '') } } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
    include: ['src/**/*.spec.{ts,tsx}'],
  },
});

import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  // public/ é a pasta do PHP (status.php), não arquivos do front: não vai para o dist/.
  publicDir: false,
  // O chunk da cena (three.js, ~1 MB; ~290 KB com gzip) é carregado sob demanda pelo React.lazy: o aviso de 500 KB não se aplica.
  // Nada vira data: no bundle: o PDF abre em outra aba (o navegador recusa abrir data: como página) e cada imagem é um
  // arquivo com hash, que a placa carrega só quando a sala abre.
  build: { chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
    include: ['src/**/*.spec.{ts,tsx}'],
  },
});

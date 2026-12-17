import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  // Os personagens (GLB e paletas) vêm da PoC da US65, na pasta vizinha, sem cópia: o dev server precisa ler de lá.
  server: { fs: { allow: ['..'] } },
  // O chunk do renderizador de miniaturas (three.js, ~600 KB; ~150 KB com gzip) é carregado sob demanda.
  build: { chunkSizeWarningLimit: 900 },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
    include: ['src/**/*.spec.{ts,tsx}'],
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  publicDir: false,
  // Nada vira data: no bundle: o PDF abre em outra aba (o navegador recusa abrir data: como página), e cada imagem é um
  // arquivo com hash, que o Cloudflare pode guardar à vontade (o nome muda a cada versão).
  build: { assetsInlineLimit: 0 },
  test: { include: ['src/**/*.spec.ts'] },
});

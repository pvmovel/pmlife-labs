// Prova no Chrome headless (WebGL por software), com o build de verdade e teclas e toques reais, os cenários da US91:
//   1. as 44 miniaturas saem de UM renderizador só (um contexto WebGL na página inteira), nenhuma em branco, e a GPU
//      termina sem nenhuma malha (só as paletas dos pacotes); o tempo, o peso baixado e o das imagens são medidos;
//   2. pelo teclado: o Tab chega à caixa do pacote, o Espaço tira o pacote, o Enter salva, a confirmação conta quem perde
//      o personagem, e a aluna desliberada aparece com o padrão e o aviso; a lista volta ao recarregar;
//   3. o servidor recusa a lista vazia e o padrão fora da lista;
//   4. no celular emulado: o toque marca, e nada passa da largura;
//   5. todo GLB e toda paleta baixados têm hash no nome, e nenhum pedido sai para fora.
// E mede o bundle inicial e o chunk do renderizador (gzip).
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4198;
const URL_ = `http://localhost:${PORT}/`;
const STORAGE_KEY = 'pmlife-labs:avatar-settings';
const SHOTS = process.env.E2E_SHOTS ? '.e2e-shots' : null;

const chrome =
  process.env.CHROME_PATH ??
  ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
if (!chrome) {
  console.error('ERRO: Chrome/Chromium não encontrado (defina CHROME_PATH).');
  process.exit(1);
}

let failed = false;
const check = (ok, msg, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${msg}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed = true;
};
let current = 'início';
const step = (name) => {
  current = name;
};
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

await build({ logLevel: 'warn', base: '/', build: { outDir: OUT, emptyOutDir: true } });
const server = await preview({ logLevel: 'warn', build: { outDir: OUT }, preview: { port: PORT, strictPort: true } });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// O peso dos scripts: o que a página baixa ao abrir e o chunk do three.js, que só vem para desenhar as miniaturas.
const js = readdirSync(`${OUT}/assets`).filter((f) => f.endsWith('.js'));
const gz = (f) => gzipSync(readFileSync(`${OUT}/assets/${f}`)).length;
const entry = /assets\/(index-[^"]+\.js)/.exec(readFileSync(`${OUT}/index.html`, 'utf8'))?.[1];
const rendererChunk = js.find((f) => f.startsWith('ThumbnailRenderer-'));
check(!!entry && !!rendererChunk, 'o renderizador de miniaturas é um chunk separado, carregado sob demanda', `${entry} + ${rendererChunk}`);
const entryGz = entry ? gz(entry) : 0;
const rendererGz = rendererChunk ? gz(rendererChunk) : 0;
check(entryGz < 120 * 1024, 'o bundle inicial (sem o three.js) fica abaixo de 120 KB com gzip', kb(entryGz));
console.log(`📏 chunk do renderizador (three.js + GLTFLoader + Meshopt): ${kb(rendererGz)} com gzip`);

let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const foreign = new Set();
  const assets = new Set();
  const open = async (opts = {}) => {
    const page = await browser.newPage();
    if (opts.mobile) await page.emulate({ viewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile' });
    else await page.setViewport({ width: 1280, height: 900 });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    // Conta os contextos WebGL criados (o renderizador único: deve ser 1).
    await page.evaluateOnNewDocument(() => {
      window.__glContexts = 0;
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        if (/webgl/.test(String(type))) window.__glContexts++;
        return get.call(this, type, ...rest);
      };
    });
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (/\.(glb|png)$/.test(url.pathname)) assets.add(url.pathname);
      if (url.host === `localhost:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      foreign.add(url.host);
      return r.abort();
    });
    await page.goto(URL_, { waitUntil: 'load' });
    return page;
  };
  const text = (page, sel) => page.$eval(sel, (el) => el.textContent.trim());

  // 1. As miniaturas.
  step('miniaturas');
  const page = await open();
  await page.evaluate((k) => localStorage.removeItem(k), STORAGE_KEY);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__thumbs?.done === 44, { timeout: 240000, polling: 250 });
  const stats = await page.evaluate(() => window.__thumbs);
  const contexts = await page.evaluate(() => window.__glContexts);
  check(contexts === 1, 'as 44 miniaturas saem de um contexto WebGL só', `${contexts} contexto(s)`);
  check(stats.memory.geometries === 0, 'no fim, nenhuma malha fica na GPU (cada personagem é descartado depois da foto)', `${stats.memory.geometries} malhas`);
  check(stats.memory.textures <= 12, 'na GPU ficam só as paletas dos pacotes', `${stats.memory.textures} texturas`);
  // Nenhuma em branco: cada imagem tem pixels opacos suficientes, e as imagens são diferentes entre si.
  const pixels = await page.evaluate(async () => {
    const out = [];
    for (const img of document.querySelectorAll('img[data-testid^="thumb-"]')) {
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let opaque = 0;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] <= 200) continue;
        opaque++;
        sum += d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7;
      }
      out.push({ id: img.dataset.testid, w: img.naturalWidth, opaque: opaque / (c.width * c.height), sum });
    }
    return out;
  });
  const blank = pixels.filter((p) => p.opaque < 0.04);
  check(pixels.length === 44 && pixels.every((p) => p.w === 128), 'a grade mostra as 44 miniaturas de 128 px', `${pixels.length}`);
  check(blank.length === 0, 'nenhuma miniatura em branco (o personagem ocupa a imagem)', blank.map((p) => p.id).join(', ') || `menor ocupação ${Math.round(Math.min(...pixels.map((p) => p.opaque)) * 100)}%`);
  check(new Set(pixels.map((p) => `${p.opaque.toFixed(3)}:${p.sum}`)).size >= 40, 'as miniaturas são de personagens diferentes', `${new Set(pixels.map((p) => p.sum)).size} distintas`);
  const per = Object.values(stats.perModel).sort((a, b) => a - b);
  console.log(`📏 44 miniaturas em ${stats.ms} ms (a primeira em ${stats.first} ms, com o chunk; cada uma: mediana ${per[22]} ms, máx. ${per.at(-1)} ms) no WebGL por software`);
  console.log(`📏 baixado para desenhar: ${kb(stats.downloaded)} (44 GLB + paletas de 256 px) · as 44 imagens prontas (WebP): ${kb(stats.thumbBytes)}`);
  const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
  if (heap) console.log(`📏 memória JS da página com as 44 miniaturas: ${(heap / 1024 / 1024).toFixed(1)} MB`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/grade.png`, fullPage: true });

  // 2. Pelo teclado.
  step('teclado');
  await page.focus('[data-testid="language"]');
  await page.keyboard.press('Tab');
  check(await page.evaluate(() => document.activeElement?.dataset.testid === 'pack-box-kenney'), 'o Tab chega à caixa do primeiro pacote');
  await page.focus('[data-testid="pack-box-vuena"]');
  await page.keyboard.press('Space');
  check((await text(page, '[data-testid="summary"]')).startsWith('36 de 44'), 'o Espaço na caixa do pacote tira os 8 personagens dele');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="confirm"]');
  const body = await text(page, '#confirm-body');
  check(body.includes('1 aluno(s)') && body.includes('Carla'), 'o Enter salva e a confirmação conta quem perde o personagem', body.slice(0, 90));
  check(await page.evaluate(() => document.activeElement?.dataset.testid === 'confirm-cancel'), 'a confirmação abre com o foco no Voltar');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('[data-testid="confirm"]'));
  check((await text(page, '[data-testid="notice-Carla"]')).includes('Princess'), 'a aluna desliberada vê o aviso ao entrar');
  check((await text(page, '[data-testid="sees-Carla"]')) === 'Female B', 'e aparece com o padrão da instituição');
  await page.focus('[data-testid="default-kenney:female-b"]');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="confirm"]', { hidden: true });
  check((await text(page, '[data-testid="status"]')).includes('padrão Female A'), 'as setas trocam o padrão e o Enter salva sem confirmação (ninguém perde o personagem)');
  check((await text(page, '[data-testid="sees-Carla"]')) === 'Female A', 'a aluna desliberada acompanha o padrão novo');
  await page.reload({ waitUntil: 'load' });
  check((await text(page, '[data-testid="summary"]')).startsWith('36 de 44 personagens liberados · padrão: Female A'), 'a lista salva volta ao recarregar');

  // 3. O servidor.
  step('servidor');
  await page.click('[data-testid="server-empty"]');
  check((await text(page, '[data-testid="status"]')).includes('a lista não pode ficar vazia'), 'o servidor recusa a lista vazia');
  await page.click('[data-testid="server-outside"]');
  check((await text(page, '[data-testid="status"]')).includes('o padrão precisa estar entre os liberados'), 'o servidor recusa o padrão fora da lista');
  check((await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).enabled.length, STORAGE_KEY)) === 36, 'e não grava nada');
  await page.close();

  // 4. No celular.
  step('celular');
  const phone = await open({ mobile: true });
  await phone.evaluate((k) => localStorage.removeItem(k), STORAGE_KEY);
  await phone.reload({ waitUntil: 'load' });
  await phone.waitForSelector('[data-testid="enable-gobkit:cashier"]');
  await phone.$eval('[data-testid="enable-gobkit:cashier"]', (el) => el.scrollIntoView({ block: 'center' }));
  await phone.tap('[data-testid="enable-gobkit:cashier"]');
  check((await text(phone, '[data-testid="summary"]')).startsWith('43 de 44'), 'no celular, o toque tira um personagem');
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 0, 'no celular, nada passa da largura da tela', `${overflow}px`);
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/celular.png` });
  await phone.close();

  // 5. Cache e rede.
  step('cache');
  const unhashed = [...assets].filter((p) => !/-[A-Za-z0-9_-]{8}\.(glb|png)$/.test(p));
  check(assets.size > 0 && unhashed.length === 0, 'todo GLB e toda paleta baixados têm hash no nome', unhashed.join(', ') || `${assets.size} arquivos`);
  check(foreign.size === 0, 'nenhum pedido para fora', [...foreign].join(', '));
  check(errors.length === 0, 'nenhum erro na página', errors.slice(0, 3).join(' | '));
} catch (e) {
  check(false, `o e2e parou no passo "${current}"`, e.message);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(failed ? 1 : 0);

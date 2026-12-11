// Prova no Chrome headless (WebGL por software), com teclas e toques reais e o build de verdade, os cenários da US90:
//   1. cidade de antes ganha o padrão: as 4 cidades, sem campo de textura, desenham grama, asfalto, calçada de concreto e
//      a fachada de concreto (lido do grafo do three.js), dentro do orçamento de draw calls da US56, com o peso medido;
//   2. quadra com textura (B) e prédio com fachada própria (X), só naquela quadra e naquele prédio;
//   3. a cor lisa por escolha (G até "lisa"): o chão sem textura e a grade de antes;
//   4. textura desconhecida recusada (P): o aviso aponta o campo, e a cena não muda; 0 volta ao padrão;
//      o mostruário (Y): cada prédio com uma fachada diferente, sem draw call a mais, e de novo as próximas;
//   5. Q troca para 256 px; no celular emulado, as texturas já abrem em 256 px, e nada passa da largura da tela;
//   6. toda textura baixada tem hash no nome (o cache do Cloudflare não segura versão velha).
// E nenhum erro nem requisição externa. No WebGL por software, a cena com textura roda a poucos quadros por segundo: as
// esperas são longas de propósito, e o passo em andamento aparece se uma delas estourar.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4197;
const URL_ = `http://localhost:${PORT}/`;
/** Pasta para as capturas de tela (só com E2E_SHOTS=1; servem para conferir o 3D a olho). */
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let current = 'início';
const step = (name) => {
  current = name;
};

await build({ logLevel: 'warn', base: '/', build: { outDir: OUT, emptyOutDir: true } });
const server = await preview({ logLevel: 'warn', build: { outDir: OUT }, preview: { port: PORT, strictPort: true } });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const foreign = new Set();
  const webp = new Set();
  const watch = async (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.pathname.endsWith('.webp')) webp.add(url.pathname);
      if (url.host === `localhost:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      foreign.add(url.host);
      return r.abort();
    });
  };
  const text = (page, sel) => page.$eval(sel, (el) => el.textContent);
  const ready = async (page) => {
    await page.waitForSelector('[data-testid="campus-canvas"] canvas', { timeout: 120000 });
    await page.waitForFunction(() => (window.__frames ?? 0) > 5, { timeout: 120000 });
    await page.$eval('[data-testid="scene"]', (el) => el.scrollIntoView({ block: 'center' }));
  };
  /** Vira o avatar para o ponto (x, z) do chão, segurando A ou D, e anda (W) até o prédio entrar no alcance. */
  const walkTo = async (page, x, z, label) => {
    const diff = () =>
      page.evaluate(
        (tx, tz) => {
          const a = window.__avatar;
          const d = Math.atan2(tx - a.x, tz - a.z) - a.heading;
          return Math.atan2(Math.sin(d), Math.cos(d));
        },
        x,
        z,
      );
    const d0 = await diff();
    if (Math.abs(d0) > 0.04) {
      const k = d0 > 0 ? 'KeyA' : 'KeyD';
      await page.keyboard.down(k);
      try {
        await page.waitForFunction(
          (tx, tz, sign) => {
            const a = window.__avatar;
            const d = Math.atan2(tx - a.x, tz - a.z) - a.heading;
            return Math.sign(Math.atan2(Math.sin(d), Math.cos(d))) !== sign || Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < 0.04;
          },
          { timeout: 15000, polling: 'raf' },
          x,
          z,
          Math.sign(d0),
        );
      } finally {
        await page.keyboard.up(k);
      }
    }
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction((l) => document.querySelector('[data-testid="nearby"]')?.textContent.startsWith(l), { timeout: 120000, polling: 50 }, label);
    } finally {
      await page.keyboard.up('KeyW');
    }
    await sleep(300);
  };

  /** Espera a cena estabilizar (e as texturas chegarem) e devolve o que ela desenhou. */
  const drawn = async (page) => {
    step(`medir a cena (${current})`);
    const f0 = await page.evaluate(() => window.__frames ?? 0);
    await page.waitForFunction((f) => (window.__frames ?? 0) > f + 12, { timeout: 120000, polling: 50 }, f0);
    await sleep(800);
    return page.evaluate(() => ({ calls: window.__drawCalls, surfaces: window.__drawnSurfaces, textures: window.__textures }));
  };
  /** Espera a textura do chão ser a pedida (as texturas chegam depois da cena). */
  const groundIs = (page, id) => step(`esperar o chão ${id}`) ?? page.waitForFunction((g) => window.__drawnSurfaces?.ground === g, { timeout: 120000, polling: 100 }, id);
  const choose = async (page, digit, id) => {
    step(`trocar para ${id}`);
    await page.keyboard.press(`Digit${digit}`);
    await page.waitForFunction((l) => document.querySelector('[data-testid="scene"]')?.dataset.layout === l, { timeout: 5000 }, id);
    await page.waitForSelector('[data-testid="campus-canvas"] canvas', { timeout: 120000 });
  };
  const allFacades = (d, id) => Object.values(d.surfaces.facades).every((f) => f === id);
  const kb = (bytes) => Math.round(bytes / 1024);

  // ---------------------------------------------------------------- computador
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1100, height: 900 });
  await page.goto(URL_);
  await ready(page);

  // 1. Cidade de antes ganha o padrão, nas 4 cidades.
  const layouts = [
    ['1', 'none', false],
    ['2', 'grid3', true],
    ['3', 'grid5', true],
    ['4', 'radial', true],
  ];
  const table = [];
  for (const [digit, id, streets] of layouts) {
    await choose(page, digit, id);
    await groundIs(page, 'grama');
    step(`esperar as fachadas de ${id}`);
    await page.waitForFunction(() => Object.values(window.__drawnSurfaces?.facades ?? { a: 'liso' }).every((f) => f === 'concreto'), { timeout: 120000, polling: 100 });
    if (streets) await page.waitForFunction(() => window.__drawnSurfaces?.streets === 'asfalto' && window.__drawnSurfaces?.sidewalks === 'calcada-de-concreto', { timeout: 120000, polling: 100 });
    const d = await drawn(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-${id}-padrao.png` });
    const weight = await text(page, '[data-testid="weight"]');
    table.push({ cidade: id, 'draw calls': d.calls, chão: d.surfaces.ground, ruas: d.surfaces.streets, calçadas: d.surfaces.sidewalks, fachadas: [...new Set(Object.values(d.surfaces.facades))].join(','), 'na GPU (MB)': (d.textures.gpuBytes / 1048576).toFixed(1) });
    check(
      d.surfaces.ground === 'grama' && allFacades(d, 'concreto') && (!streets || (d.surfaces.streets === 'asfalto' && d.surfaces.sidewalks === 'calcada-de-concreto')) && !d.surfaces.grid && d.calls <= 100,
      `Gherkin "cidade de antes ganha o padrão" (${id}): sem campo de textura, desenha o padrão em ${d.calls} draw calls (orçamento 100)`,
      weight,
    );
  }
  console.table(table);
  const all = await page.evaluate(() => window.__textures);
  const downloaded = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.webp')).reduce((s, e) => s + e.encodedBodySize, 0));
  check(all.count === 4 && downloaded < 200 * 1024, `o padrão inteiro (4 texturas de 512 px) pesa ${kb(downloaded)} KB baixados e ${(all.gpuBytes / 1048576).toFixed(1)} MB na GPU`, all.files.join(', '));

  // 2. Quadra com textura e prédio com fachada própria, na grade 3×3.
  await choose(page, '2', 'grid3');
  await ready(page);
  await groundIs(page, 'grama');
  const plain = await drawn(page);
  await page.keyboard.press('KeyB'); // grama, a mesma do chão
  await page.keyboard.press('KeyB'); // terra
  await page.waitForFunction(() => window.__drawnSurfaces?.blocks.includes('terra=terra'), { timeout: 120000, polling: 100 });
  const block = await drawn(page);
  check(block.surfaces.ground === 'grama' && block.surfaces.blocks.join() === 'terra=terra' && block.calls === plain.calls + 1, 'Gherkin "quadra com textura": B pinta a quadra mais perto de terra, o resto continua grama, e custa 1 draw call', `${plain.calls} ➔ ${block.calls}; ${await text(page, '[data-testid="game-said"]')}`);
  await walkTo(page, -3.75, 3.75, 'Ginásio');
  await page.keyboard.press('KeyX'); // concreto (escolhido)
  await page.keyboard.press('KeyX'); // tijolo
  await page.waitForFunction(() => window.__drawnSurfaces?.facades.ginasio === 'tijolo', { timeout: 120000, polling: 100 });
  const brick = await drawn(page);
  const others = Object.entries(brick.surfaces.facades).filter(([id]) => id !== 'ginasio').every(([, f]) => f === 'concreto');
  check(others && brick.calls <= 100, 'Gherkin "prédio com fachada própria": X troca só a fachada do Ginásio para tijolo, na cor dele', await text(page, '[data-testid="game-said"]'));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-quadra-e-tijolo.png` });

  // 3. Textura desconhecida recusada, e o padrão da plataforma.
  const before = await drawn(page);
  await page.keyboard.press('KeyP');
  const refused = await text(page, '[data-testid="game-said"]');
  const after = await drawn(page);
  check(refused.includes('SURFACE_UNKNOWN em /buildings/0/surface') && JSON.stringify(after.surfaces) === JSON.stringify(before.surfaces), 'Gherkin "textura desconhecida recusada": P aponta o campo, e a cena não muda', refused);
  await page.keyboard.press('Digit0');
  await page.waitForFunction(() => window.__drawnSurfaces?.blocks.length === 0 && window.__drawnSurfaces?.facades.ginasio === 'concreto', { timeout: 120000, polling: 100 });
  check(true, '0 volta ao padrão da plataforma: sem quadra nem fachada própria');

  // O mostruário (Y): cada prédio com uma fachada diferente; de novo, as próximas fachadas do catálogo.
  step('mostruário das fachadas');
  const noShow = await drawn(page);
  await page.keyboard.press('KeyY');
  await page.waitForFunction(() => { const f = Object.values(window.__drawnSurfaces?.facades ?? {}); return f.length > 0 && new Set(f).size === f.length && !f.includes('liso'); }, { timeout: 120000, polling: 100 });
  const show1 = await drawn(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-mostruario-1.png` });
  await page.keyboard.press('KeyY');
  await page.waitForFunction((prev) => { const f = window.__drawnSurfaces?.facades ?? {}; return Object.values(f).every((x) => x !== 'liso') && JSON.stringify(f) !== prev; }, { timeout: 120000, polling: 100 }, JSON.stringify(show1.surfaces.facades));
  await page.waitForFunction(() => !Object.values(window.__drawnSurfaces?.facades ?? {}).includes('liso'), { timeout: 120000, polling: 100 });
  const show2 = await drawn(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-mostruario-2.png` });
  const seen = new Set([...Object.values(show1.surfaces.facades), ...Object.values(show2.surfaces.facades)]);
  check(show1.calls === noShow.calls && seen.size >= 14, `Y monta o mostruário: ${seen.size} fachadas diferentes em duas vezes, sem draw call a mais (${noShow.calls} ➔ ${show1.calls})`, await text(page, '[data-testid="game-said"]'));
  await page.keyboard.press('Digit0');
  await page.waitForFunction(() => Object.values(window.__drawnSurfaces?.facades ?? {}).every((f) => f === 'concreto'), { timeout: 120000, polling: 100 });

  // 4. A cor lisa por escolha, na cidade sem ruas: o chão sem textura e a grade de antes.
  await choose(page, '1', 'none');
  await ready(page);
  await groundIs(page, 'grama');
  for (let i = 0; i < 4; i++) await page.keyboard.press('KeyG'); // terra, areia, piso de pedra, lisa
  await groundIs(page, 'liso');
  const flat = await drawn(page);
  check(flat.surfaces.grid && flat.surfaces.ground === 'liso', 'Gherkin "cor lisa por escolha": o chão volta à cor de antes, com a grade', await text(page, '[data-testid="surface-ground"]'));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-chao-liso.png` });

  // 5. Q: as texturas em 256 px.
  await page.keyboard.press('Digit0');
  await groundIs(page, 'grama');
  await page.keyboard.press('KeyQ');
  await page.waitForFunction(() => window.__drawnSurfaces?.groundPx === 256, { timeout: 120000, polling: 100 });
  check(true, 'Q troca as texturas para 256 px (a do chão desenhada tem 256 px)');
  await page.close();

  // ---------------------------------------------------------------- celular
  const phone = await (await browser.createBrowserContext()).newPage();
  await watch(phone);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await phone.goto(URL_);
  await ready(phone);
  await phone.waitForSelector('[data-testid="joystick"]', { timeout: 15000 });
  await groundIs(phone, 'grama');
  await phone.waitForFunction(() => window.__drawnSurfaces?.groundPx === 256 && window.__drawnSurfaces?.streets === 'asfalto', { timeout: 120000, polling: 100 });
  const mobile = await drawn(phone);
  const mobileKb = await phone.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.webp')).reduce((s, e) => s + e.encodedBodySize, 0));
  const fits = await phone.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: innerWidth, kbd: document.querySelectorAll('kbd').length }));
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/4-celular.png` });
  check(
    mobile.calls <= 100 && fits.scroll <= fits.vw && fits.kbd === 0,
    `no celular, o padrão abre em 256 px: ${kb(mobileKb)} KB baixados, ${(mobile.textures.gpuBytes / 1048576).toFixed(1)} MB na GPU e ${mobile.calls} draw calls; sem teclas na tela e nada passa da largura`,
    `${fits.scroll}px de ${fits.vw}px`,
  );
  await phone.close();

  const unhashed = [...webp].filter((p) => !/-[A-Za-z0-9_-]{8}\.webp$/.test(p));
  check(webp.size > 0 && unhashed.length === 0, `toda textura baixada tem hash no nome (${webp.size} arquivos)`, unhashed.join(', '));
  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
} catch (e) {
  check(false, `e2e interrompido no passo "${current}"`, e.message);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
  rmSync(OUT, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);

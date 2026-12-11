// Prova no Chrome headless (WebGL por software), com teclas e toques reais e o build de verdade, os cenários da US79:
//   1. os 4 traçados no mesmo mapa: a cena desenha as ruas numa malha só (2 malhas por traçado, com 6 ou 10 ruas) e o
//      avatar na escala 0,6, lidos do grafo do three.js; os draw calls de cada traçado, nas duas escalas, ficam no
//      orçamento da US56 (100 no celular) e não mudam com a escala;
//   2. na grade 5×5, o avatar anda pela rua até o Observatório; no radial, pela rua até a Reitoria;
//   3. P tenta publicar a cidade com um prédio sobre a rua: recusada, apontando o prédio, e a cena não muda;
//   4. K troca para a escala de antes: o corpo desenhado volta a 1;
//   5. num celular emulado (toque): o joystick, os botões e nada passando da largura da tela.
// E nenhum erro nem requisição externa.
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

await build({ logLevel: 'warn', base: '/', build: { outDir: OUT, emptyOutDir: true } });
const server = await preview({ logLevel: 'warn', build: { outDir: OUT }, preview: { port: PORT, strictPort: true } });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const foreign = new Set();
  const watch = async (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.host === `localhost:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      foreign.add(url.host);
      return r.abort();
    });
  };
  const text = (page, sel) => page.$eval(sel, (el) => el.textContent);
  const ready = async (page) => {
    await page.waitForSelector('[data-testid="campus-canvas"] canvas', { timeout: 30000 });
    await page.waitForFunction(() => (window.__frames ?? 0) > 10, { timeout: 30000 });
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
      await page.waitForFunction((l) => document.querySelector('[data-testid="nearby"]')?.textContent.startsWith(l), { timeout: 30000, polling: 50 }, label);
    } finally {
      await page.keyboard.up('KeyW');
    }
    await sleep(300);
  };

  /** Espera a cena estabilizar e devolve o que ela desenhou: draw calls, escala do corpo, trechos de rua e malhas do traçado. */
  const drawn = async (page) => {
    const f0 = await page.evaluate(() => window.__frames ?? 0);
    await page.waitForFunction((f) => (window.__frames ?? 0) > f + 60, { timeout: 30000, polling: 50 }, f0);
    await sleep(800);
    return page.evaluate(() => ({ calls: window.__drawCalls, scale: window.__avatarScale, segments: window.__streetSegments }));
  };
  /** Draw calls das ruas: a diferença com o traçado visível e escondido, na mesma pose da câmera. */
  const streetCalls = async (page) => {
    const shown = (await drawn(page)).calls;
    await page.evaluate(() => window.__showStreets?.(false));
    const hidden = (await drawn(page)).calls;
    await page.evaluate(() => window.__showStreets?.(true));
    return shown - hidden;
  };
  const choose = async (page, digit, id) => {
    await page.keyboard.press(`Digit${digit}`);
    await page.waitForFunction((l) => document.querySelector('[data-testid="scene"]')?.dataset.layout === l, { timeout: 5000 }, id);
    await page.waitForSelector('[data-testid="campus-canvas"] canvas', { timeout: 30000 });
  };

  // ---------------------------------------------------------------- computador
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1100, height: 900 });
  await page.goto(URL_);
  await ready(page);

  // 1. Os traçados e os draw calls, nas duas escalas.
  const layouts = [
    ['1', 'none', 0],
    ['2', 'grid3', 6],
    ['3', 'grid5', 10],
    ['4', 'radial', 6],
  ];
  const table = [];
  for (const [digit, id, segs] of layouts) {
    await choose(page, digit, id);
    const small = await drawn(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${digit}-${id}-0.6.png` });
    await page.keyboard.press('KeyK');
    const big = await drawn(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${digit}-${id}-1.png` });
    await page.keyboard.press('KeyK');
    const streets = await streetCalls(page);
    table.push({ id, ruas: small.segments, 'draw calls (0,6)': small.calls, 'draw calls (1)': big.calls, 'das ruas': streets });
    check(
      small.segments === segs && small.scale === 0.6 && big.scale === 1 && Math.max(small.calls, big.calls) <= 100 && streets === (segs ? 2 : 0),
      `${id}: ${segs} ruas desenhadas em ${segs ? 2 : 0} draw calls, o corpo na escala 0,6 e na 1, e no máximo ${Math.max(small.calls, big.calls)} draw calls (orçamento 100)`,
      `ruas ${small.segments}; escalas ${small.scale} e ${big.scale}; draw calls ${small.calls} e ${big.calls}; das ruas ${streets}`,
    );
  }
  console.table(table);

  // 2. Andar pela rua até um prédio, na grade e no radial.
  await choose(page, '3', 'grid5');
  await ready(page);
  await walkTo(page, -7.5, 7.5, 'Observatório');
  check((await text(page, '[data-testid="nearby"]')).startsWith('Observatório'), 'na grade 5×5, o avatar anda pela rua até o Observatório');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-grade-observatorio.png` });
  await choose(page, '4', 'radial');
  await ready(page);
  await walkTo(page, 0, 0, 'Reitoria');
  check((await text(page, '[data-testid="nearby"]')).startsWith('Reitoria'), 'no radial, o avatar chega à Reitoria, no centro');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/6-radial-reitoria.png` });

  // 3. O prédio sobre a rua.
  const before = await drawn(page);
  await page.keyboard.press('KeyP');
  const refused = await text(page, '[data-testid="game-said"]');
  const after = await drawn(page);
  check(refused.includes('Biblioteca está sobre a rua (BUILDING_ON_STREET em /buildings/1)') && after.segments === before.segments, 'Gherkin: o prédio sobre a rua é recusado, apontando o prédio, e a cena não muda', refused);

  // 4. A escala de antes.
  await page.keyboard.press('KeyK');
  const legacy = await drawn(page);
  check(legacy.scale === 1 && (await text(page, '[data-testid="scale-info"]')).startsWith('1 ·'), 'K troca para a escala de antes: o corpo desenhado volta a 1');
  await page.close();

  // ---------------------------------------------------------------- celular
  const phone = await (await browser.createBrowserContext()).newPage();
  await watch(phone);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await phone.goto(URL_);
  await ready(phone);
  await phone.waitForSelector('[data-testid="joystick"]', { timeout: 15000 });
  await (await phone.$('[data-layout="radial"]')).tap();
  await phone.waitForFunction(() => document.querySelector('[data-testid="scene"]')?.dataset.layout === 'radial');
  const mobile = await drawn(phone);
  const fits = await phone.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: innerWidth, kbd: document.querySelectorAll('kbd').length }));
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/7-celular.png` });
  check(mobile.segments === 6 && mobile.calls <= 100 && fits.scroll <= fits.vw && fits.kbd === 0, 'no celular, tocar em Radial desenha as 6 ruas; sem teclas na tela e nada passa da largura', `${mobile.calls} draw calls; ${fits.scroll}px de ${fits.vw}px`);
  await phone.close();

  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
} catch (e) {
  check(false, 'e2e interrompido', e.message);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
  rmSync(OUT, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);

// Prova no Chrome headless (WebGL por software), com teclas e toques reais e o build de verdade, os cenários da US68:
//   1. Gherkin "cidade antiga continua igual": a cena só com caixas desenha as 8 caixas e nenhum modelo (lido do grafo);
//   2. Gherkin "modelo repetido em um draw call": 50 árvores são uma malha instanciada só, e custam 2 draw calls a mais
//      (a malha e a sombra); sem a instância (I), uma malha por árvore, e os draw calls sobem para mais de 100;
//   3. os prédios com modelo: nenhuma caixa sobra, o alcance do E continua (o aviso do prédio aparece com o modelo),
//      M troca o modelo, e P (um modelo fora do catálogo) é recusado sem mudar nada;
//   4. a decoração tem colisão: T põe uma árvore na frente do avatar, e ele para no tronco;
//   5. a cidade cheia (300 objetos) cabe no orçamento de 100 draw calls; Q troca o atlas para 512 px;
//   6. no celular emulado, o atlas já abre em 512 px, e nada passa da largura da tela;
//   7. todo GLB e o atlas baixados têm hash no nome (o cache do Cloudflare não segura versão velha).
// E nenhum erro nem requisição externa. No WebGL por software a cena roda a poucos quadros por segundo: as esperas são
// longas de propósito, e o passo em andamento aparece se uma delas estourar.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4198;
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
/** As requisições ainda sem resposta e a última página aberta: aparecem no erro se uma espera estourar. */
const pending = new Map();
let lastPage;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const foreign = new Set();
  const assets = new Set();
  const watch = async (page) => {
    lastPage = page;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('requestfinished', (r) => pending.delete(r));
    page.on('requestfailed', (r) => {
      pending.delete(r);
      errors.push(`${r.url()}: ${r.failure()?.errorText}`);
    });
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      pending.set(r, r.url());
      const url = new URL(r.url());
      if (/\.(glb|png)$/.test(url.pathname)) assets.add(url.pathname);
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
  /** Espera os modelos chegarem e a cena estabilizar, e devolve o que ela desenhou. */
  const drawn = async (page) => {
    step(`medir a cena (${current})`);
    await page.waitForFunction(
      () => {
        const m = window.__drawnModels;
        return m && m.loading.length === 0 && m.buildings.drawn === m.buildings.total;
      },
      { timeout: 120000, polling: 100 },
    );
    const f0 = await page.evaluate(() => window.__frames ?? 0);
    await page.waitForFunction((f) => (window.__frames ?? 0) > f + 12, { timeout: 120000, polling: 50 }, f0);
    await sleep(800);
    return page.evaluate(() => ({ calls: window.__drawCalls, models: window.__drawnModels, files: window.__modelFiles }));
  };
  const choose = async (page, digit, id) => {
    step(`trocar para ${id}`);
    await page.keyboard.press(`Digit${digit}`);
    await page.waitForFunction((s) => document.querySelector('[data-testid="scene"]')?.dataset.scene === s, { timeout: 5000 }, id);
    await ready(page);
  };
  /** Vira o avatar para o ponto (x, z) do chão, segurando A ou D. */
  const turnTo = async (page, x, z) => {
    const d0 = await page.evaluate(
      (tx, tz) => {
        const a = window.__avatar;
        const d = Math.atan2(tx - a.x, tz - a.z) - a.heading;
        return Math.atan2(Math.sin(d), Math.cos(d));
      },
      x,
      z,
    );
    if (Math.abs(d0) > 0.04) {
      const k = d0 > 0 ? 'KeyA' : 'KeyD';
      await page.keyboard.down(k);
      try {
        await page.waitForFunction(
          (tx, tz, sign) => {
            const a = window.__avatar;
            const d = Math.atan2(tx - a.x, tz - a.z) - a.heading;
            const n = Math.atan2(Math.sin(d), Math.cos(d));
            return Math.sign(n) !== sign || Math.abs(n) < 0.04;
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
  };
  /** Vira o avatar para o ponto (x, z) e anda (W) até o prédio entrar no alcance. */
  const walkTo = async (page, x, z, label) => {
    step(`andar até ${label}`);
    await turnTo(page, x, z);
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction((l) => document.querySelector('[data-testid="nearby"]')?.textContent.startsWith(l), { timeout: 120000, polling: 50 }, label);
    } finally {
      await page.keyboard.up('KeyW');
    }
    await sleep(300);
  };
  const kb = (bytes) => Math.round(bytes / 1024);
  const glbBytes = (page) => page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.glb')).reduce((s, e) => s + e.encodedBodySize, 0));
  const table = [];

  // ---------------------------------------------------------------- computador
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1100, height: 900 });
  await page.goto(URL_);
  await ready(page);

  // 1. A cidade antiga, só com caixas.
  await choose(page, '1', 'boxes');
  const boxes = await drawn(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-caixas.png` });
  table.push({ cena: 'só caixas', 'draw calls': boxes.calls, modelos: Object.keys(boxes.models.meshes).length, caixas: boxes.models.boxes.length });
  check(
    Object.keys(boxes.models.meshes).length === 0 && boxes.models.boxes.length === 8 && boxes.calls <= 100,
    `Gherkin "cidade antiga continua igual": as 8 caixas, nenhum modelo, ${boxes.calls} draw calls`,
    JSON.stringify(boxes.models),
  );

  // 2. 50 árvores numa malha só.
  await choose(page, '3', 'trees');
  const trees = await drawn(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-50-arvores.png` });
  const tree = trees.models.meshes['kenney-nature:arvore'];
  table.push({ cena: '50 árvores', 'draw calls': trees.calls, modelos: Object.keys(trees.models.meshes).length, caixas: trees.models.boxes.length });
  check(
    tree?.instanced && tree.meshes === 1 && tree.copies === 50 && trees.calls - boxes.calls <= 2,
    `Gherkin "modelo repetido em um draw call": 50 árvores numa malha instanciada só, ${trees.calls - boxes.calls} draw calls a mais que as caixas (a malha e a sombra)`,
  );
  step('desligar a instância');
  await page.keyboard.press('KeyI');
  await page.waitForFunction(() => window.__drawnModels?.meshes['kenney-nature:arvore']?.instanced === false, { timeout: 120000, polling: 100 });
  const separate = await drawn(page);
  check(separate.models.meshes['kenney-nature:arvore']?.meshes === 50 && separate.calls >= trees.calls + 49, `sem a instância (I), uma malha por árvore: ${trees.calls} ➔ ${separate.calls} draw calls`);
  await page.keyboard.press('KeyI');
  await page.waitForFunction(() => window.__drawnModels?.meshes['kenney-nature:arvore']?.instanced === true, { timeout: 120000, polling: 100 });

  // 3. Os prédios com modelo, o alcance do E, M e P.
  await choose(page, '2', 'models');
  const withModels = await drawn(page);
  const modelsKb = kb(await glbBytes(page));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-com-modelos.png` });
  table.push({ cena: 'com modelos', 'draw calls': withModels.calls, modelos: Object.keys(withModels.models.meshes).length, caixas: withModels.models.boxes.length });
  check(
    withModels.models.boxes.length === 0 && Object.values(withModels.models.meshes).every((m) => m.instanced) && withModels.calls <= 100,
    `os 8 prédios com modelo (nenhuma caixa sobra) e a decoração, em ${withModels.calls} draw calls; ${withModels.files.glb.length} GLB baixados até aqui (${modelsKb} KB)`,
  );
  await walkTo(page, -3.75, 3.75, 'Ginásio');
  const prompt = await text(page, '[data-testid="building-prompt"]');
  check(/Ginásio/.test(prompt) && !/Caixa/.test(prompt), 'o alcance do E continua: o aviso do Ginásio aparece com o nome do modelo dele', prompt);
  const modelBefore = prompt;
  await page.keyboard.press('KeyM');
  await page.waitForFunction((p) => document.querySelector('[data-testid="building-prompt"]')?.textContent !== p, { timeout: 5000 }, modelBefore);
  check(true, 'M troca o modelo do prédio no alcance', await text(page, '[data-testid="game-said"]'));
  step('modelo fora do catálogo');
  const before = await drawn(page);
  await page.keyboard.press('KeyP');
  const refused = await text(page, '[data-testid="game-said"]');
  const after = await drawn(page);
  check(refused.includes('MODEL_UNKNOWN em /buildings/0/model') && JSON.stringify(after.models.meshes) === JSON.stringify(before.models.meshes), 'P: o modelo fora do catálogo é recusado, apontando o campo, e a cena não muda', refused);

  // 4. A colisão com a decoração: o avatar sai da rua para a quadra vazia a leste da partida (a árvore no asfalto é
  //    recusada), T põe uma árvore 1,5 m à frente, e ele para no tronco.
  await choose(page, '1', 'boxes');
  step('sair da rua');
  await turnTo(page, 3.75, 12.5);
  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(() => window.__avatar.x >= 1, { timeout: 120000, polling: 50 });
  } finally {
    await page.keyboard.up('KeyW');
  }
  await sleep(300);
  step('colisão com a árvore');
  const start = await page.evaluate(() => window.__avatar);
  await page.keyboard.press('KeyT');
  await page.waitForFunction(() => window.__drawnModels?.meshes['kenney-nature:arvore']?.copies === 1, { timeout: 120000, polling: 100 });
  await page.keyboard.down('KeyW');
  await sleep(4000);
  await page.keyboard.up('KeyW');
  const stopped = await page.evaluate(() => window.__avatar);
  const walked = Math.hypot(stopped.x - start.x, stopped.z - start.z);
  check(walked > 0.5 && walked < 1.5 - 0.25, `a decoração tem colisão: o avatar andou ${walked.toFixed(2)} m e parou no tronco da árvore, posta a 1,5 m`, await text(page, '[data-testid="game-said"]'));
  await page.keyboard.press('Digit0');

  // 5. A cidade cheia e o atlas de 512 px.
  await choose(page, '4', 'full');
  const full = await drawn(page);
  const fullKb = kb(await glbBytes(page));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-cidade-cheia.png` });
  const copies = Object.values(full.models.meshes).reduce((s, m) => s + m.copies, 0);
  table.push({ cena: 'cidade cheia', 'draw calls': full.calls, modelos: Object.keys(full.models.meshes).length, caixas: full.models.boxes.length });
  check(full.calls <= 100 && copies === 310, `a cidade cheia (${copies} cópias de ${Object.keys(full.models.meshes).length} modelos) em ${full.calls} draw calls (orçamento 100)`, await text(page, '[data-testid="triangles"]'));
  check(full.files.glb.length === 33 && fullKb < 600, `o catálogo inteiro baixado: ${full.files.glb.length} GLB, ${fullKb} KB`);
  check(full.files.atlasPx === 1024, 'no computador, o atlas de 1024 px');
  const fps = await text(page, '[data-testid="fps"]');
  check(/^\d+ /.test(fps), 'o painel mede os quadros por segundo (no WebGL por software do headless, o número não vale como medida)', fps);
  await page.keyboard.press('KeyQ');
  await page.waitForFunction(() => window.__modelFiles?.atlasPx === 512, { timeout: 120000, polling: 100 });
  check(true, 'Q troca o atlas para 512 px');
  console.table(table);
  await page.close();

  // ---------------------------------------------------------------- celular
  const phone = await (await browser.createBrowserContext()).newPage();
  await watch(phone);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await phone.goto(URL_);
  await ready(phone);
  await phone.waitForSelector('[data-testid="joystick"]', { timeout: 15000 });
  const mobile = await drawn(phone);
  const fits = await phone.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: innerWidth, kbd: document.querySelectorAll('kbd').length }));
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/5-celular.png` });
  check(
    mobile.files.atlasPx === 512 && mobile.calls <= 100 && fits.scroll <= fits.vw && fits.kbd === 0,
    `no celular, o atlas abre em 512 px e a cena com modelos fica em ${mobile.calls} draw calls; sem teclas na tela e nada passa da largura`,
    `${fits.scroll}px de ${fits.vw}px`,
  );
  await phone.close();

  const unhashed = [...assets].filter((p) => !/-[A-Za-z0-9_-]{8}\.(glb|png)$/.test(p));
  check(assets.size > 0 && unhashed.length === 0, `todo GLB e o atlas baixados têm hash no nome (${assets.size} arquivos)`, unhashed.join(', '));
  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
} catch (e) {
  const state = await lastPage?.evaluate(() => JSON.stringify({ calls: window.__drawCalls, models: window.__drawnModels, frames: window.__frames })).catch(() => '');
  check(false, `e2e interrompido no passo "${current}"`, `${e.message}; cena ${state}; pendentes ${[...pending.values()].join(', ') || 'nenhuma'}`);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
  rmSync(OUT, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);

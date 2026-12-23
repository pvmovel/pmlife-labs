// Prova no Chrome headless (WebGL por software), com teclas e toques reais e o build de verdade, os cenários da US110:
//   1. toda sala que já existe ganha a decoração automática (sem migration): os móveis e os quadros desenhados, uma malha
//      instanciada por modelo, dentro do orçamento de 100 draw calls; sem a instância (I), uma malha por cópia;
//   2. a regra aponta o campo: T com o avatar encostado na estação é recusado com PROP_ON_STATION e o caminho, e nada muda;
//   3. a decoração tem colisão: o móvel posto à frente do avatar para o avatar, e a edição vira a decoração feita à mão;
//   4. F troca para nenhuma decoração (nenhum móvel na cena) e de volta para a automática;
//   5. as outras duas salas (com elevador e totens no chão; cheia de estações) também cabem no orçamento; Q troca o atlas;
//   6. no celular emulado, o atlas já abre em 512 px, e nada passa da largura da tela;
//   7. todo GLB e o atlas baixados têm hash no nome (o cache do Cloudflare não segura versão velha).
// E nenhum erro nem requisição externa. No WebGL por software a cena roda a poucos quadros por segundo: as esperas são
// longas de propósito, e o passo em andamento aparece se uma delas estourar.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4199;
const URL_ = `http://localhost:${PORT}/`;
/** Pasta para as capturas de tela (só com E2E_SHOTS=1; servem para conferir o 3D a olho). */
const SHOTS = process.env.E2E_SHOTS ? '.e2e-shots' : null;
const BUDGET = 100;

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
  const data = (page, key) => page.$eval('[data-testid="scene"]', (el, k) => el.dataset[k], key);
  const ready = async (page) => {
    await page.waitForSelector('[data-testid="room-canvas"] canvas', { timeout: 120000 });
    await page.waitForFunction(() => (window.__frames ?? 0) > 5, { timeout: 120000 });
    await page.$eval('[data-testid="scene"]', (el) => el.scrollIntoView({ block: 'center' }));
  };
  /** Espera os móveis chegarem e a cena estabilizar, e devolve o que ela desenhou. */
  const drawn = async (page) => {
    step(`medir a cena (${current})`);
    await page.waitForFunction(() => window.__drawnFurniture && window.__drawnFurniture.loading.length === 0, { timeout: 120000, polling: 100 });
    const f0 = await page.evaluate(() => window.__frames ?? 0);
    await page.waitForFunction((f) => (window.__frames ?? 0) > f + 12, { timeout: 120000, polling: 50 }, f0);
    await sleep(800);
    return page.evaluate(() => ({ calls: window.__drawCalls, triangles: window.__triangles, furniture: window.__drawnFurniture, files: window.__furnitureFiles }));
  };
  const choose = async (page, digit, id) => {
    step(`trocar para ${id}`);
    await page.keyboard.press(`Digit${digit}`);
    await page.waitForFunction((s) => document.querySelector('[data-testid="scene"]')?.dataset.room === s, { timeout: 5000 }, id);
    await ready(page);
  };
  /** Segura uma tecla até a condição sobre o avatar valer. */
  const holdUntil = async (page, key, fn, arg) => {
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(fn, { timeout: 120000, polling: 50 }, arg);
    } finally {
      await page.keyboard.up(key);
    }
    await sleep(300);
  };
  const copiesOf = (f) => Object.values(f.meshes).reduce((s, m) => s + m.copies, 0);
  const table = [];

  // ---------------------------------------------------------------- computador
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1100, height: 900 });
  await page.goto(URL_);
  await ready(page);

  // 1. A decoração automática na sala do Git.
  const git = await drawn(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-git-automatica.png` });
  const gitProps = Number(await data(page, 'props'));
  table.push({ sala: 'Git', objetos: gitProps, modelos: Object.keys(git.furniture.meshes).length, 'draw calls': git.calls, triângulos: git.triangles });
  check(
    (await data(page, 'mode')) === 'auto' && gitProps >= 8 && copiesOf(git.furniture) === gitProps && Object.values(git.furniture.meshes).every((m) => m.instanced && m.meshes === 1) && git.calls <= BUDGET,
    `a sala sem decoração gravada ganha a automática: ${gitProps} objetos em ${Object.keys(git.furniture.meshes).length} malhas instanciadas, ${git.calls} draw calls (orçamento ${BUDGET})`,
  );
  step('desligar a instância');
  await page.keyboard.press('KeyI');
  await page.waitForFunction(() => Object.values(window.__drawnFurniture?.meshes ?? {}).some((m) => !m.instanced), { timeout: 120000, polling: 100 });
  const separate = await drawn(page);
  const meshesOf = (f) => Object.values(f.meshes).reduce((s, m) => s + m.meshes, 0);
  // Os draw calls sobem menos que as malhas: a cópia separada fora da câmera não é desenhada, e a malha instanciada é.
  check(
    meshesOf(separate.furniture) === gitProps && meshesOf(git.furniture) === Object.keys(git.furniture.meshes).length && separate.calls >= git.calls,
    `sem a instância (I), uma malha por cópia: ${meshesOf(git.furniture)} ➔ ${meshesOf(separate.furniture)} malhas, ${git.calls} ➔ ${separate.calls} draw calls`,
  );
  await page.keyboard.press('KeyI');
  await page.waitForFunction(() => Object.values(window.__drawnFurniture?.meshes ?? {}).every((m) => m.instanced), { timeout: 120000, polling: 100 });

  // 2. A regra aponta o campo: o avatar anda para o norte até encostar na estação do meio, e T põe o cacto em cima dela.
  step('andar até a estação');
  // Segura W até passar do meio da sala e mais 2,5 s: a estação tem de parar o avatar.
  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(() => window.__avatar.z < -0.5, { timeout: 120000, polling: 50 });
    await sleep(2500);
  } finally {
    await page.keyboard.up('KeyW');
  }
  await sleep(300);
  const blocked = await page.evaluate(() => window.__avatar);
  check(Math.abs(blocked.z - -0.9) < 0.1, `a estação continua sendo obstáculo: o avatar parou em z = ${blocked.z.toFixed(2)}, encostado nela`);
  await page.keyboard.press('KeyT');
  const refused = await text(page, '[data-testid="game-said"]');
  check(
    /PROP_ON_STATION em \/props\/\d+\/at/.test(refused) && (await data(page, 'mode')) === 'auto' && Number(await data(page, 'props')) === gitProps,
    'T em cima da estação é recusado com o código e o caminho, e nada muda (continua a automática)',
    refused,
  );

  // 3. A colisão: o avatar recua, T põe o cacto à frente dele, e ele para no cacto.
  step('recuar');
  await holdUntil(page, 'KeyS', () => window.__avatar.z > 1.6);
  await page.keyboard.press('KeyT');
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="scene"]')?.dataset.props) === n + 1, { timeout: 5000 }, gitProps);
  check((await data(page, 'mode')) === 'hand', 'a edição na automática vira a decoração feita à mão, a partir dela', await text(page, '[data-testid="game-said"]'));
  step('colisão com o cacto');
  const before = await page.evaluate(() => window.__avatar);
  await page.keyboard.down('KeyW');
  await sleep(3000);
  await page.keyboard.up('KeyW');
  const stopped = await page.evaluate(() => window.__avatar);
  const walked = before.z - stopped.z;
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-git-cacto.png` });
  check(walked > 0.2 && walked < 1.6 - 0.5, `o móvel tem colisão: o avatar andou ${walked.toFixed(2)} m e parou no cacto, posto a 1,6 m`);

  // 4. Nenhuma decoração, e de volta.
  step('nenhuma decoração');
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => document.querySelector('[data-testid="scene"]')?.dataset.mode === 'none', { timeout: 5000 });
  const none = await drawn(page);
  check(Object.keys(none.furniture.meshes).length === 0 && none.calls < git.calls, `F: sem decoração, nenhum móvel na cena (${none.calls} draw calls)`);
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => document.querySelector('[data-testid="scene"]')?.dataset.mode === 'auto', { timeout: 5000 });

  // 5. As outras salas e o atlas.
  for (const [digit, id, label] of [
    ['2', 'sala-docker', 'Docker'],
    ['3', 'sala-produto', 'Produto'],
  ]) {
    await choose(page, digit, id);
    const r = await drawn(page);
    const n = Number(await data(page, 'props'));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${digit + 1}-${id}.png` });
    table.push({ sala: label, objetos: n, modelos: Object.keys(r.furniture.meshes).length, 'draw calls': r.calls, triângulos: r.triangles });
    check(n >= 8 && copiesOf(r.furniture) === n && r.calls <= BUDGET, `a sala ${label} também ganha a automática: ${n} objetos, ${r.calls} draw calls`);
  }
  const files = await page.evaluate(() => window.__furnitureFiles);
  check(files.atlasPx === 1024, `no computador, o atlas de 1024 px; ${files.glb.length} GLB baixados até aqui`);
  const fps = await text(page, '[data-testid="fps"]');
  check(/^\d+ /.test(fps), 'o painel mede os quadros por segundo (no WebGL por software do headless, o número não vale como medida)', fps);
  await page.keyboard.press('KeyQ');
  await page.waitForFunction(() => window.__furnitureFiles?.atlasPx === 512, { timeout: 120000, polling: 100 });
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
  const fits = await phone.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: innerWidth, kbd: document.querySelectorAll('kbd').length, px: window.__furnitureFiles?.atlasPx }));
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/5-celular.png` });
  check(
    fits.px === 512 && mobile.calls <= BUDGET && fits.scroll <= fits.vw && fits.kbd === 0,
    `no celular, o atlas abre em 512 px e a sala fica em ${mobile.calls} draw calls; sem teclas na tela e nada passa da largura`,
    `${fits.scroll}px de ${fits.vw}px`,
  );
  await phone.close();

  const unhashed = [...assets].filter((p) => !/-[A-Za-z0-9_-]{8}\.(glb|png)$/.test(p));
  check(assets.size > 0 && unhashed.length === 0, `todo GLB e o atlas baixados têm hash no nome (${assets.size} arquivos)`, unhashed.join(', '));
  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
} catch (e) {
  const state = await lastPage?.evaluate(() => JSON.stringify({ calls: window.__drawCalls, furniture: window.__drawnFurniture, frames: window.__frames, avatar: window.__avatar })).catch(() => '');
  check(false, `e2e interrompido no passo "${current}"`, `${e.message}; cena ${state}; pendentes ${[...pending.values()].join(', ') || 'nenhuma'}`);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
  rmSync(OUT, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);

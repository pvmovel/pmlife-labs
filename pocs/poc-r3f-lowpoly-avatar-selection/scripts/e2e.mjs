// Prova no Chrome headless (WebGL por software), com teclas e toques reais e o build de verdade, os cenários da US65:
//   1. a praça abre com o personagem padrão e 24 colegas, cada um desenhado (lido do grafo do three.js) com o personagem
//      e as cores que chegaram para ele (o Gherkin "colega vê o meu personagem com as minhas cores"), andando, correndo
//      e parado, dentro do orçamento de draw calls da US56;
//   2. o avatar anda (W) e corre (Shift+W) com a animação certa;
//   3. a janela "Meu avatar" inteira pelo teclado (P, setas, Enter): a cena desenha a escolha, e ela volta ao recarregar;
//   4. a lista da instituição (J): o personagem fora dela vira o padrão com as mesmas cores (o Gherkin "escolha fora do
//      catálogo volta ao padrão"); a escolha quebrada vinda do servidor (X) também vira o padrão, sem erro;
//   5. o mostruário (M): os 44 personagens dos 4 pacotes carregam e animam;
//   6. no celular emulado: as paletas de 256 px, o joystick, sem teclas na tela e nada passa da largura;
//   7. todo GLB e toda paleta baixados têm hash no nome (o cache do Cloudflare não segura versão velha).
// E nenhum erro nem requisição externa. No WebGL por software, 25 avatares animados rodam a poucos quadros por segundo:
// as esperas são longas de propósito, e o passo em andamento aparece se uma delas estourar.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4197;
const URL_ = `http://localhost:${PORT}/`;
const STORAGE_KEY = 'pmlife-labs:avatar';
const DEFAULT_MODEL = 'kenney:female-b';
const BUDGET = 100;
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
/** O texto da escolha, como o domínio escreve (`pacote:personagem|pele|cima|baixo`). */
const encode = (l) => (l ? `${l.model}|${l.skin ?? ''}|${l.top ?? ''}|${l.bottom ?? ''}` : '?');

await build({ logLevel: 'warn', base: '/', build: { outDir: OUT, emptyOutDir: true } });
const server = await preview({ logLevel: 'warn', build: { outDir: OUT }, preview: { port: PORT, strictPort: true } });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const foreign = new Set();
  const assets = new Set();
  const watch = async (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (/\.(glb|png)$/.test(url.pathname)) assets.add(url.pathname);
      if (url.host === `localhost:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      foreign.add(url.host);
      return r.abort();
    });
  };
  const text = (page, sel) => page.$eval(sel, (el) => el.textContent);
  const ready = async (page) => {
    step('abrir a praça');
    await page.waitForSelector('[data-testid="avatar-canvas"] canvas', { timeout: 120000 });
    await page.waitForFunction(() => (window.__frames ?? 0) > 5, { timeout: 120000 });
    await page.$eval('[data-testid="scene"]', (el) => el.scrollIntoView({ block: 'center' }));
  };
  /** Espera todos os avatares pedidos carregarem (nenhuma cápsula) e a cena estabilizar; devolve o que ela desenhou. */
  const drawn = async (page, count) => {
    step(`esperar ${count} avatares (${current})`);
    await page.waitForFunction((n) => (window.__drawnAvatars?.length ?? 0) === n && window.__placeholders === 0, { timeout: 180000, polling: 200 }, count);
    const f0 = await page.evaluate(() => window.__frames ?? 0);
    await page.waitForFunction((f) => (window.__frames ?? 0) > f + 8, { timeout: 120000, polling: 50 }, f0);
    await sleep(500);
    return page.evaluate(() => ({ calls: window.__drawCalls, avatars: window.__drawnAvatars, gpu: window.__textureBytes }));
  };
  const own = (avatars) => avatars.find((a) => a.name === 'avatar');
  const colleaguesOf = (avatars) => avatars.filter((a) => a.name.startsWith('colega:')).sort((a, b) => Number(a.name.slice(7)) - Number(b.name.slice(7)));
  const ownIs = (page, code) =>
    step(`esperar o avatar ${code}`) ??
    page.waitForFunction(
      (c) => {
        const a = window.__drawnAvatars?.find((x) => x.name === 'avatar');
        return !!a && `${a.look?.model}|${a.look?.skin ?? ''}|${a.look?.top ?? ''}|${a.look?.bottom ?? ''}` === c && window.__placeholders === 0;
      },
      { timeout: 120000, polling: 100 },
      code,
    );
  const motionOf = (page, motion) =>
    page.waitForFunction((m) => window.__drawnAvatars?.find((x) => x.name === 'avatar')?.motion === m, { timeout: 60000, polling: 50 }, motion);

  // ---------------------------------------------------------------- computador
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(URL_);
  await ready(page);

  // 1. O padrão e os 24 colegas, cada um como chegou.
  const start = await drawn(page, 25);
  const sent = (await page.$eval('[data-testid="scene"]', (el) => el.dataset.colleagues)).split(' ');
  const got = colleaguesOf(start.avatars).map((a) => encode(a.look));
  const models = new Set(colleaguesOf(start.avatars).map((a) => a.model));
  const packs = new Set([...models].map((m) => m.split(':')[0]));
  const colored = colleaguesOf(start.avatars).filter((a) => a.look && (a.look.skin ?? a.look.top ?? a.look.bottom) !== null).length;
  check(own(start.avatars)?.model === DEFAULT_MODEL, `quem ainda não escolheu entra com o personagem padrão (${DEFAULT_MODEL})`);
  check(
    JSON.stringify(got) === JSON.stringify(sent) && models.size === 24 && packs.size === 4 && colored > 12,
    `Gherkin "colega vê o meu personagem com as minhas cores": os 24 colegas desenhados com o personagem e as cores que chegaram (${models.size} personagens dos ${packs.size} pacotes, ${colored} com cor trocada)`,
    got.find((c, i) => c !== sent[i]) ?? '',
  );
  check(start.calls <= BUDGET, `${start.calls} draw calls com 25 avatares animados (orçamento do celular: ${BUDGET})`, await text(page, '[data-testid="weight"]'));
  step('ver os colegas andarem');
  const motions = new Set();
  for (let i = 0; i < 20 && motions.size < 3; i++) {
    (await page.evaluate(() => window.__drawnAvatars.filter((a) => a.name.startsWith('colega:')).map((a) => a.motion))).forEach((m) => motions.add(m));
    await sleep(500);
  }
  check(motions.has('idle') && motions.has('walk'), `os colegas param e andam (e às vezes correm) com a animação certa: ${[...motions].join(', ')}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-praca.png` });

  // 2. O avatar anda e corre.
  step('andar com o avatar');
  await page.keyboard.down('KeyW');
  await motionOf(page, 'walk');
  await page.keyboard.down('ShiftLeft');
  await motionOf(page, 'run');
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  await motionOf(page, 'idle');
  check(true, 'o avatar anda (W), corre (Shift+W) e para, com a animação de cada um');

  // 3. A janela pelo teclado: personagem seguinte, uma cor de pele, duas trocas na roupa de cima.
  step('escolher pela janela');
  await page.keyboard.press('KeyP');
  await page.waitForSelector('[data-testid="picker"]');
  for (const k of ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowRight']) await page.keyboard.press(k);
  await ownIs(page, 'kenney:female-c|0|1|');
  await sleep(1500);
  const preview = await page.evaluate(() => {
    const all = window.__drawnAvatars;
    const me = all.find((a) => a.name === 'avatar');
    const near = all.filter((a) => a.name.startsWith('colega:') && a.visible).map((a) => Math.hypot(a.x - me.x, a.z - me.z));
    return { closest: Math.min(...near), hidden: all.filter((a) => !a.visible).length };
  });
  check(preview.closest > 2, `com a janela aberta, a prévia mostra a escolha antes de salvar, e nenhum colega tapa o avatar (o mais perto à vista: ${preview.closest.toFixed(1)} m; ${preview.hidden} escondidos)`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-janela.png` });
  await page.keyboard.press('Enter');
  const chosen = 'kenney:female-c|0|1|';
  await ownIs(page, chosen);
  const stored = await page.evaluate((k) => window.localStorage.getItem(k), STORAGE_KEY);
  check(stored === chosen, `a janela "Meu avatar" inteira pelo teclado: a cena desenha a escolha e ela fica salva no aparelho (${stored})`);
  await page.reload();
  await ready(page);
  await ownIs(page, chosen);
  check(true, 'ao recarregar, a escolha continua');

  // 4. A instituição tira o pacote: o padrão com as mesmas cores. E a escolha quebrada.
  step('trocar a lista da instituição');
  for (let i = 0; i < 3; i++) await page.keyboard.press('KeyJ'); // só Kenney, Kenney e Gobkit, KayKit e Vuena
  await ownIs(page, `${DEFAULT_MODEL}|0|1|`);
  const fantasy = await drawn(page, 25);
  const outside = colleaguesOf(fantasy.avatars).filter((a) => !/^(kaykit|vuena):/.test(a.model) && a.model !== DEFAULT_MODEL);
  check(outside.length === 0, 'Gherkin "escolha fora do catálogo volta ao padrão": a instituição libera só KayKit e Vuena, e o meu personagem vira o padrão com as mesmas cores', await text(page, '[data-testid="game-said"]'));
  await page.keyboard.press('KeyJ');
  await ownIs(page, chosen);
  await page.keyboard.press('KeyX');
  await ownIs(page, `${DEFAULT_MODEL}|||`);
  check(true, 'a escolha quebrada vinda do servidor (X) vira o padrão, sem erro', await text(page, '[data-testid="game-said"]'));

  // 5. O mostruário: os 44 personagens.
  step('abrir o mostruário');
  await page.keyboard.press('KeyM');
  const lineup = await drawn(page, 45);
  const lineupModels = new Set(colleaguesOf(lineup.avatars).map((a) => a.model));
  const lineupPacks = new Set([...lineupModels].map((m) => m.split(':')[0]));
  check(
    lineupModels.size === 44 && lineupPacks.size === 4 && colleaguesOf(lineup.avatars).every((a) => a.motion === 'idle'),
    `o mostruário (M): os ${lineupModels.size} personagens dos ${lineupPacks.size} pacotes carregam e animam (${lineup.calls} draw calls)`,
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-mostruario.png` });
  await page.close();

  // ---------------------------------------------------------------- celular
  const phone = await (await browser.createBrowserContext()).newPage();
  await watch(phone);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await phone.goto(URL_);
  await ready(phone);
  await phone.waitForSelector('[data-testid="joystick"]', { timeout: 15000 });
  const mobile = await drawn(phone, 25);
  const pngs = await phone.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.endsWith('.png')));
  const quality = await phone.$eval('[data-testid="scene"]', (el) => el.dataset.quality);
  const fits = await phone.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: innerWidth, kbd: document.querySelectorAll('kbd').length }));
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/4-celular.png` });
  check(
    quality === '256' && pngs.length > 0 && pngs.every((n) => /-256-[^/]+\.png$/.test(n)) && mobile.calls <= BUDGET && fits.scroll <= fits.vw && fits.kbd === 0,
    `no celular: paletas de 256 px (${(mobile.gpu / 1048576).toFixed(1)} MB na GPU), ${mobile.calls} draw calls, joystick, sem teclas na tela e nada passa da largura`,
    `${fits.scroll}px de ${fits.vw}px`,
  );
  await phone.close();

  const unhashed = [...assets].filter((p) => !/-[A-Za-z0-9_-]{8}\.(glb|png)$/.test(p));
  check(assets.size > 0 && unhashed.length === 0, `todo GLB e toda paleta baixados têm hash no nome (${assets.size} arquivos)`, unhashed.join(', '));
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

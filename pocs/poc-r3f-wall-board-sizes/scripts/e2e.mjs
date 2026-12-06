// Prova no Chrome headless (WebGL por software), com o build de verdade, os cenários da US82:
//   1. a sala abre com 1 totem grande (a parede norte inteira), 3 médios na leste e 1 médio e 3 pequenos na oeste,
//      lidos do grafo do three.js, com as paredes de 10,5 m e a caixa de cada quadro (largura e altura) medida na cena;
//   2. o avatar anda até o totem grande pelo teclado, e o E abre o vídeo em tela cheia;
//   3. o master troca o totem grande para pequeno e publica: a cena muda o totem, e as paredes descem para 3,7 m;
//   4. um médio na parede leste (cheia) é recusado com as partes livres, e a cena não muda;
//   5. o grande na parede da porta é recusado, apontando a porta;
//   6. a sala nova: a parede da porta recebe 5 pequenos de 2,4 m (o sexto, não), com as paredes de 3 m;
//   7. num celular emulado, o editor e a sala cabem na largura da tela.
// O player do YouTube é trocado por um falso na mesma origem do player (pela interceptação de requisições). E nenhum
// erro na página nem requisição a outra origem além do player.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4198;
const URL_ = `http://localhost:${PORT}/`;
const PLAYER_HOST = 'www.youtube-nocookie.com';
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

/** O player falso: espera o pedido "listening" e responde pronto, ou o erro do vídeo removido (código 100). */
const fakePlayer = (id) => `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#000;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh">
<p>player falso · ${id}</p>
<script>
  addEventListener('message', (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.event !== 'listening') return;
    parent.postMessage(JSON.stringify(${JSON.stringify(id)} === 'zzzzzzzzzz0' ? { event: 'onError', info: 100, id: 1, channel: 'widget' } : { event: 'onReady', id: 1, channel: 'widget' }), '*');
  });
</script></body></html>`;

await build({ logLevel: 'warn', base: '/', build: { outDir: OUT, emptyOutDir: true } });
const server = await preview({ logLevel: 'warn', build: { outDir: OUT }, preview: { port: PORT, strictPort: true } });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const foreign = new Set();
  const playerRequests = [];
  /** `blockPlayer`: simula a rede que bloqueia o YouTube (a requisição do player falha). */
  const watch = async (page, { blockPlayer = false } = {}) => {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.host === `localhost:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      if (url.host === PLAYER_HOST && url.pathname.startsWith('/embed/')) {
        playerRequests.push(url);
        if (blockPlayer) return r.abort('blockedbyclient');
        return r.respond({ status: 200, contentType: 'text/html', body: fakePlayer(url.pathname.split('/')[2]) });
      }
      foreign.add(url.host);
      return r.abort();
    });
  };
  const overlayStatus = (page) => page.evaluate(() => document.querySelector('[data-testid="video-overlay"]')?.dataset.status ?? null);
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

  // ---------------------------------------------------------------- computador
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1100, height: 900 });
  await page.goto(URL_);
  await page.waitForSelector('[data-testid="room-canvas"] canvas', { timeout: 30000 });
  await page.waitForFunction(() => (window.__frames ?? 0) > 10 && (window.__items ?? []).length > 0, { timeout: 30000 });
  const items = (page) => page.evaluate(() => [...(window.__items ?? [])].sort());
  const sceneHas = (page, want) => page.waitForFunction((w) => (window.__items ?? []).includes(w), { timeout: 8000, polling: 50 }, want).then(() => true).catch(() => false);
  const setField = async (page, testId, value) => {
    await page.$eval(`[data-testid="${testId}"]`, (el, v) => {
      const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    }, value);
  };
  const problemCodes = (page) => page.$$eval('[data-testid="editor-problems"] li', (els) => els.map((e) => `${e.dataset.code}@${e.dataset.item}`));

  // 1. A sala de exemplo, medida na cena.
  const i0 = await items(page);
  const wallH = () => page.evaluate(() => window.__wallHeight ?? 0);
  const boxes = () => page.evaluate(() => window.__boxes ?? {});
  const b0 = await boxes();
  const h0 = await wallH();
  const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;
  const sizesOk =
    i0.includes('aula-magna:wall:large') &&
    i0.filter((x) => x.endsWith(':wall:medium')).length === 4 &&
    i0.filter((x) => x.endsWith(':wall:small')).length === 5 &&
    i0.includes('placa-boas-vindas:floor');
  const magna = b0['aula-magna'];
  const git = b0['quadro-git'];
  const regras = b0['quadro-regras'];
  check(sizesOk, 'a sala abre com 1 grande, 4 médios e 5 pequenos nas paredes e a placa no chão (lidos da cena)', i0.join(', '));
  check(
    near(h0, 10.5) && near(magna?.width, 16.8) && near(magna?.minY, 0.6) && near(magna?.maxY, 10.05) && magna.maxY <= h0 && near(git?.width, 4.8) && near(git?.maxY - git?.minY, 2.7, 0.1) && near(regras?.width, 2.4),
    'Gherkin: o grande ocupa a parede inteira (16,8 × 9,45 m, em 16:9, de 0,6 a 10,05 m), o médio tem 4,8 × 2,7 m, o pequeno 2,4 m, e a parede sobe para 10,5 m sem cortar a tela',
    `parede ${h0} m · grande ${magna?.width?.toFixed(2)} × ${(magna?.maxY - magna?.minY).toFixed(2)} (de ${magna?.minY?.toFixed(2)} a ${magna?.maxY?.toFixed(2)} m) · médio ${git?.width?.toFixed(2)} × ${(git?.maxY - git?.minY).toFixed(2)}`,
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-sala.png` });

  // 2. O avatar até o totem grande, e o E.
  await page.$eval('[data-testid="scene"]', (el) => el.scrollIntoView({ block: 'center' }));
  // Mira à direita da mesa de leitura (x -5 a -3, z -3,6 a -2,4): a caixa do avatar (1 m) passa com 55 cm de folga.
  await walkTo(page, 1, -8, 'Aula magna');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-totem-grande.png` });
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.querySelector('[data-testid="video-overlay"]')?.dataset.status === 'ready', { timeout: 15000 }).catch(() => {});
  const ready = await overlayStatus(page);
  check(ready === 'ready', 'perto do totem grande, o E abre o vídeo em tela cheia, como no pequeno', `${ready}`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-testid="video-overlay"]'), { timeout: 5000 });

  // 3. O grande vira pequeno: a cena troca o totem, e as paredes descem para a altura do médio mais alto.
  await setField(page, 'size-aula-magna', 'small');
  await page.click('[data-testid="publish"]');
  const small = await sceneHas(page, 'aula-magna:wall:small');
  await page.waitForFunction(() => Math.abs((window.__wallHeight ?? 0) - 3.7) < 0.01, { timeout: 8000 }).catch(() => {});
  const h3 = await wallH();
  const m3 = (await boxes())['aula-magna'];
  check(small && near(h3, 3.7) && near(m3?.width, 2.4) && near(m3?.minY, 0.85) && near(m3?.maxY, 2.35), 'Gherkin: o totem grande vira pequeno (2,4 m) e as paredes descem para 3,7 m (o médio mais alto)', `${h3} m · totem de ${m3?.minY?.toFixed(2)} a ${m3?.maxY?.toFixed(2)} m`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-pequeno.png` });

  // 4. Um médio na parede leste, cheia.
  const before4 = await items(page);
  await setField(page, 'add-wall', 'east');
  await setField(page, 'add-size', 'medium');
  await page.click('[data-testid="add-board"]');
  const p4 = await problemCodes(page);
  const after4 = await items(page);
  check(p4.includes('WALL_PARTS_FULL@quadro-novo-1') && after4.join() === before4.join(), 'Gherkin: um médio na parede leste (3 médios, 15 partes) é recusado, e nada muda na cena', p4.join(', '));

  // 5. O grande na parede da porta.
  await setField(page, 'size-quadro-aviso', 'large');
  await page.click('[data-testid="publish"]');
  const p5 = await problemCodes(page);
  check(p5.includes('WALL_ITEM_ON_DOOR@quadro-aviso') && (await items(page)).includes('quadro-aviso:wall:small'), 'Gherkin: o grande na parede da porta é recusado, porque cobre o vão', p5.join(', '));
  await page.click('[data-testid="discard"]');

  // 6. A sala nova: 5 pequenos na parede da porta.
  await page.click('[data-testid="new-room"]');
  await page.waitForFunction(() => (window.__items ?? []).length === 0, { timeout: 8000 }).catch(() => {});
  await setField(page, 'add-wall', 'south');
  await setField(page, 'add-size', 'small');
  for (let k = 0; k < 5; k++) await page.click('[data-testid="add-board"]');
  await page.waitForFunction(() => (window.__items ?? []).length === 5, { timeout: 8000 }).catch(() => {});
  const south = (await items(page)).length;
  await page.click('[data-testid="add-board"]');
  const p6 = await problemCodes(page);
  const status = await page.$eval('[data-testid="wall-counts"]', (el) => el.textContent);
  const h6 = await wallH();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-sala-nova.png` });
  check(south === 5 && p6[0]?.startsWith('WALL_PARTS_FULL') && status.includes('sul 15') && near(h6, 3), 'a sala nova: a parede da porta recebe 5 pequenos de 2,4 m (o sexto passa das 15 partes), com as paredes de 3 m', `${status} · ${h6} m`);
  await page.close();

  // ---------------------------------------------------------------- celular
  const phone = await (await browser.createBrowserContext()).newPage();
  await watch(phone);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await phone.goto(URL_);
  await phone.waitForSelector('[data-testid="room-canvas"] canvas', { timeout: 30000 });
  await phone.waitForSelector('[data-testid="joystick"]', { timeout: 15000 });
  await (await phone.$('[data-testid="place-aula-2-floor"]')).tap();
  await (await phone.$('[data-testid="publish"]')).tap();
  const phoneFloor = await sceneHas(phone, 'aula-2:floor');
  const fits = await phone.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: innerWidth }));
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/5-celular.png`, fullPage: true });
  check(phoneFloor && fits.scroll <= fits.vw, 'no celular, o editor funciona pelo toque, e nada passa da largura da tela', `${fits.scroll}px de ${fits.vw}px`);
  await phone.close();

  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem além do player', [...foreign].join(', '));
} catch (e) {
  check(false, 'e2e interrompido', e.message);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
  rmSync(OUT, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);

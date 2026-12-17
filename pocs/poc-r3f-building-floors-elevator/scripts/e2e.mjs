// Prova no Chrome headless (WebGL por software), com o build de verdade, os cenários da US76:
//   1. o térreo do Centro de Dados abre com a porta, o elevador e os quadros, lidos do grafo do three.js;
//   2. o avatar anda até o elevador pelo teclado, e o E abre o menu com o andar atual destacado; a cena para;
//   3. sem a missão, a tecla 3 diz o motivo e o aluno fica no térreo;
//   4. com a missão, a tecla 3 leva ao 2º andar: a tela escurece e clareia, a sala é outra (sem porta) e o avatar está
//      na frente do elevador;
//   5. com o mouse: o botão do aviso abre o menu, e o clique no térreo volta, com a porta;
//   6. Esc sai do prédio de qualquer andar; a Biblioteca (o prédio de antes) abre sem elevador;
//   7. o prédio com 11 andares é recusado, apontando o prédio;
//   8. num celular emulado, o toque no elevador abre o menu, o toque no 1º andar leva até ele, e nada passa da tela.
// E nenhum erro na página nem requisição a outra origem.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4199;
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
  const items = (page) => page.evaluate(() => [...(window.__items ?? [])].sort());
  const whereIs = (page) => page.evaluate(() => window.__where);
  const waitWhere = (page, w) => page.waitForFunction((x) => window.__where === x && !document.querySelector('[data-testid="fade"]')?.classList.contains('on'), { timeout: 8000, polling: 50 }, w).then(() => true).catch(() => false);
  const said = (page) => page.$eval('[data-testid="said"]', (el) => el.textContent).catch(() => '');
  const dialogOpen = (page) => page.$('[role="dialog"]').then(Boolean);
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
  /** Vira o avatar para o ponto (x, z) e anda (W) até o elevador entrar no alcance. */
  const walkTo = async (page, x, z) => {
    await turnTo(page, x, z);
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction(() => document.querySelector('[data-testid="elevator-prompt"]'), { timeout: 30000, polling: 50 });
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
  await page.waitForFunction(() => (window.__frames ?? 0) > 10 && (window.__items ?? []).includes('elevator'), { timeout: 30000 });
  await page.$eval('[data-testid="scene"]', (el) => el.scrollIntoView({ block: 'center' }));

  // 1. O térreo.
  const i0 = await items(page);
  const draw0 = await page.evaluate(() => window.__drawCalls);
  check(i0.includes('elevator') && i0.includes('door') && i0.includes('mapa-andares') && (await whereIs(page)) === 'centro-de-dados:0', 'o térreo abre com a porta, o elevador na parede e os quadros (lidos da cena)', `${i0.join(', ')}; ${draw0} draw calls`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-terreo.png` });

  // 2. Até o elevador, e o E.
  await walkTo(page, 3.5, -5.5);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-elevador.png` });
  await page.keyboard.press('KeyE');
  await page.waitForSelector('[role="dialog"] [role="listbox"]', { timeout: 5000 });
  const options = await page.$$eval('[role="option"]', (els) => els.map((e) => `${e.getAttribute('aria-keyshortcuts')}:${e.getAttribute('aria-selected')}:${e.getAttribute('aria-disabled') ?? ''}`));
  const f0 = await page.evaluate(() => window.__frames);
  await sleep(400);
  const f1 = await page.evaluate(() => window.__frames);
  check(options.join() === '1:true:,2:false:,3:false:true' && f1 === f0, 'Gherkin: perto do elevador, o E abre o menu com os andares numerados e o atual destacado; a cena para', `${options.join(' ')}; quadros ${f0}→${f1}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-menu.png` });

  // 3. O andar bloqueado.
  await page.keyboard.press('Digit3');
  await sleep(300);
  const s3 = await said(page);
  check(s3.includes('conclua a missão "Montar as consultas"') && (await whereIs(page)) === 'centro-de-dados:0' && (await dialogOpen(page)), 'Gherkin: sem a missão, o 2º andar diz o motivo e o aluno fica no térreo', s3);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 3000 });

  // 4. Com a missão, o 2º andar.
  await page.click('[data-testid="mission"]');
  await page.keyboard.press('KeyE');
  await page.waitForSelector('[role="dialog"] [role="listbox"]', { timeout: 5000 });
  const t0 = Date.now();
  await page.keyboard.press('Digit3');
  const faded = await page.waitForFunction(() => document.querySelector('[data-testid="fade"]')?.classList.contains('on'), { timeout: 2000, polling: 20 }).then(() => true).catch(() => false);
  const arrived = await waitWhere(page, 'centro-de-dados:2');
  await page.waitForFunction(() => (window.__items ?? []).includes('bancada-joins'), { timeout: 8000 }).catch(() => {});
  const i4 = await items(page);
  const a4 = await page.evaluate(() => window.__avatar);
  const notice = await page.$eval('[data-testid="notice"]', (el) => el.textContent);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-segundo-andar.png` });
  check(
    faded && arrived && i4.includes('bancada-joins') && !i4.includes('door') && Math.abs(a4.x - 3.5) < 0.05 && Math.abs(a4.z + 3.6) < 0.05 && Math.abs(a4.heading) < 0.01 && notice.includes('2º andar'),
    'Gherkin: com a missão, a tecla 3 leva ao 2º andar, com o escurecer; a sala é outra (sem porta) e o aluno está na frente do elevador',
    `${Date.now() - t0} ms; avatar (${a4.x.toFixed(2)}, ${a4.z.toFixed(2)}); ${i4.join(', ')}`,
  );

  // 5. Pelo mouse: o botão do aviso e o clique no térreo.
  // Na chegada, o aluno fica a 3 m da porta, fora do alcance: ele volta até o elevador e usa o botão do aviso.
  await walkTo(page, 3.5, -5.5);
  await page.click('[data-testid="elevator-prompt"] button');
  await page.waitForSelector('[role="dialog"] [role="option"]', { timeout: 5000 });
  await page.click('[role="option"][data-item="terreo"]');
  const back = await waitWhere(page, 'centro-de-dados:0');
  await page.waitForFunction(() => (window.__items ?? []).includes('door'), { timeout: 8000 }).catch(() => {});
  check(back && (await items(page)).includes('door'), 'Gherkin: pelo mouse, o aviso abre o menu e o clique no térreo volta, com a porta');

  // 6. Esc sai; a Biblioteca não tem elevador.
  await walkTo(page, 3.5, -5.5);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
  await page.keyboard.press('Digit2');
  await waitWhere(page, 'centro-de-dados:1');
  await page.keyboard.press('Escape');
  const out = await waitWhere(page, 'outside');
  await page.waitForSelector('[data-testid="outside"] [role="listbox"]', { timeout: 5000 });
  await page.focus('[data-testid="outside"] [role="listbox"]');
  await page.keyboard.press('Digit2');
  const lib = await waitWhere(page, 'biblioteca:0');
  await page.waitForFunction(() => (window.__items ?? []).includes('mesa-leitura'), { timeout: 15000 }).catch(() => {});
  const i6 = await items(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-biblioteca.png` });
  check(out && lib && !i6.includes('elevator') && i6.includes('door'), 'Esc sai do prédio do 1º andar; Gherkin: a Biblioteca (o prédio de antes) é a mesma sala, sem elevador', i6.join(', '));

  // 7. O prédio de 11 andares.
  await page.click('[data-testid="publish-11"]');
  const p7 = await page.$$eval('[data-testid="problems"] li', (els) => els.map((e) => `${e.dataset.code}@${e.dataset.building}`));
  check(p7.join() === 'FLOORS_TOO_MANY@centro-de-dados', 'Gherkin: o prédio com 11 andares é recusado, apontando o prédio', p7.join(', '));
  await page.close();

  // ---------------------------------------------------------------- celular
  const phone = await (await browser.createBrowserContext()).newPage();
  await watch(phone);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await phone.goto(URL_);
  await phone.waitForSelector('[data-testid="room-canvas"] canvas', { timeout: 30000 });
  await phone.waitForSelector('[data-testid="joystick"]', { timeout: 15000 });
  await phone.$eval('[data-testid="scene"]', (el) => el.scrollIntoView({ block: 'center' }));
  // Na tela estreita, o elevador fica fora do quadro: o aluno vira para ele (a cena aceita o teclado também no celular).
  await phone.waitForFunction(() => window.__avatar && (window.__items ?? []).includes('elevator'), { timeout: 15000 });
  await turnTo(phone, 3.5, -5.5);
  const onScreen = () => window.__elevatorAt && window.__elevatorAt.x > 20 && window.__elevatorAt.x < innerWidth - 20 && window.__elevatorAt.y > 0 && window.__elevatorAt.y < innerHeight;
  // Encostado na parede, a câmera fica presa dentro da sala: o aluno anda um pouco na direção do elevador.
  await phone.keyboard.down('KeyW');
  try {
    await phone.waitForFunction(onScreen, { timeout: 15000, polling: 50 });
  } finally {
    await phone.keyboard.up('KeyW');
  }
  await sleep(600);
  await sleep(500);
  const at = await phone.evaluate(() => window.__elevatorAt);
  await phone.touchscreen.tap(Math.round(at.x), Math.round(at.y));
  const menuPhone = await phone.waitForSelector('[role="dialog"] [role="option"]', { timeout: 5000 }).then(() => true).catch(() => false);
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/6-celular-menu.png` });
  if (menuPhone) await (await phone.$('[role="option"][data-item="andar-1"]')).tap();
  const phoneFloor = await waitWhere(phone, 'centro-de-dados:1');
  const fits = await phone.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: innerWidth }));
  const drawPhone = await phone.evaluate(() => window.__drawCalls);
  check(menuPhone && phoneFloor && fits.scroll <= fits.vw, 'Gherkin: no celular, o toque no elevador abre o menu e o toque no 1º andar leva até ele; nada passa da largura da tela', `${fits.scroll}px de ${fits.vw}px; ${drawPhone} draw calls`);
  check(draw0 <= 100 && drawPhone <= 100, 'cada andar cabe no orçamento de draw calls do celular (até 100, US56)', `${draw0} e ${drawPhone}`);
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

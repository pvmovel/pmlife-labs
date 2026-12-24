// Prova com teclas, mouse e toque reais no Chrome headless (WebGL por software) os cenários da US120:
//   1. o totem com três vídeos: E abre o menu com os três, numerados; o 2 abre o vídeo do Vimeo, e a cena para;
//   2. do player, o Esc volta ao menu (com o foco no vídeo que tocou), e outro Esc volta à sala, com a cena andando;
//   3. as setas e o Enter escolhem o 3º, o vídeo removido, que mostra o aviso com o link do YouTube;
//   4. clicar no totem abre o menu;
//   5. o editor recusa o link de uma plataforma não reconhecida e, com um vídeo só, o E abre o player direto;
//   6. a rede que bloqueia o player: o aviso depois do prazo;
//   7. num celular emulado (toque), o joystick leva ao totem, "Escolher o vídeo" abre o menu e o toque abre o vídeo.
// Os players do YouTube e do Vimeo são trocados por falsos na MESMA origem de cada um (pela interceptação de
// requisições), que falam o mesmo protocolo de avisos (postMessage): o teste não depende da rede nem das plataformas.
// E nenhum erro na página nem requisição a outra origem além dos players.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4194;
const URL_ = `http://localhost:${PORT}/`;
const PLAYERS = { youtube: 'www.youtube-nocookie.com', vimeo: 'player.vimeo.com' };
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

/** O YouTube falso: espera o pedido "listening" e responde pronto, ou o erro do vídeo removido (código 100). */
const fakeYouTube = (id) => `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#000;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh">
<p>YouTube falso · ${id}</p>
<script>
  addEventListener('message', (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.event !== 'listening') return;
    parent.postMessage(JSON.stringify(${JSON.stringify(id)} === 'zzzzzzzzzz0' ? { event: 'onError', info: 100, id: 1, channel: 'widget' } : { event: 'onReady', id: 1, channel: 'widget' }), '*');
  });
</script></body></html>`;
/** O Vimeo falso: avisa {"event":"ready"} sozinho, como o player de verdade. */
const fakeVimeo = (id) => `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#1a2e3b;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh">
<p>Vimeo falso · ${id}</p>
<script>setTimeout(() => parent.postMessage(JSON.stringify({ event: 'ready', player_id: '' }), '*'), 100);</script></body></html>`;

await build({ logLevel: 'warn', base: '/', build: { outDir: OUT, emptyOutDir: true } });
const server = await preview({ logLevel: 'warn', build: { outDir: OUT }, preview: { port: PORT, strictPort: true } });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const foreign = new Set();
  const playerRequests = [];
  /** `blockPlayer`: simula a rede que bloqueia os players (a requisição falha). */
  const watch = async (page, { blockPlayer = false } = {}) => {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.host === `localhost:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      const youtube = url.host === PLAYERS.youtube && url.pathname.startsWith('/embed/');
      const vimeo = url.host === PLAYERS.vimeo && url.pathname.startsWith('/video/');
      if (youtube || vimeo) {
        playerRequests.push(url);
        if (blockPlayer) return r.abort('blockedbyclient');
        const id = url.pathname.split('/')[2];
        return r.respond({ status: 200, contentType: 'text/html', body: youtube ? fakeYouTube(id) : fakeVimeo(id) });
      }
      foreign.add(url.host);
      return r.abort();
    });
  };
  const frames = (page) => page.evaluate(() => window.__frames ?? 0);
  const overlayStatus = (page) => page.evaluate(() => document.querySelector('[data-testid="video-overlay"]')?.dataset.status ?? null);
  const nearby = (page) => page.$eval('[data-testid="nearby"]', (el) => el.textContent);
  const choices = (page) => page.$$eval('[data-testid="video-choice"]', (els) => els.map((el) => ({ digit: el.dataset.digit, text: el.textContent, focused: el === document.activeElement })));
  const holdUntil = async (page, key, fn) => {
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(fn, { timeout: 30000, polling: 50 });
    } finally {
      await page.keyboard.up(key);
    }
  };
  const gone = (page, id) => page.waitForFunction((t) => !document.querySelector(`[data-testid="${t}"]`), { timeout: 5000 }, id);

  // ---------------------------------------------------------------- computador
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1100, height: 900 });
  await page.goto(URL_);
  await page.waitForSelector('[data-testid="room-canvas"] canvas', { timeout: 30000 });
  await page.waitForFunction(() => (window.__frames ?? 0) > 10, { timeout: 30000 });

  // 1. Até o totem da parede norte (três vídeos) e E: o menu.
  await holdUntil(page, 'KeyW', () => document.querySelector('[data-testid="nearby"]')?.textContent.includes('Aulas da semana'));
  await sleep(600);
  const prompt = await page.$eval('[data-testid="totem-prompt"]', (el) => el.textContent);
  check(prompt.includes('3 vídeos') && prompt.includes('Escolher o vídeo'), 'perto do totem com vários vídeos, o aviso diz quantos são e "Escolher o vídeo"', prompt);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-perto-do-totem.png` });
  await page.keyboard.press('KeyE');
  await page.waitForSelector('[data-testid="video-menu"]', { timeout: 10000 });
  const list = await choices(page);
  check(
    list.length === 3 && list.map((c) => c.digit).join('') === '123' && list[0].text.includes('YouTube · https://youtu.be/aziM2ePu1O8') && list[1].text.includes('Vimeo · https://vimeo.com/76979871') && list[0].focused,
    'Gherkin: E no totem com três vídeos abre o menu com os três títulos e endereços, numerados de 1 a 3',
    list.map((c) => c.text).join(' | '),
  );
  const beforeMenu = await frames(page);
  await sleep(600);
  check((await frames(page)) - beforeMenu <= 1, 'com o menu aberto, a cena 3D para de desenhar');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-menu.png` });

  await page.keyboard.press('Digit2');
  await page.waitForSelector('[data-testid="video-overlay"]', { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="video-overlay"]')?.dataset.status === 'ready', { timeout: 15000 });
  const box = await page.$eval('[data-testid="video-overlay"]', (el) => {
    const r = el.getBoundingClientRect();
    return { w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, title: el.querySelector('h2')?.textContent, src: el.querySelector('iframe')?.src, back: el.querySelector('.video-close')?.textContent };
  });
  const src = new URL(box.src);
  check(
    box.w === box.vw && box.h === box.vh && src.host === PLAYERS.vimeo && src.pathname === '/video/76979871' && src.searchParams.get('dnt') === '1' && box.back.includes('Voltar aos vídeos'),
    'Gherkin: no menu, o 2 abre o segundo vídeo (o do Vimeo, com dnt=1) em tela cheia, e o player avisa que está pronto',
    `${box.w}×${box.h}, ${box.title}`,
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-video-do-menu.png` });

  // 2. Esc volta ao menu, com o foco no 2º; outro Esc volta à sala, com a cena andando e o avatar no mesmo lugar.
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="video-menu"]', { timeout: 5000 });
  await gone(page, 'video-overlay');
  const focused = (await choices(page)).findIndex((c) => c.focused);
  await page.keyboard.press('Escape');
  await gone(page, 'video-menu');
  const after = await frames(page);
  await sleep(500);
  check(focused === 1 && (await frames(page)) - after > 5 && (await nearby(page)).includes('Aulas da semana'), 'Gherkin: do player, o Esc volta ao menu (com o foco no vídeo que tocou), e outro Esc volta à sala com a cena andando', `foco no ${focused + 1}º`);

  // 3. As setas e o Enter: o 3º, o vídeo removido, mostra o aviso com o link do YouTube.
  await page.keyboard.press('KeyE');
  await page.waitForSelector('[data-testid="video-menu"]', { timeout: 5000 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-testid="video-overlay"]')?.dataset.status === 'failed', { timeout: 15000 }).catch(async (e) => {
    throw new Error(`${e.message}; o vídeo ficou em ${await overlayStatus(page)}`);
  });
  const failedText = await page.$eval('[data-testid="video-overlay"] [role="alert"]', (el) => ({ text: el.textContent, href: el.querySelector('a')?.href }));
  check(failedText.text.includes('não está disponível') && failedText.href === 'https://www.youtube.com/watch?v=zzzzzzzzzz0', 'as setas e o Enter escolhem o 3º; o vídeo removido mostra o aviso, com o link do YouTube');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await gone(page, 'video-menu');

  // 4. Clicar no totem (o avatar está diante dele): procura o totem na metade de cima da cena.
  const canvas = await (await page.$('[data-testid="room-canvas"] canvas')).boundingBox();
  let clicked = false;
  for (let row = 0; row < 6 && !clicked; row++) {
    for (let col = 0; col < 7 && !clicked; col++) {
      await page.mouse.click(canvas.x + canvas.width * (0.2 + col * 0.1), canvas.y + canvas.height * (0.08 + row * 0.08));
      clicked = (await page.$('[data-testid="video-menu"]')) !== null;
    }
  }
  check(clicked, 'clicar no totem com vários vídeos abre o menu');
  if (clicked) {
    await page.keyboard.press('Escape');
    await gone(page, 'video-menu');
  }

  // 5. O editor: o link de outra plataforma é recusado sem gravar; com um vídeo só, o E abre o player direto.
  await page.$eval('[data-testid="playlist-editor"]', (el) => el.scrollIntoView());
  const links = await page.$$('[data-testid="video-link"]');
  await links[1].click({ clickCount: 3 });
  await links[1].type('https://www.dailymotion.com/video/x8abc');
  await page.click('[data-testid="playlist-editor"] .publish');
  const refused = await page.$eval('[data-testid="config-result"]', (el) => el.textContent);
  check(refused.includes('nada foi gravado') && refused.includes('/totems/0/videos/1/video'), 'Gherkin: o link de uma plataforma não reconhecida não é gravado, e o aviso aponta o item', refused);
  for (const n of [3, 2]) await page.click(`[data-testid="playlist-editor"] button[aria-label="Tirar o vídeo ${n}"]`);
  await page.click('[data-testid="playlist-editor"] .publish');
  await page.waitForFunction(() => document.querySelector('[data-testid="config-result"]')?.textContent.includes('1 vídeo'), { timeout: 5000 });
  await page.$eval('[data-testid="scene"]', (el) => el.scrollIntoView({ block: 'center' }));
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  await page.waitForFunction(() => document.querySelector('[data-testid="nearby"]')?.textContent.includes('Aulas da semana'), { timeout: 30000 });
  await page.keyboard.press('KeyE');
  await page.waitForSelector('[data-testid="video-overlay"]', { timeout: 10000 });
  const direct = await page.evaluate(() => ({ menu: !!document.querySelector('[data-testid="video-menu"]'), back: document.querySelector('.video-close')?.textContent ?? '' }));
  check(!direct.menu && direct.back.includes('Fechar'), 'Gherkin: com um vídeo só, o E abre o player direto, como hoje');
  await page.keyboard.press('Escape');
  await gone(page, 'video-overlay');

  // 6. A rede bloqueia o player: o aviso depois do prazo.
  const blocked = await browser.newPage();
  await watch(blocked, { blockPlayer: true });
  await blocked.setViewport({ width: 1100, height: 900 });
  await blocked.goto(`${URL_}?timeout=1500`);
  await blocked.waitForFunction(() => (window.__frames ?? 0) > 10, { timeout: 30000 });
  await holdUntil(blocked, 'KeyW', () => document.querySelector('[data-testid="nearby"]')?.textContent.includes('Aulas da semana'));
  await blocked.keyboard.press('KeyE');
  await blocked.waitForSelector('[data-testid="video-menu"]', { timeout: 5000 });
  await blocked.keyboard.press('Digit2');
  await blocked.waitForFunction(() => document.querySelector('[data-testid="video-overlay"]')?.dataset.status === 'failed', { timeout: 15000 });
  const noResponse = await blocked.$eval('[data-testid="video-overlay"] [role="alert"]', (el) => el.textContent);
  check(noResponse.includes('bloqueando o Vimeo'), 'com a rede bloqueando o player, o aviso aparece depois do prazo, com o nome da plataforma');
  await blocked.close();

  // ---------------------------------------------------------------- celular
  const phone = await browser.newPage();
  await watch(phone);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await phone.goto(URL_);
  await phone.waitForFunction(() => (window.__frames ?? 0) > 10, { timeout: 30000 });
  await phone.waitForSelector('[data-testid="joystick"]', { timeout: 15000 });
  await phone.$eval('[data-testid="joystick"]', (el) => el.scrollIntoView({ block: 'center' }));
  await sleep(200);
  const joy = await (await phone.$('[data-testid="joystick"]')).boundingBox();
  const cx = joy.x + joy.width / 2;
  const cy = joy.y + joy.height / 2;
  await phone.touchscreen.touchStart(cx, cy);
  for (let i = 1; i <= 5; i++) await phone.touchscreen.touchMove(cx, cy - 9 * i);
  const reached = await phone.waitForFunction(() => document.querySelector('[data-testid="nearby"]')?.textContent.includes('Aulas da semana'), { timeout: 30000 }).then(() => true, () => false);
  await phone.touchscreen.touchEnd();
  await sleep(300);
  const chooseBtn = await phone.$('[data-testid="totem-prompt"] button');
  if (chooseBtn) await chooseBtn.tap();
  const menuOpen = await phone.waitForSelector('[data-testid="video-menu"]', { timeout: 10000 }).then(() => true, () => false);
  const menuFits = await phone.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: innerWidth }));
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/4-celular-menu.png` });
  const first = await phone.$('[data-testid="video-choice"]');
  if (first) await first.tap();
  const opened = await phone.waitForSelector('[data-testid="video-overlay"]', { timeout: 10000 }).then(() => true, () => false);
  const fits = await phone.evaluate(() => {
    const o = document.querySelector('[data-testid="video-overlay"]')?.getBoundingClientRect();
    return { overlay: o ? Math.round(o.width) : 0, scroll: document.documentElement.scrollWidth, vw: innerWidth };
  });
  check(
    reached && menuOpen && menuFits.scroll <= menuFits.vw && opened && fits.overlay === fits.vw && fits.scroll <= fits.vw,
    'no celular, o joystick leva ao totem, "Escolher o vídeo" abre o menu, o toque abre o vídeo na tela inteira, e nada passa da largura',
    `${fits.overlay}px de ${fits.vw}px`,
  );
  await phone.close();

  check(playerRequests.length > 0 && playerRequests.every((u) => Object.values(PLAYERS).includes(u.host) && !u.searchParams.has('si')), 'os players são só o youtube-nocookie e o do Vimeo, sem o parâmetro de compartilhamento', `${playerRequests.length} aberturas`);
  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem além dos players', [...foreign].join(', '));
} catch (e) {
  check(false, 'e2e interrompido', e.message);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
  rmSync(OUT, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);

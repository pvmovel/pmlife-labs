// Prova no Chrome headless (WebGL por software), com o build de verdade e SÓ PELO TECLADO, os cenários da US81:
//   1. a sala abre com as placas lidas do grafo do three.js, e as imagens viram texturas na placa de vídeo;
//   2. "Placa sem ação": o avatar encosta na placa de boas-vindas, e nada é oferecido (o E não faz nada);
//   3. "Placa que entrega um PDF": perto da placa da biblioteca, o E abre o guia em outra aba;
//   4. "Placa com a marca e o site": a imagem aparece de verdade na tela (pixels da marca); o E mostra o aviso com o domínio (a cena para); Esc cancela sem abrir nada; de novo,
//      Tab e Enter em "Abrir" abrem o site com noopener e noreferrer;
//   5. o H abre a ajuda e a cena para; Esc fecha;
//   6. trocar a imagem de uma placa libera a textura antiga (as texturas de placa vivas continuam uma por placa);
//   7. num celular emulado, a sala e o editor cabem na largura da tela.
// O window.open é trocado por um registro (nada sai do teste), e nenhuma requisição vai a outra origem.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4199;
const URL_ = `http://localhost:${PORT}/`;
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
    await page.evaluateOnNewDocument(() => {
      window.__opened = [];
      window.open = (url, target, features) => {
        window.__opened.push([String(url), target, features]);
        return null;
      };
    });
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.host === `localhost:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      foreign.add(url.host);
      return r.abort();
    });
  };
  const opened = (page) => page.evaluate(() => window.__opened);
  const dialog = (page) => page.evaluate(() => document.querySelector('[role="alertdialog"], [role="dialog"]')?.getAttribute('data-testid') ?? null);
  const nearby = (page) => page.$eval('[data-testid="nearby"]', (el) => el.textContent);
  /** Quantos pixels da cena têm o azul-claro do mar da marca (a cor só existe na imagem): a placa desenha a imagem, não um quadro preto. */
  const skyPixels = async (page) => {
    const png = await (await page.$('[data-testid="room-canvas"]')).screenshot({ encoding: 'base64' });
    return page.evaluate(async (data) => {
      const img = new window.Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - 120) < 30 && Math.abs(px[i + 1] - 190) < 30 && Math.abs(px[i + 2] - 230) < 30) n++;
      return n;
    }, png);
  };

  /** Vira o avatar para (x, z) segurando A ou D. */
  const turnTo = async (page, x, z) => {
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
    if (Math.abs(d0) <= 0.04) return;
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
  };
  /**
   * Anda até ficar a `near` metros do ponto (x, z), ou até o nome `label` aparecer em "Em foco". O nome aparece na BORDA do
   * alcance da placa; por isso, depois dele, o avatar ainda anda até 300 ms para dentro (parar na borda deixava o E sem placa
   * às vezes, no CI).
   */
  const walkTo = async (page, x, z, { near = 0.4, label = null } = {}) => {
    await turnTo(page, x, z);
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction(
        (tx, tz, n, l) => {
          const a = window.__avatar;
          if (l && document.querySelector('[data-testid="nearby"]')?.textContent.startsWith(l)) return true;
          return Math.hypot(tx - a.x, tz - a.z) <= n;
        },
        { timeout: 60000, polling: 50 },
        x,
        z,
        near,
        label,
      );
      if (label) {
        await page
          .waitForFunction((tx, tz, n) => Math.hypot(tx - window.__avatar.x, tz - window.__avatar.z) <= n, { timeout: 300, polling: 50 }, x, z, near)
          .catch(() => {});
      }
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
  await page.waitForFunction(() => (window.__frames ?? 0) > 10 && (window.__items ?? []).length > 0, { timeout: 60000 }).catch(async (e) => {
    const state = await page.evaluate(() => ({ frames: window.__frames, items: window.__items, visible: document.visibilityState, focus: document.hasFocus() }));
    throw new Error(`${e.message}: a cena não desenhou (${JSON.stringify(state)}; erros: ${errors.join(' | ')})`);
  });

  // 1. A sala, as placas e as texturas.
  await page.waitForFunction(() => window.__signTextures === 3 && (window.__textures ?? 0) > 0, { timeout: 20000 }).catch(() => {});
  const items = (await page.evaluate(() => [...(window.__items ?? [])])).sort();
  const textures = await page.evaluate(() => `${window.__signTextures} das placas, ${window.__textures} na placa de vídeo`);
  check(
    ['placa-boas-vindas:floor', 'placa-guia:floor', 'placa-marca:wall', 'quadro-regras:wall'].every((i) => items.includes(i)) && textures.startsWith('3 das placas') && !textures.endsWith(' 0 na placa de vídeo'),
    'a sala abre com a marca na parede, a biblioteca e as boas-vindas no chão (lidas da cena), e as imagens viram texturas',
    `${items.join(', ')} · texturas: ${textures}`,
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-sala.png` });
  await page.$eval('[data-testid="scene"]', (el) => el.scrollIntoView({ block: 'center' }));
  await page.focus('body');

  // 2. A placa sem ação: encostar e não ter nada.
  await walkTo(page, -2, 4.3, { near: 0.35 });
  const nothing = await page.$('[data-testid="sign-prompt"]');
  await page.keyboard.press('KeyE');
  await sleep(200);
  check(!nothing && (await opened(page)).length === 0 && (await dialog(page)) === null && (await nearby(page)).startsWith('nenhuma'), 'Gherkin "Placa sem ação": encostado na placa de boas-vindas, nada é oferecido, e o E não abre nada');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-sem-acao.png` });

  // 3. A placa da biblioteca: o E abre o PDF.
  await walkTo(page, 4, 3.2, { label: 'Biblioteca' });
  const prompt3 = await page.$eval('[data-testid="sign-prompt"]', (el) => el.textContent).catch(() => '');
  await page.keyboard.press('KeyE');
  await sleep(200);
  const o3 = await opened(page);
  check(prompt3.includes('Abrir o arquivo') && o3.length === 1 && /guia-aurora.*\.pdf$/.test(o3[0][0]) && o3[0][1] === '_blank' && o3[0][2] === 'noopener,noreferrer', 'Gherkin "Placa que entrega um PDF": perto da placa da biblioteca, o E abre o guia em outra aba', o3.map((x) => x.join(' ')).join(' | '));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-pdf.png` });

  // 4. A marca: o aviso com o domínio; Esc cancela; Tab e Enter abrem.
  await walkTo(page, 1.5, 3.5);
  // O alvo fica a ~1 m da parede: bem dentro do alcance da marca (1,6 m), não na borda.
  await walkTo(page, 0, -8.0, { label: 'Marca' });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-marca.png` });
  const sky = await skyPixels(page);
  check(sky >= 50, 'de frente para a marca, a placa desenha a imagem (o azul do mar aparece na tela), não um quadro vazio', `${sky} pixels`);
  await page.waitForSelector('[data-testid="sign-prompt"]', { timeout: 10000 }).catch(() => {});
  const before4 = `perto: ${await nearby(page)}; aviso de usar: ${!!(await page.$('[data-testid="sign-prompt"]'))}`;
  await page.keyboard.press('KeyE');
  await page.waitForSelector('[data-testid="site-notice"]', { timeout: 10000 }).catch(() => {});
  const domain = await page.$eval('[data-testid="site-domain"]', (el) => el.textContent).catch(() => null);
  const focused = await page.evaluate(() => document.activeElement?.textContent ?? '');
  const f0 = await page.evaluate(() => window.__frames);
  await sleep(500);
  const paused = (await page.evaluate(() => window.__frames)) - f0 <= 1;
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-aviso.png` });
  await page.keyboard.press('Escape');
  await sleep(200);
  const afterEsc = await opened(page);
  check(domain === 'www.aurora.example.org' && focused.startsWith('Cancelar') && paused && (await dialog(page)) === null && afterEsc.length === 1, 'Gherkin "Placa com a marca e o site": o E mostra o aviso com o domínio (foco em Cancelar, a cena parada), e o Esc cancela sem abrir nada', `${domain} · foco: ${focused} · antes do E: ${before4}`);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('[data-testid="site-notice"]', { timeout: 5000 });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await sleep(200);
  const o4 = await opened(page);
  check(o4.length === 2 && o4[1][0] === 'https://www.aurora.example.org/' && o4[1][2] === 'noopener,noreferrer' && (await dialog(page)) === null, 'só pelo teclado (Tab e Enter em "Abrir"), o site abre em outra aba com noopener e noreferrer', o4[1]?.join(' '));

  // 5. A ajuda.
  await page.keyboard.press('KeyH');
  await page.waitForSelector('[data-testid="help"]', { timeout: 5000 }).catch(() => {});
  const helpOpen = (await dialog(page)) === 'help';
  const keysText = await page.$eval('[data-testid="help-keys"]', (el) => el.textContent).catch(() => '');
  await page.keyboard.press('Escape');
  await sleep(200);
  check(helpOpen && keysText.includes('E abre o arquivo ou o site') && (await dialog(page)) === null, 'o H abre a ajuda com as teclas, e o Esc fecha');

  // 6. Trocar a imagem da marca libera a textura antiga.
  const before = await page.evaluate(() => window.__signTextures);
  await page.select('[data-testid="image-placa-marca"]', 'img-biblioteca');
  await page.click('[data-testid="publish"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="nearby"]') && window.__signTextures === 3, { timeout: 5000 }).catch(() => {});
  await sleep(500);
  const after = await page.evaluate(() => window.__signTextures);
  check(before === 3 && after === 3, 'trocar a imagem da placa libera a textura antiga (as texturas vivas continuam 3, uma por placa)', `${before} -> ${after}`);
  await page.close();

  // ---------------------------------------------------------------- celular
  const phone = await (await browser.createBrowserContext()).newPage();
  await watch(phone);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await phone.goto(URL_);
  await phone.waitForSelector('[data-testid="room-canvas"] canvas', { timeout: 30000 });
  await phone.waitForSelector('[data-testid="joystick"]', { timeout: 15000 });
  const fits = await phone.evaluate(() => ({ scroll: document.documentElement.scrollWidth, vw: innerWidth }));
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/5-celular.png`, fullPage: true });
  check(fits.scroll <= fits.vw, 'no celular, a sala, o joystick e o editor cabem na largura da tela', `${fits.scroll}px de ${fits.vw}px`);
  await phone.close();

  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem (o site e o PDF abrem em outra aba, fora da página)', [...foreign].join(', '));
} catch (e) {
  check(false, 'e2e interrompido', `${e.message} ${(e.stack ?? '').split('\n').find((l) => l.includes('e2e.mjs'))?.trim() ?? ''}`);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
  rmSync(OUT, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);

// Prova com teclas, mouse e toque reais no Chrome headless (WebGL por software) os cenários da US111:
//   1. a boas-vindas: o Enter em "Fazer o tour" abre o painel da guia na 1ª parada, sem tirar o foco da página;
//   2. o tour inteiro só pelo teclado: o N leva de parada em parada (a parada da sala entra na sala, e a cidade muda),
//      e o B volta; a região aria-live tem o texto de cada parada; no fim, o N encerra;
//   3. o Esc dentro da sala sai da sala, e o tour continua;
//   4. o R fecha; depois de recarregar a página, a boas-vindas oferece continuar, e o R reabre onde parou;
//   5. as teclas não valem enquanto se digita no bloco de notas;
//   6. pelo clique: Próxima e Anterior;
//   7. num celular de 390 px (toque), o ?tour=1 começa o tour, o toque em Próxima leva à parada 2, e nada passa da largura.
// E nenhum erro na página nem requisição a outra origem.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4195;
const URL_ = `http://localhost:${PORT}/`;
const TOTAL = 6;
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
const errors = [];
/** O passo em andamento (aparece na mensagem quando uma espera estoura). */
let step = 'abrir o Chrome';
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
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
  /** O que o painel mostra: o estado, o progresso, o texto da região aria-live e o lugar da cena. */
  const state = (page) =>
    page.evaluate(() => {
      const panel = document.querySelector('[data-testid="guide-panel"]');
      const live = document.querySelector('[data-testid="guide-live"]');
      const place = document.querySelector('[data-testid="place"]');
      return {
        status: panel?.dataset.status ?? 'off',
        progress: document.querySelector('[data-testid="tour-progress"]')?.textContent ?? '',
        live: live?.textContent ?? '',
        ariaLive: live?.getAttribute('aria-live') ?? null,
        city: place?.dataset.city,
        room: place?.dataset.room,
        modal: !!document.querySelector('[aria-modal="true"]'),
      };
    });
  const at = (page, n) =>
    page.waitForFunction(
      (want) => document.querySelector('[data-testid="guide-panel"]')?.dataset.status === 'at' && document.querySelector('[data-testid="tour-progress"]')?.textContent === want,
      { timeout: 15000, polling: 50 },
      `Parada ${n} de ${TOTAL}`,
    );
  const frames = (page) => page.evaluate(() => window.__frames ?? 0);

  // ---------------------------------------------------------------- computador, só pelo teclado
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1100, height: 900 });
  await page.goto(`${URL_}?fade=150`);
  await page.waitForSelector('[data-testid="world-canvas"] canvas', { timeout: 30000 });
  await page.waitForFunction(() => (window.__frames ?? 0) > 10, { timeout: 30000 });

  // 1. A boas-vindas: o foco em "Fazer o tour", e o Enter começa.
  const welcomeFocus = await page.evaluate(() => document.activeElement?.textContent ?? '');
  check(welcomeFocus === 'Fazer o tour', 'a boas-vindas abre com o foco em "Fazer o tour"', welcomeFocus);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-testid="fade"]')?.dataset.active === 'true', { timeout: 5000, polling: 10 }).then(
    () => check(true, 'o teleporte escurece a tela'),
    () => check(false, 'o teleporte escurece a tela'),
  );
  await at(page, 1);
  let s = await state(page);
  check(s.ariaLive === 'polite' && s.live.includes('Bem-vindo à sede') && !s.modal && s.city === 'sede', 'o Enter em "Fazer o tour" abre o painel da guia na 1ª parada, com o texto numa região aria-live, sem janela modal', s.live.slice(0, 60));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-parada-1.png` });

  // 2. O tour inteiro pelo teclado, conferindo o lugar e o texto lido em cada parada.
  const expected = [
    { n: 2, city: 'sede', room: '', title: 'O Portal dos cursos' },
    { n: 3, city: 'sede', room: 'auditorio', title: 'O auditório por dentro' },
    { n: 4, city: 'idiomas', room: '', title: 'A cidade de um curso' },
    { n: 5, city: 'idiomas', room: 'conversacao', title: 'A sala de conversação' },
    { n: 6, city: 'idiomas', room: '', title: 'O mural de medalhas' },
  ];
  const seen = [];
  for (const stop of expected) {
    await page.keyboard.press('KeyN');
    // Durante a viagem, outro N não pula a parada.
    await page.keyboard.press('KeyN');
    await at(page, stop.n);
    s = await state(page);
    seen.push(`${stop.n}:${s.city}/${s.room || '-'}`);
    check(s.city === stop.city && s.room === stop.room && s.live.includes(stop.title), `N leva à parada ${stop.n} (${stop.title}), e a região aria-live tem o texto dela`, `${s.city}/${s.room || '-'}`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-parada-${stop.n}.png` });
  }
  await page.keyboard.press('KeyB');
  await at(page, 5);
  s = await state(page);
  check(s.room === 'conversacao', 'B volta à parada 5, de novo dentro da sala');

  // 3. O Esc na sala sai da sala, e o tour continua na mesma parada.
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('[data-testid="place"]')?.dataset.room === '', { timeout: 5000 });
  s = await state(page);
  const before = await frames(page);
  // A cena continua desenhando (com o WebGL por software, um quadro pode levar mais de 100 ms).
  const alive = await page.waitForFunction((n) => (window.__frames ?? 0) - n > 3, { timeout: 10000 }, before).then(() => true, () => false);
  check(s.status === 'at' && s.progress === 'Parada 5 de 6' && alive, 'o Esc dentro da sala sai da sala, e não do tour; a cena continua andando');

  // O fim: N na última leva ao fim, e o N de novo encerra.
  await page.keyboard.press('KeyN');
  await at(page, 6);
  await page.keyboard.press('KeyN');
  await page.waitForFunction(() => document.querySelector('[data-testid="guide-panel"]')?.dataset.status === 'end', { timeout: 5000 });
  s = await state(page);
  check(s.live.includes('Fim do tour'), 'da última parada, o N mostra o fim do tour');
  await page.keyboard.press('KeyN');
  await page.waitForFunction(() => !document.querySelector('[data-testid="guide-panel"]'), { timeout: 5000 });
  check(true, 'do fim, o N encerra o tour');

  // 4. O R abre (do início, depois do fim), o R fecha, e depois de recarregar o R reabre onde parou.
  await page.keyboard.press('KeyR');
  await at(page, 1);
  await page.keyboard.press('KeyN');
  await at(page, 2);
  await page.keyboard.press('KeyN');
  await at(page, 3);
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => !document.querySelector('[data-testid="guide-panel"]'), { timeout: 5000 });
  await page.reload();
  await page.waitForFunction(() => (window.__frames ?? 0) > 10, { timeout: 30000 });
  const resume = await page.evaluate(() => document.activeElement?.textContent ?? '');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-testid="welcome"]'), { timeout: 5000 });
  await page.keyboard.press('KeyR');
  await at(page, 3);
  s = await state(page);
  check(resume === 'Continuar o tour (parada 3)' && s.room === 'auditorio', 'o R fecha; depois de recarregar, a boas-vindas oferece continuar, e o R reabre na parada 3, dentro da sala', resume);

  // 5. Digitando no bloco de notas, R, N, B e E não fazem nada.
  await page.$eval('[data-testid="notes"]', (el) => el.scrollIntoView({ block: 'center' }));
  await page.click('[data-testid="notes"]');
  await page.keyboard.type('rnbe');
  await sleep(300);
  s = await state(page);
  const typed = await page.$eval('[data-testid="notes"]', (el) => el.value);
  check(typed === 'rnbe' && s.status === 'at' && s.progress === 'Parada 3 de 6', 'as teclas não valem enquanto se digita', typed);
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));

  // 6. Pelo clique: Próxima e Anterior.
  await page.$eval('[data-testid="guide-panel"]', (el) => el.scrollIntoView({ block: 'center' }));
  const button = (name) => page.$$eval('[data-testid="guide-panel"] button', (els, n) => els.findIndex((b) => b.textContent.startsWith(n)), name);
  const clickButton = async (name) => (await page.$$('[data-testid="guide-panel"] button'))[await button(name)].click();
  await clickButton('Próxima');
  await at(page, 4);
  await clickButton('Anterior');
  await at(page, 3);
  check(true, 'o clique em Próxima e em Anterior leva pelas paradas');
  await clickButton('Sair');
  await page.waitForFunction(() => !document.querySelector('[data-testid="guide-panel"]'), { timeout: 5000 });
  await page.close();

  // ---------------------------------------------------------------- celular
  step = 'celular: abrir a página com ?tour=1';
  const phone = await browser.newPage();
  await watch(phone);
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await phone.goto(`${URL_}?tour=1&fade=150`);
  await phone.waitForSelector('[data-testid="world-canvas"] canvas', { timeout: 60000 });
  await phone.waitForFunction(() => (window.__frames ?? 0) > 10, { timeout: 60000 });
  step = 'celular: chegar à parada 1';
  await at(phone, 1);
  step = 'celular: tocar em Próxima';
  const noWelcome = await phone.evaluate(() => !document.querySelector('[data-testid="welcome"]'));
  await phone.$eval('[data-testid="guide-panel"]', (el) => el.scrollIntoView({ block: 'center' }));
  const next = (await phone.$$('[data-testid="guide-panel"] button'))[1];
  await next.tap();
  await at(phone, 2);
  const fit = await phone.evaluate(() => {
    const p = document.querySelector('[data-testid="guide-panel"]').getBoundingClientRect();
    const heights = [...document.querySelectorAll('[data-testid="guide-panel"] button')].map((b) => b.getBoundingClientRect().height);
    return { panel: Math.round(p.right), scroll: document.documentElement.scrollWidth, vw: innerWidth, minButton: Math.min(...heights), kbd: !!document.querySelector('[data-testid="guide-panel"] kbd'), joystick: !!document.querySelector('[data-testid="joystick"]') };
  });
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/3-celular.png`, fullPage: true });
  check(
    noWelcome && fit.panel <= fit.vw && fit.scroll <= fit.vw && fit.minButton >= 44 && !fit.kbd && fit.joystick,
    'no celular de 390 px, o ?tour=1 começa o tour, o toque em Próxima leva à parada 2, os botões têm 44 px, e nada passa da largura',
    `painel até ${fit.panel}px de ${fit.vw}px, botão de ${Math.round(fit.minButton)}px`,
  );
  await phone.close();

  check(seen.length === TOTAL - 1, 'o tour passou por todas as paradas', seen.join(' '));
  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
} catch (e) {
  check(false, 'e2e interrompido', `${step}: ${e.message}${errors.length ? `; erros na página: ${errors.join(' | ')}` : ''}`);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
  rmSync(OUT, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);

// Prova no Chrome headless, com o build de verdade e teclas e toques reais:
//   1. só pelo teclado: Enter abre a revisão com o foco no cartão; Espaço vira; → e ← respondem; a sessão termina e o
//      Esc fecha com o foco em "Avançar 1 dia";
//   2. o calendário: um dia depois, os 5 que erraram voltam, e os 10 novos seguintes entram;
//   3. o progresso fica no aparelho: recarregar a página mantém o dia e as caixas;
//   4. num celular emulado (toque, 390 px): tocar em Revisar, Virar e Acertei funciona, as teclas somem e nada passa
//      da largura.
// E nenhum erro na página nem requisição a outra origem.
import { existsSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer, { KnownDevices } from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4201;
const URL_ = `http://localhost:${PORT}/`;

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

await build({ logLevel: 'warn', base: '/', build: { outDir: OUT, emptyOutDir: true } });
const server = await preview({ logLevel: 'warn', build: { outDir: OUT }, preview: { port: PORT, strictPort: true } });

let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const errors = [];
  const foreign = new Set();
  const watch = async (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.host !== `localhost:${PORT}` && url.protocol !== 'data:') foreign.add(url.host);
      r.continue();
    });
  };
  const data = (page, id) => page.$eval(`[data-testid=${id}]`, (el) => ({ ...el.dataset }));
  const text = (page, id) => page.$eval(`[data-testid=${id}]`, (el) => el.textContent);
  const focused = (page) => page.evaluate(() => document.activeElement?.dataset.testid ?? document.activeElement?.tagName);
  const boxes = (page) => page.$$eval('[data-testid^=box-]', (els) => els.map((el) => `${el.dataset.testid.slice(4)}:${el.dataset.count}`).join(' '));

  // --- Computador: só o teclado ---
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(URL_, { waitUntil: 'networkidle0' });
  const day0 = (await data(page, 'today')).day;
  check((await data(page, 'session')).fresh === '10', 'abre com 10 cartões novos para hoje', day0);

  // Tab até o "Revisar agora" (o primeiro botão é o do idioma, depois os do calendário).
  for (let i = 0; i < 10 && (await focused(page)) !== 'start'; i++) await page.keyboard.press('Tab');
  check((await focused(page)) === 'start', 'o Tab chega ao "Revisar agora"');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[role=dialog]');
  check((await focused(page)) === 'card', 'Enter abre a revisão com o foco no cartão');
  await page.keyboard.press('ArrowRight');
  check((await text(page, 'review-progress')).includes('1 de 10'), 'a seta antes de virar não responde');
  await page.keyboard.press('Space');
  check((await text(page, 'card-back')).includes('git init'), 'Espaço vira o cartão e mostra o verso');
  await page.keyboard.press('ArrowRight');
  check((await text(page, 'moved')).includes('caixa 2'), '→ marca acertei: o cartão vai para a caixa 2', await text(page, 'moved'));
  for (let i = 1; i < 10; i++) {
    await page.keyboard.press('Space');
    await page.keyboard.press(i < 5 ? 'ArrowRight' : 'ArrowLeft');
  }
  await page.waitForSelector('[data-testid=review-done]');
  check((await text(page, 'review-done')).includes('5 acertos e 5 erros'), 'a sessão termina com o resumo', await text(page, 'review-done'));
  await page.keyboard.press('Escape');
  check(!(await page.$('[role=dialog]')), 'Esc fecha a janela');
  check((await focused(page)) === 'next-day', 'sem nada para hoje, o foco vai para "Avançar 1 dia"', await focused(page));
  check((await boxes(page)) === 'fresh:10 1:5 2:5 3:0 4:0 5:0', 'as caixas: 5 na caixa 1 e 5 na caixa 2', await boxes(page));

  await page.keyboard.press('Enter');
  const day1 = (await data(page, 'today')).day;
  const session1 = await data(page, 'session');
  check(day1 > day0 && session1.due === '5' && session1.fresh === '10', 'um dia depois: os 5 que erraram voltam e entram 10 novos', `${day1} ${JSON.stringify(session1)}`);

  // --- O progresso fica no aparelho ---
  await page.reload({ waitUntil: 'networkidle0' });
  check((await data(page, 'today')).day === day1 && (await boxes(page)) === 'fresh:10 1:5 2:5 3:0 4:0 5:0', 'recarregar mantém o dia e as caixas');
  await page.close();

  // --- Celular: toque ---
  const phone = await browser.newPage();
  await watch(phone);
  await phone.emulate(KnownDevices['iPhone 13']);
  await phone.goto(URL_, { waitUntil: 'networkidle0' });
  await phone.evaluate(() => localStorage.clear());
  await phone.reload({ waitUntil: 'networkidle0' });
  await phone.tap('[data-testid=start]');
  await phone.waitForSelector('[role=dialog]');
  const tapButton = async (name) => {
    const handle = await phone.evaluateHandle((n) => [...document.querySelectorAll('.answers button')].find((b) => b.textContent.includes(n)), name);
    await handle.asElement().tap();
  };
  await tapButton('Virar');
  await tapButton('Acertei');
  check((await text(phone, 'review-progress')).includes('2 de 10'), 'no toque: Virar e Acertei respondem o cartão');
  const coarse = await phone.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const hidden = await phone.$eval('.keys-hint', (el) => getComputedStyle(el).display === 'none');
  check(!coarse || hidden, 'no toque, as teclas não aparecem', `pointer coarse: ${coarse}`);
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 0, 'nada passa da largura do celular', `${overflow}px`);
  await phone.close();

  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
} finally {
  await browser?.close();
  server.httpServer.close();
}

if (failed) process.exit(1);
console.log('e2e ok');

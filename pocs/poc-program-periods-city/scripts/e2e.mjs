// Prova no Chrome headless, com a página e a API de verdade (o PHP embutido serve a pasta da PoC), os cenários da US73:
//   1. a cidade: a cena 3D (WebGL) desenhada do documento, o mapa com 3 bairros e 9 prédios, e o cadeado com o motivo;
//   2. só pelo teclado, como o Caio: as setas no mapa, o E abre o JavaScript travado, o servidor recusa a missão com o
//      que falta, o Esc volta ao prédio, a Lógica concluída emite o certificado e abre o JavaScript;
//   3. pelo clique, como a Bia: tudo fechado, a matrícula no programa abre as disciplinas, e o idioma troca;
//   4. num celular de 390 px (toque): o toque troca a pessoa, os alvos têm 44 px e nada passa da largura.
// E nenhum erro na página nem requisição a outra origem.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { build } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4280 + Math.floor(Math.random() * 600);
const URL_ = `http://127.0.0.1:${PORT}/${OUT}/index.html`;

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

await build({ logLevel: 'warn', base: './', build: { outDir: OUT, emptyOutDir: true } });
const php = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', '.'], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) {
  const up = await fetch(`http://127.0.0.1:${PORT}/public/api/program.php?as=bia`).then((r) => r.ok, () => false);
  if (up) break;
  await sleep(100);
}

let browser;
const errors = [];
const foreign = new Set();
let step = 'abrir o Chrome';
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const watch = async (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.host === `127.0.0.1:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      foreign.add(url.host);
      return r.abort();
    });
  };
  const text = (page, id) => page.$eval(`[data-testid="${id}"]`, (el) => el.textContent ?? '');
  const state = (page, id) => page.$eval(`[data-testid="building-${id}"]`, (el) => el.getAttribute('data-state'));
  const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName ?? '');
  const tabTo = async (page, id) => {
    for (let i = 0; i < 40; i++) {
      if ((await focused(page)) === id) return true;
      await page.keyboard.press('Tab');
    }
    return false;
  };
  const until = (page, fn, arg) => page.waitForFunction(fn, { timeout: 10000 }, arg);

  // ---------------------------------------------------------------- 1. a cidade
  step = 'abrir a página';
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(URL_, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid="map"]');
  await page.waitForSelector('[data-testid="scene"] canvas', { timeout: 20000 });
  const canvas = await page.$eval('[data-testid="scene"] canvas', (c) => ({ w: c.width, h: c.height, label: c.closest('[aria-label]')?.getAttribute('aria-label') ?? '' }));
  check(canvas.w > 300 && canvas.h > 200, '1. a cena 3D da cidade desenha no WebGL', `${canvas.w}x${canvas.h}`);
  const hoods = await page.$$eval('[data-testid="map"] [role="group"]', (g) => g.length);
  const buildings = await page.$$eval('[data-testid="map"] button', (b) => b.length);
  check(hoods === 3 && buildings === 9, '1. o mapa gerado do documento: 3 bairros (um por período) e 9 prédios', `${hoods} e ${buildings}`);
  check((await text(page, 'building-projeto')).includes('com cadeado: falta JavaScript e Banco de dados'), '1. o Projeto final com o cadeado e o motivo');

  // ---------------------------------------------------------------- 2. só pelo teclado
  step = 'o teclado no mapa';
  check(await tabTo(page, 'building-logica'), '2. o Tab chega ao mapa, no primeiro prédio (só ele entra no Tab)');
  await page.keyboard.press('ArrowDown');
  await until(page, () => document.activeElement?.getAttribute('data-testid') === 'building-javascript');
  check((await page.$eval('[data-testid="scene"]', (el) => el.getAttribute('data-selected'))) === 'javascript', '2. a seta para baixo vai ao bairro do 2º período, e a cena seleciona o mesmo prédio');
  await page.keyboard.press('e');
  await page.waitForSelector('[data-testid="panel"]');
  await until(page, () => document.activeElement?.getAttribute('data-testid') === 'close');
  check((await text(page, 'lock-note')).includes('Lógica de programação'), '2. o E abre o JavaScript, com o cadeado e o motivo');
  check(await tabTo(page, 'mission-funcoes'), '2. o Tab chega à missão');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="error"]');
  check((await text(page, 'error')) === 'O servidor recusou: falta concluir Lógica de programação.', '2. o Enter: o servidor recusa a missão travada, com o que falta', await text(page, 'error'));
  await page.keyboard.press('Escape');
  await until(page, () => document.activeElement?.getAttribute('data-testid') === 'building-javascript');
  check(true, '2. o Esc volta ao mapa, no mesmo prédio');

  step = 'concluir a Lógica pelo teclado';
  await page.keyboard.press('ArrowUp');
  await until(page, () => document.activeElement?.getAttribute('data-testid') === 'building-logica');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="panel"]');
  for (const m of ['variaveis', 'condicoes']) {
    check(await tabTo(page, `mission-${m}`), `2. o Tab chega à missão ${m}`);
    await page.keyboard.press('Enter');
    await until(page, (id) => !document.querySelector(`[data-testid="mission-${id}"]`), m);
  }
  await until(page, () => (document.querySelector('[data-testid="status"]')?.textContent ?? '').includes('Certificado emitido: Lógica de programação.'));
  check((await text(page, 'certificates')).includes('Lógica de programação: 40 h.'), '2. a Lógica concluída: o certificado da disciplina, com as horas, anunciado no aviso do leitor de tela');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="map"]');
  check((await state(page, 'javascript')) === 'available' && (await state(page, 'logica')) === 'done', '2. o JavaScript abre, e a Lógica aparece concluída');

  // ---------------------------------------------------------------- 3. o clique, como a Bia
  step = 'a Bia pelo clique';
  await page.click('[data-testid="persona-bia"]');
  await until(page, () => document.querySelector('[data-testid="building-logica"]')?.getAttribute('data-state') === 'enroll');
  check((await text(page, 'enrollment')).includes('Sem matrícula'), '3. a Bia, sem matrícula: as disciplinas fechadas');
  await page.click('[data-testid="enroll"]');
  await until(page, () => document.querySelector('[data-testid="building-logica"]')?.getAttribute('data-state') === 'available');
  check((await state(page, 'projeto')) === 'locked', '3. a matrícula no programa abre as disciplinas, e o pré-requisito continua travando');
  await page.click('[data-testid="lang"]');
  await until(page, () => document.querySelector('h1')?.textContent === 'The program city');
  check((await text(page, 'building-projeto')).includes('locked: needs JavaScript and Databases'), '3. o idioma troca: o motivo do cadeado em inglês');
  await page.click('[data-testid="persona-caio"]');
  await until(page, () => document.querySelector('[data-testid="building-logica"]')?.getAttribute('data-state') === 'done');
  check(true, '3. de volta ao Caio, a Lógica continua concluída (a sessão guarda cada um)');

  // ---------------------------------------------------------------- 4. o celular
  step = 'o celular';
  // Outro visitante (outro contexto, sem o cookie): a demo dele começa do início.
  const phone = await (await browser.createBrowserContext()).newPage();
  await watch(phone);
  await phone.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile' });
  await phone.goto(URL_, { waitUntil: 'networkidle0' });
  await phone.waitForSelector('[data-testid="map"]');
  await phone.tap('[data-testid="persona-bia"]');
  await until(phone, () => document.querySelector('[data-testid="building-logica"]')?.getAttribute('data-state') === 'enroll');
  check(true, '4. o toque troca a pessoa (a Bia)');
  await phone.tap('[data-testid="building-git"]');
  await phone.waitForSelector('[data-testid="panel"]');
  check(true, '4. o toque num prédio do mapa abre a disciplina');
  await phone.tap('[data-testid="close"]');
  await phone.waitForSelector('[data-testid="map"]');
  const small = await phone.$$eval('button, label.persona', (els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent?.trim() || e.tagName));
  check(small.length === 0, '4. os botões, os prédios do mapa e as pessoas têm 44 px de altura', small.join(', '));
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 0, '4. nada passa da largura de 390 px', `${overflow}px`);
} catch (e) {
  check(false, `falhou em: ${step}`, e instanceof Error ? e.message : String(e));
} finally {
  await browser?.close();
  php.kill();
}
check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
process.exit(failed ? 1 : 0);

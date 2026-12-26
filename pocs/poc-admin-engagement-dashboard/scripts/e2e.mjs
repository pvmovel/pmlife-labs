// Prova no Chrome headless, com a página e a API de verdade (o PHP embutido serve a pasta da PoC), os cenários da US80:
//   1. o master: os cartões, o funil com a parada destacada (a Estatística, em "Desvio padrão") e a lista por aluno;
//   2. só pelo teclado: as setas trocam o papel (a autora sem a lista; o tutor com ela), a turma pelo seletor, a busca
//      (o L digitado no campo não troca o idioma), o L troca o idioma e o Enter exporta o CSV;
//   3. o aluno recebe a recusa; pelo clique, o master e o outro curso;
//   4. num celular de 390 px (toque): o toque troca o papel, os alvos têm 44 px e nada passa da largura.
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
  const up = await fetch(`http://127.0.0.1:${PORT}/public/api/engagement.php?role=master`).then((r) => r.ok, () => false);
  if (up) break;
  await sleep(100);
}

let browser;
const errors = [];
const foreign = new Set();
let step = 'abrir o Chrome';
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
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
  const has = (page, sel) => page.$(sel).then((el) => el !== null);
  const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName ?? '');
  const tabTo = async (page, id) => {
    for (let i = 0; i < 40; i++) {
      if ((await focused(page)) === id) return true;
      await page.keyboard.press('Tab');
    }
    return false;
  };
  const rows = (page, id) => page.$$eval(`[data-testid="${id}"] tbody tr`, (trs) => trs.length).catch(() => 0);

  // ---------------------------------------------------------------- 1. o master
  step = 'abrir a página';
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(URL_, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid="dashboard"]');
  check((await text(page, 'card-enrolled')).includes('Matriculados'), '1. o master abre o painel com os cartões', await text(page, 'card-enrolled'));
  const stopRow = await page.$eval('[data-testid="stop-row"] th', (el) => el.textContent);
  check(stopRow === 'Estatística básica' && (await text(page, 'stop-mission')).includes('Desvio padrão'), '1. a parada destacada pelo texto: a Estatística, em "Desvio padrão"', await text(page, 'stop'));
  check((await rows(page, 'learners')) > 20, '1. o master vê a lista por aluno', String(await rows(page, 'learners')));

  // ---------------------------------------------------------------- 2. só pelo teclado
  step = 'trocar o papel pelo teclado';
  check(await tabTo(page, 'role-master'), '2. o Tab chega ao papel');
  await page.keyboard.press('ArrowDown');
  await page.waitForSelector('[data-testid="aggregate-note"]');
  check(!(await has(page, '[data-testid="learners"]')) && (await text(page, 'stop-mission')).includes('Resumir decisões'), '2. seta: a autora vê o Inglês para o trabalho só com os números (parada em "Resumir decisões")');
  await page.keyboard.press('ArrowDown');
  await page.waitForSelector('[data-testid="learners"]');
  check((await page.$eval('[data-testid="course"]', (el) => el.selectedOptions[0].textContent)) === 'Análise de dados', '2. seta: o tutor do Análise de dados, com a lista por aluno');

  step = 'a turma pelo teclado';
  check(await tabTo(page, 'cohort'), '2. o Tab chega à turma');
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="cohorts"] tbody tr').length === 1, { timeout: 10000 });
  check((await page.$eval('[data-testid="cohorts"] tbody th', (el) => el.textContent)) === 'turma-a', '2. a seta no seletor filtra a turma A');

  step = 'a busca pelo teclado';
  check(await tabTo(page, 'search'), '2. o Tab chega à busca');
  await page.keyboard.type('l');
  const filtered = await page.$$eval('[data-testid="learners"] tbody th', (ths) => ths.map((t) => t.textContent ?? ''));
  check(filtered.length > 0 && filtered.every((n) => n.toLowerCase().includes('l')) && (await page.$eval('h1', (el) => el.textContent)) === 'Painel de engajamento', '2. digitar "l" na busca filtra os nomes e não troca o idioma', `${filtered.length} alunos`);
  await page.keyboard.press('Tab');
  await page.keyboard.press('l');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Engagement dashboard', { timeout: 5000 });
  check((await text(page, 'stop')).startsWith('⚠ Biggest drop'), '2. o L fora do campo troca o idioma (o painel em inglês)');
  check(await tabTo(page, 'export'), '2. o Tab chega ao "Export CSV"');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (document.querySelector('[data-testid="status"]')?.textContent ?? '').startsWith('CSV downloaded'), { timeout: 5000 });
  check((await text(page, 'status')).includes('engagement-dados-turma-a-'), '2. o Enter exporta o CSV da turma, e o aviso é lido pelo leitor de tela', await text(page, 'status'));

  // ---------------------------------------------------------------- 3. o aluno e o clique
  step = 'o aluno e o clique';
  await page.click('[data-testid="role-student"]');
  await page.waitForSelector('[data-testid="error"]');
  check((await text(page, 'error')).includes('only the institution master'), '3. o aluno recebe a recusa do servidor (403)');
  await page.click('[data-testid="role-master"]');
  await page.waitForSelector('[data-testid="dashboard"]');
  await page.select('[data-testid="course"]', 'idiomas');
  await page.waitForFunction(() => document.querySelector('[data-testid="stop-row"] th')?.textContent === 'Meetings', { timeout: 10000 });
  check(true, '3. pelo clique: o master troca para o outro curso (a parada nas Reuniões)');

  // ---------------------------------------------------------------- 4. o celular
  step = 'o celular';
  const phone = await browser.newPage();
  await watch(phone);
  await phone.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile' });
  await phone.goto(URL_, { waitUntil: 'networkidle0' });
  await phone.waitForSelector('[data-testid="dashboard"]');
  await phone.tap('[data-testid="role-author"]');
  await phone.waitForSelector('[data-testid="aggregate-note"]');
  check(true, '4. o toque troca o papel (a autora)');
  const small = await phone.$$eval('button, select, input[type="search"], label.role', (els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent?.trim() || e.tagName));
  check(small.length === 0, '4. os botões, os seletores e os papéis têm 44 px de altura', small.join(', '));
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 0, '4. nada passa da largura de 390 px (as tabelas rolam por dentro)', `${overflow}px`);
} catch (e) {
  check(false, `falhou em: ${step}`, e instanceof Error ? e.message : String(e));
} finally {
  await browser?.close();
  php.kill();
}
check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
process.exit(failed ? 1 : 0);

// Prova com teclas, mouse e toque reais no Chrome headless os cenários da US97:
//   1. abre no padrão, com os textos de hoje do produto;
//   2. só pelo teclado: os números 1 a 4 trocam o modelo, e a amostra concorda (das disciplinas, dos blocos, do
//      treinamento); o L troca o idioma;
//   3. no editor, pelo teclado: digitar um nome novo muda a amostra ao vivo, e os números e o L digitados no campo não
//      trocam nada; o campo continua com o foco;
//   4. o nome apagado num idioma: o campo marcado, o problema com o caminho e a amostra com os últimos nomes válidos;
//   5. "Começar de um modelo" pelo teclado (o seletor e o Enter no botão);
//   6. pelo clique: os botões dos modelos e do idioma;
//   7. num celular de 390 px (toque): o toque troca o modelo, os botões têm 44 px, e nada passa da largura.
// E nenhum erro na página nem requisição a outra origem.
import { existsSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4197;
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
      if (url.host === `localhost:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      foreign.add(url.host);
      return r.abort();
    });
  };
  const text = (page, id) => page.$eval(`[data-testid="${id}"]`, (el) => el.textContent);
  const attr = (page, id, name) => page.$eval(`[data-testid="${id}"]`, (el, n) => el.getAttribute(n), name);
  const waitText = (page, id, want) =>
    page.waitForFunction((i, w) => document.querySelector(`[data-testid="${i}"]`)?.textContent === w, { timeout: 10000, polling: 50 }, id, want);

  // ---------------------------------------------------------------- 1. o padrão
  step = 'abrir a página';
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(URL_, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid="app"]');
  check((await text(page, 'sample.portal.courses')) === 'Portal dos cursos', '1. abre no padrão: "Portal dos cursos"');
  check((await text(page, 'status')).includes('Curso e fase'), '1. o status diz o modelo e os nomes', await text(page, 'status'));

  // ---------------------------------------------------------------- 2. os modelos e o idioma, pelo teclado
  step = 'trocar os modelos pelo teclado';
  await page.keyboard.press('2');
  await waitText(page, 'sample.portal.courses', 'Portal das disciplinas');
  check((await text(page, 'sample.goals.phaseDone')) === 'Aula concluída: todas as missões feitas.', '2. tecla 2 (universidade): "Portal das disciplinas" e "Aula concluída"');
  await page.keyboard.press('3');
  await waitText(page, 'sample.portal.phases', 'Portal dos blocos');
  check((await text(page, 'sample.keys.back')) === 'voltar uma cidade: do bloco para a cidade da matéria, e dela para a sede', '2. tecla 3 (preparatório): os gêneros misturados, "do bloco" e "da matéria"');
  await page.keyboard.press('4');
  await waitText(page, 'sample.goals.title', 'Metas do módulo');
  check((await text(page, 'sample.portal.empty')) === 'Nenhum treinamento disponível.', '2. tecla 4 (corporativo): "Metas do módulo" e "Nenhum treinamento disponível."');
  await page.keyboard.press('l');
  await waitText(page, 'sample.portal.courses', 'Trainings portal');
  check((await attr(page, 'app', 'lang')) === 'en-US', '2. tecla L: a página e a amostra em inglês ("Trainings portal")');
  await page.keyboard.press('l');
  await page.keyboard.press('1');
  await waitText(page, 'sample.portal.courses', 'Portal dos cursos');
  check(true, '2. L de novo e tecla 1: de volta ao português e ao padrão');

  // ---------------------------------------------------------------- 3. o editor pelo teclado
  step = 'digitar no editor';
  await page.keyboard.press('2');
  await waitText(page, 'sample.portal.courses', 'Portal das disciplinas');
  await page.focus('[data-testid="course-ptOne"]');
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type('turma 2L');
  await page.focus('[data-testid="course-ptOther"]');
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type('turmas 3L');
  await waitText(page, 'sample.portal.courses', 'Portal das turmas 3L');
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
  check(focused === 'course-ptOther', '3. digitar muda a amostra ao vivo, e o campo continua com o foco', `foco em ${focused}`);
  check((await attr(page, 'app', 'data-model')) === 'university' && (await attr(page, 'app', 'lang')) === 'pt-BR', '3. o 2, o 3 e o L digitados no campo não trocam o modelo nem o idioma');
  check((await text(page, 'status')).startsWith('Rascunho do editor'), '3. o status diz que é o rascunho do editor', await text(page, 'status'));

  // ---------------------------------------------------------------- 4. o problema
  step = 'apagar um nome';
  await page.focus('[data-testid="phase-enOther"]');
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.waitForSelector('[data-testid="phase-enOther"][aria-invalid="true"]', { timeout: 10000 });
  const problems = await text(page, 'problems');
  check(problems.includes('TEXT_KEY_MISSING') && problems.includes('/texts/en-US/labels.phase.other'), '4. o problema aparece com o código e o caminho', problems.slice(0, 80));
  check(!!(await page.$('[data-testid="preview-stale"]')) && (await text(page, 'sample.portal.phases')) === 'Portal das aulas', '4. a amostra avisa e fica com os últimos nomes válidos');

  // ---------------------------------------------------------------- 5. "Começar de um modelo" pelo teclado
  step = 'começar de um modelo';
  await page.focus('[data-testid="start-model"]');
  await page.select('[data-testid="start-model"]', 'prep');
  await page.focus('[data-testid="start-apply"]');
  await page.keyboard.press('Enter');
  await waitText(page, 'sample.portal.phases', 'Portal dos blocos');
  const prepField = await page.$eval('[data-testid="phase-ptOne"]', (el) => el.value);
  check(prepField === 'bloco' && !(await page.$('[data-testid="preview-stale"]')), '5. o seletor e o Enter em "Começar" preenchem os campos e limpam o problema', prepField);

  // ---------------------------------------------------------------- 6. pelo clique
  step = 'clicar';
  await page.click('[data-testid="model-corporate"]');
  await waitText(page, 'sample.goals.title', 'Metas do módulo');
  await page.click('[data-testid="language"]');
  await waitText(page, 'sample.goals.title', 'Module goals');
  check(true, '6. o clique troca o modelo e o idioma ("Module goals")');
  await page.close();

  // ---------------------------------------------------------------- 7. o celular
  step = 'o celular';
  const phone = await browser.newPage();
  await watch(phone);
  await phone.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile' });
  await phone.goto(URL_, { waitUntil: 'networkidle0' });
  await phone.waitForSelector('[data-testid="app"]');
  await phone.tap('[data-testid="model-university"]');
  await waitText(phone, 'sample.portal.courses', 'Portal das disciplinas');
  check(true, '7. o toque no botão troca o modelo');
  const sizes = await phone.$$eval('button', (bs) => bs.map((b) => b.getBoundingClientRect().height));
  check(sizes.every((h) => h >= 44), '7. todo botão tem pelo menos 44 px de altura', `menor: ${Math.min(...sizes).toFixed(0)} px`);
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 0, '7. nada passa da largura de 390 px', `${overflow} px a mais`);
  await phone.close();
} catch (e) {
  check(false, `o passo "${step}" falhou`, e.message);
} finally {
  await browser?.close();
  await new Promise((r) => server.httpServer.close(r));
}

check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
process.exit(failed ? 1 : 0);

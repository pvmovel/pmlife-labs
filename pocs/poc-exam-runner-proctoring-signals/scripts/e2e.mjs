// Prova no Chrome headless, com a página e a API de verdade (o PHP embutido serve a pasta da PoC), os cenários da US99:
//   1. só pelo teclado, no modo prova: o Tab e o Espaço respondem, o N avança, o F marca a dúvida, o X risca, o P pausa
//      e retoma, o envio pede confirmação, e nenhuma resposta da API leva o gabarito antes do envio; o resultado leva à
//      sala do assunto errado pelo Enter;
//   2. outro aparelho: a segunda aba assume a prova, a primeira mostra o aviso e pode continuar ali;
//   3. o professor vê a troca de aparelho e a saída da aba em texto, sem veredito;
//   4. o tempo da questão acaba no servidor (o relâmpago, 20 s): a questão fecha, a tela avança e o leitor de tela ouve;
//   5. pelo clique, o modo estudo: a resposta certa e a justificativa logo depois;
//   6. num celular de 390 px (toque): os alvos têm 44 px e nada passa da largura.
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
  const up = await fetch(`http://127.0.0.1:${PORT}/public/api/exam.php`).then((r) => r.ok, () => false);
  if (up) break;
  await sleep(100);
}

let browser;
const errors = [];
const foreign = new Set();
let step = 'abrir o Chrome';
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const apiBodies = [];
  const watch = async (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.host === `127.0.0.1:${PORT}` || url.protocol === 'data:' || url.protocol === 'blob:') return r.continue();
      foreign.add(url.host);
      return r.abort();
    });
    page.on('response', async (r) => {
      if (r.url().includes('/api/exam.php') && r.request().method() === 'POST') apiBodies.push(await r.text().catch(() => ''));
    });
  };
  const text = (page, id) => page.$eval(`[data-testid="${id}"]`, (el) => el.textContent ?? '');
  const label = (page, id) => page.$eval(`[data-testid="${id}"]`, (el) => el.getAttribute('aria-label') ?? '');
  const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName ?? '');
  const tabTo = async (page, id) => {
    for (let i = 0; i < 60; i++) {
      if ((await focused(page)) === id) return true;
      await page.keyboard.press('Tab');
    }
    return false;
  };
  const waitText = (page, id, part, timeout = 10000) =>
    page.waitForFunction((i, p) => (document.querySelector(`[data-testid="${i}"]`)?.textContent ?? '').includes(p), { timeout }, id, part);

  // ---------------------------------------------------------------- 1. só pelo teclado, no modo prova
  step = 'abrir a página';
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(URL_, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid="list"]');
  check((await text(page, 'list')).includes('Simulado: Git, SQL e Docker'), '1. a lista dos simulados');

  step = 'começar pelo teclado';
  check(await tabTo(page, 'start-prova-dev'), '1. o Tab chega ao "Começar" da prova');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="question-heading"]');
  check((await focused(page)) === 'question-heading', '1. o foco vai ao título da questão', await text(page, 'question-heading'));
  check((await text(page, 'clock-total')).length > 0 && (await text(page, 'clock-question')).length > 0, '1. os dois relógios do servidor', `${await text(page, 'clock-total')} · ${await text(page, 'clock-question')}`);

  step = 'responder pelo teclado';
  // As alternativas também saem embaralhadas pela semente: o Tab entra no grupo pela primeira da tela, seja qual for.
  let option = '';
  for (let i = 0; i < 60 && !option.startsWith('option-'); i++) {
    await page.keyboard.press('Tab');
    option = await focused(page);
  }
  check(option.startsWith('option-'), '1. o Tab chega à alternativa', option);
  await page.keyboard.press('Space');
  await page.waitForSelector('[data-testid="saved"]');
  check((await label(page, 'map-1')).includes('respondida'), '1. o Espaço responde, e o mapa diz "respondida"', await label(page, 'map-1'));
  await page.keyboard.press('x');
  await page.waitForSelector(`[data-testid="strike-${option.slice('option-'.length)}"][aria-pressed="true"]`);
  check(true, '1. o X risca a alternativa em foco (aria-pressed)');
  await page.keyboard.press('n');
  await waitText(page, 'question-heading', 'Questão 2');
  check(true, '1. o N avança para a questão 2');
  await page.keyboard.press('f');
  await page.waitForFunction(() => (document.querySelector('[data-testid="map-2"]')?.getAttribute('aria-label') ?? '').includes('dúvida'));
  check(true, '1. o F marca a dúvida, e o mapa diz', await label(page, 'map-2'));
  await page.keyboard.press('p');
  await page.waitForSelector('[data-testid="paused"]');
  check(await page.$eval('[data-testid="question"] fieldset', (el) => el.disabled), '1. o P pausa a prova, e a questão trava');
  await page.keyboard.press('p');
  await page.waitForFunction(() => !document.querySelector('[data-testid="paused"]'));
  check(true, '1. o P retoma');

  step = 'enviar pelo teclado';
  const leaked = apiBodies.filter((b) => /"key"|"rationale"/.test(b));
  check(apiBodies.length > 0 && leaked.length === 0, '1. nenhuma resposta da API leva o gabarito nem a justificativa antes do envio', `${apiBodies.length} respostas`);
  check(await tabTo(page, 'submit'), '1. o Tab chega ao "Enviar"');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="confirm"]');
  check((await focused(page)) === 'confirm-yes', '1. a confirmação recebe o foco', await text(page, 'confirm'));
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="result"]');
  check(/^\d de 6 /.test(await text(page, 'score')), '1. o resultado: a nota calculada no servidor', await text(page, 'score'));
  check(!(await text(page, 'result')).includes('A resposta certa'), '1. no modo prova, o resultado não mostra a resposta certa');
  const roomId = await page.$eval('[data-testid="rooms"] button', (el) => el.getAttribute('data-testid'));
  check(await tabTo(page, roomId), '1. o Tab chega a "Ir para" a sala de uma questão errada', roomId);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="here"]');
  check((await text(page, 'here')).startsWith('Você está em'), '1. o Enter leva à sala', await text(page, 'here'));

  // ---------------------------------------------------------------- 2. outro aparelho
  step = 'outro aparelho';
  await page.click('[data-testid="back-to-result"]');
  await page.click('[data-testid="back-to-list"]');
  await page.click('[data-testid="start-prova-dev"]');
  await page.waitForSelector('[data-testid="question-heading"]');
  await page.evaluate(() => {
    // a aba some e volta: o sinal vai junto com o próximo pedido
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new document.defaultView.Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });
  const other = await browser.newPage();
  await watch(other);
  await other.setViewport({ width: 1280, height: 900 });
  await other.goto(`${URL_}?aparelho=novo&simulado=prova-dev`, { waitUntil: 'networkidle0' });
  await other.waitForSelector('[data-testid="question-heading"]');
  check(true, '2. a segunda aba (outro aparelho) abre a mesma prova');
  await page.bringToFront();
  await page.keyboard.press('f');
  await page.waitForSelector('[data-testid="moved"]');
  check((await text(page, 'moved')).includes('A prova continua em outro aparelho'), '2. a primeira aba mostra o aviso, sem a questão');
  await page.click('[data-testid="takeover"]');
  await page.waitForSelector('[data-testid="question-heading"]');
  check(true, '2. "Continuar aqui" devolve a prova à primeira aba');
  await other.close();

  // ---------------------------------------------------------------- 3. o professor
  step = 'o professor';
  await page.click('[data-testid="role-teacher"]');
  await page.waitForSelector('[data-testid="attempts"]');
  const signals = await page.$$eval('[data-testid="signals"]', (tds) => tds.map((td) => td.textContent ?? ''));
  check(signals.some((s) => s.includes('trocou de aparelho 2 vezes') && s.includes('saiu da aba 1 vezes')), '3. a tentativa do visitante: as trocas de aparelho e a saída da aba, em texto', signals.find((s) => s.includes('trocou')) ?? '');
  check(signals.length >= 4, '3. junto com os alunos fictícios', `${signals.length} tentativas`);
  const teacher = await text(page, 'teacher');
  check(teacher.includes('não prova de fraude') && !/fraudou|suspeit/i.test(teacher), '3. os sinais são indícios, sem veredito');

  // ---------------------------------------------------------------- 4. o tempo da questão acaba
  step = 'o tempo da questão';
  await page.click('[data-testid="role-student"]');
  await page.waitForSelector('[data-testid="question-heading"]');
  check(true, '3. de volta ao aluno, a prova em andamento continua');
  await page.click('[data-testid="submit"]');
  await page.click('[data-testid="confirm-yes"]');
  await page.waitForSelector('[data-testid="result"]');
  await page.click('[data-testid="back-to-list"]');
  await page.waitForSelector('[data-testid="start-relampago"]');
  await page.click('[data-testid="start-relampago"]');
  await page.waitForSelector('[data-testid="question-heading"]');
  check((await text(page, 'question')).includes('A cópia do enunciado está bloqueada'), '4. o relâmpago bloqueia a cópia do enunciado');
  await waitText(page, 'question-heading', 'Questão 2', 30000);
  check((await text(page, 'announce')).includes('O tempo da questão acabou. Agora a questão 2.'), '4. depois de 20 s, o servidor fecha a questão e a tela avança; o leitor de tela ouve', await text(page, 'announce'));
  check((await label(page, 'map-1')).includes('fechada') && (await page.$eval('[data-testid="map-1"]', (el) => el.disabled)), '4. a questão 1 fica fechada e não reabre', await label(page, 'map-1'));

  // ---------------------------------------------------------------- 5. pelo clique, o modo estudo
  step = 'o modo estudo';
  await page.click('[data-testid="submit"]');
  await page.click('[data-testid="confirm-yes"]');
  await page.waitForSelector('[data-testid="result"]');
  await page.click('[data-testid="back-to-list"]');
  await page.click('[data-testid="start-estudo-produto"]');
  await page.waitForSelector('[data-testid="question-heading"]');
  await page.click('[data-testid="option-a"]');
  await page.waitForSelector('[data-testid="feedback"]');
  check(/^(Certo\.|Errado\. A resposta certa: )/.test(await text(page, 'feedback')), '5. o clique responde, e vem o certo ou errado com a justificativa', (await text(page, 'feedback')).slice(0, 60));
  check(await page.$eval('[data-testid="question"] fieldset', (el) => el.disabled), '5. a questão respondida trava no modo estudo');

  // ---------------------------------------------------------------- 6. o celular
  step = 'o celular';
  const phone = await browser.newPage();
  await watch(phone);
  await phone.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile' });
  await phone.goto(URL_, { waitUntil: 'networkidle0' });
  await phone.waitForSelector('[data-testid="reset"]');
  await phone.tap('[data-testid="reset"]');
  await phone.waitForSelector('[data-testid="start-prova-dev"]');
  await phone.tap('[data-testid="start-prova-dev"]');
  await phone.waitForSelector('[data-testid="question-heading"]');
  await phone.tap('[data-testid="option-a"]');
  await phone.waitForSelector('[data-testid="saved"]');
  check(true, '6. o toque começa a prova e responde');
  const small = await phone.$$eval('button, select, .option label', (els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent?.trim() || e.tagName));
  check(small.length === 0, '6. os botões, o mapa e as alternativas têm 44 px de altura', small.join(', '));
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 0, '6. nada passa da largura de 390 px', `${overflow}px`);
} catch (e) {
  check(false, `falhou em: ${step}`, e instanceof Error ? e.message : String(e));
} finally {
  await browser?.close();
  php.kill();
}
check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
process.exit(failed ? 1 : 0);

// Prova no Chrome headless, com o build de verdade e teclas reais:
//   1. só pelo teclado: o primeiro Tab chega ao "Pular para o conteúdo", o Enter leva ao conteúdo, o Tab chega ao
//      simulador, os campos se preenchem pelo teclado, o Enter calcula e a seta para cima soma um passo;
//   2. a prévia do LinkedIn: as meta tags Open Graph estão no HTML (sem JavaScript) e a imagem, com hash no nome, abre;
//   3. num celular emulado (390 px), nada passa da largura (a tabela rola dentro da própria caixa).
// E nenhum erro na página nem requisição a outra origem.
import { existsSync } from 'node:fs';
import { build, preview } from 'vite';
import puppeteer, { KnownDevices } from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4202;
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
  // --- A prévia do link: o HTML cru, como o robô do LinkedIn lê (sem rodar JavaScript) ---
  const html = await (await fetch(URL_)).text();
  const meta = (property) => html.match(new RegExp(`<meta (?:property|name)="${property}" content="([^"]*)"`))?.[1];
  const ogImage = meta('og:image');
  check(Boolean(meta('og:title')) && Boolean(meta('og:description')), 'o HTML traz og:title e og:description');
  check(/^\/assets\/og-card-[\w-]+\.png$/.test(ogImage ?? ''), 'a og:image tem hash no nome (cache imutável)', ogImage);
  const image = ogImage ? await fetch(new URL(ogImage, URL_)) : null;
  check(image?.ok && image.headers.get('content-type') === 'image/png', 'a imagem da prévia abre como PNG');
  check(meta('twitter:image') === ogImage && meta('twitter:card') === 'summary_large_image', 'o cartão grande também para o X e outras redes');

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
  const focused = (page) => page.evaluate(() => document.activeElement?.dataset.testid ?? document.activeElement?.id ?? document.activeElement?.tagName);
  const attr = (page, id, name) => page.$eval(`[data-testid=${id}]`, (el, n) => el.getAttribute(n), name);
  const typeInto = async (page, value) => {
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('Control');
    await page.keyboard.type(value);
  };

  // --- Computador: só o teclado ---
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(URL_, { waitUntil: 'networkidle0' });
  await page.keyboard.press('Tab');
  check((await focused(page)) === 'skip', 'o primeiro Tab chega ao "Pular para o conteúdo"');
  await page.keyboard.press('Enter');
  check((await focused(page)) === 'main', 'Enter leva o foco ao conteúdo', await focused(page));

  let steps = 0;
  while ((await focused(page)) !== 'input-sales' && steps++ < 40) await page.keyboard.press('Tab');
  check((await focused(page)) === 'input-sales', 'o Tab chega ao simulador', `${steps} Tabs`);
  await typeInto(page, '100000');
  await page.keyboard.press('Tab');
  check((await focused(page)) === 'input-mau', 'o Tab passa às vendas e aos alunos');
  await typeInto(page, '400');
  await page.keyboard.press('Enter');
  check((await attr(page, 'verdict', 'data-recommended')) === 'pro', 'Enter calcula: com R$ 100 mil e 400 alunos, o Pro sai mais barato');
  check((await attr(page, 'result', 'aria-live')) === 'polite', 'o resultado é anunciado ao leitor de tela');
  check((await attr(page, 'cost-free', 'data-fits')) === 'false', 'o Free aparece como fora da cota');
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowUp');
  const mau = await page.$eval('[data-testid=input-mau]', (el) => el.value);
  check(mau === '600' && (await attr(page, 'cost-growth', 'data-fits')) === 'false', 'a seta para cima soma 10 alunos e recalcula na hora', mau);

  await page.focus('[data-testid=language]');
  await page.keyboard.press('Enter');
  const lang = await page.evaluate(() => document.documentElement.lang);
  const title = await page.title();
  check(lang === 'en-US' && title.startsWith('Project portal'), 'o idioma troca o lang e o título da aba', `${lang} · ${title}`);
  await page.close();

  // --- Celular: 390 px ---
  const phone = await browser.newPage();
  await watch(phone);
  await phone.emulate(KnownDevices['iPhone 13']);
  await phone.goto(URL_, { waitUntil: 'networkidle0' });
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 0, 'nada passa da largura do celular', `${overflow}px`);
  const tableScrolls = await phone.$eval('.table-wrap', (el) => el.scrollWidth > el.clientWidth);
  check(tableScrolls, 'a tabela dos planos rola dentro da própria caixa');
  await phone.close();

  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem', [...foreign].join(', '));
} finally {
  await browser?.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);

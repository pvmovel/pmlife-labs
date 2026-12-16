// Prova no Chrome headless, com o build de verdade, o pdf.js de verdade e teclas e toques reais:
//   1. o bundle: a página abre sem baixar nada do pdf.js (nem o leitor, nem o worker, nem as fontes); os tamanhos
//      medidos (gzip) do bundle inicial, do chunk do leitor e do worker saem no log;
//   2. o slide, só pelo teclado: Tab e Enter abrem, o foco vai para a página, → três vezes mostra a página 4 (Gherkin
//      da US63), o desenho não está em branco e a camada de texto tem o texto da página; o worker veio com hash;
//   3. onde parou: fechar e reabrir, e recarregar a página, voltam à página 4;
//   4. a rolagem (a apostila): abre no modo do autor; o índice leva ao capítulo 3 (página 7); + aumenta o zoom e a
//      página cresce; End vai à 12; só as páginas perto da tela ficam desenhadas (memória); a busca do navegador acha
//      o texto da camada de texto; trocar para o slide mantém a página;
//   5. o baixar: sem o campo do autor não há botão; com ele, o botão aponta para o PDF com hash;
//   6. no celular (iPhone 13 emulado): o leitor ocupa a tela inteira, o deslize para a esquerda avança, a pinça
//      aumenta o zoom e nada passa da largura.
// E nenhum erro na página nem requisição a outra origem.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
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

// --- 1. Os tamanhos (gzip) ---
const assets = readdirSync(`${OUT}/assets`);
const gz = (name) => (name ? gzipSync(readFileSync(`${OUT}/assets/${name}`)).length : 0);
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const html = readFileSync(`${OUT}/index.html`, 'utf8');
const initial = assets.filter((a) => html.includes(`/assets/${a}`) && a.endsWith('.js'));
const readerChunks = assets.filter((a) => /^(PdfReader|pdfjsSource)-.*\.js$/.test(a));
const worker = assets.find((a) => /^pdf\.worker\.min-[\w-]+\.mjs$/.test(a));
const initialGz = initial.reduce((s, a) => s + gz(a), 0);
const readerGz = readerChunks.reduce((s, a) => s + gz(a), 0);
console.log(`ℹ️  bundle inicial: ${kb(initialGz)} gzip (${initial.join(', ')})`);
console.log(`ℹ️  leitor sob demanda: ${kb(readerGz)} gzip (${readerChunks.join(', ')})`);
console.log(`ℹ️  worker do pdf.js: ${kb(gz(worker))} gzip (${worker})`);
check(initial.length > 0 && readerChunks.length === 2 && !!worker, 'o build separa o bundle inicial, o leitor e o worker');
check(!initial.some((a) => /pdf/i.test(a)), 'nenhum arquivo do pdf.js no bundle inicial', initial.join(', '));

let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const errors = [];
  const foreign = new Set();
  const requested = [];
  const watch = async (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.host !== `localhost:${PORT}` && url.protocol !== 'data:' && url.protocol !== 'blob:') foreign.add(url.host);
      requested.push(url.pathname);
      r.continue();
    });
  };
  const status = (page) => page.$eval('[data-testid=page-status]', (el) => ({ page: Number(el.dataset.page), mode: el.dataset.mode, text: el.textContent }));
  const focused = (page) => page.evaluate(() => document.activeElement?.dataset.testid ?? document.activeElement?.tagName);
  const rendered = (page, n) =>
    page.waitForFunction((p) => document.querySelector(`[data-testid=viewer] .pdf-page[data-page="${p}"][data-rendered=true]`), { timeout: 15000 }, n);
  const textOf = (page, n) => page.$eval(`[data-testid=viewer] .pdf-page[data-page="${n}"] .textLayer`, (el) => el.textContent);
  /** Quantos pixels escuros (o texto) há no desenho da página: 0 é página em branco. */
  const inkOf = (page, n) =>
    page.$eval(`[data-testid=viewer] .pdf-page[data-page="${n}"] canvas`, (c) => {
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let ink = 0;
      for (let i = 0; i < data.length; i += 16) if (data[i] < 100 && data[i + 1] < 100) ink++;
      return ink;
    });
  const pdfjsRequests = () => requested.filter((p) => /pdf\.worker|pdfjsSource|PdfReader|pdfjs-\d/.test(p));

  // --- 2. Computador: só o teclado ---
  const page = await browser.newPage();
  await watch(page);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(URL_, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle0' });
  check(pdfjsRequests().length === 0, 'Gherkin: com o campus carregado e nenhum PDF aberto, o pdf.js não foi baixado', pdfjsRequests().join(', '));
  check((await page.$eval('[data-testid=pdfjs-status]', (el) => el.dataset.loaded)) === 'false', 'a página diz que o pdf.js ainda não veio');

  for (let i = 0; i < 10 && (await focused(page)) !== 'open-slides'; i++) await page.keyboard.press('Tab');
  check((await focused(page)) === 'open-slides', 'o Tab chega ao "Abrir" dos slides');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=page-status]', { timeout: 15000 });
  await rendered(page, 1);
  check((await focused(page)) === 'viewer', 'Enter abre o leitor com o foco na página', await focused(page));
  check((await status(page)).mode === 'slide', 'os slides abrem no modo slide (o modo do autor)');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await rendered(page, 4);
  const s4 = await status(page);
  check(s4.page === 4 && s4.text.includes('4 de 12'), 'Gherkin: em modo slide, → três vezes mostra a página 4', s4.text);
  check((await inkOf(page, 4)) > 50, 'o desenho da página tem conteúdo (não está em branco)', `${await inkOf(page, 4)} amostras escuras`);
  check((await textOf(page, 4)).includes('Slide 4 de 12'), 'a camada de texto tem o texto da página (leitor de tela e busca)', (await textOf(page, 4)).slice(0, 40));
  const workerReq = requested.find((p) => /pdf\.worker\.min-[\w-]+\.mjs$/.test(p));
  check(!!workerReq, 'ao abrir, o worker veio do próprio site, com hash no nome', workerReq);
  await page.keyboard.press('PageUp');
  check((await status(page)).page === 3, 'PageUp volta uma página');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('Escape');
  check(!(await page.$('[role=dialog]')), 'Esc fecha o leitor');
  check((await focused(page)) === 'open-slides', 'o foco volta ao botão que abriu', await focused(page));
  check((await page.$eval('[data-testid=pdfjs-status]', (el) => el.dataset.loaded)) === 'true', 'a página passa a dizer que o pdf.js veio');

  // --- 3. Onde parou ---
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=page-status]');
  check((await status(page)).page === 4, 'fechar e reabrir volta à página 4');
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'networkidle0' });
  await page.click('[data-testid=open-slides]');
  await page.waitForSelector('[data-testid=page-status]', { timeout: 15000 });
  await rendered(page, 4);
  check((await status(page)).page === 4, 'recarregar a página e reabrir volta à página 4 (guardada no aparelho)');
  await page.keyboard.press('Escape');

  // --- 4. A rolagem: a apostila ---
  await page.click('[data-testid=open-apostila]');
  await page.waitForSelector('[data-testid=page-status]', { timeout: 15000 });
  await rendered(page, 1);
  check((await status(page)).mode === 'scroll' && (await status(page)).page === 1, 'a apostila abre na rolagem (o modo do autor), na página 1');
  check((await textOf(page, 1)).includes('1. O que é controle de versão'), 'a camada de texto da apostila tem o título do capítulo');
  await page.click('[data-testid=outline-toggle]');
  const outline = await page.$$eval('[data-testid=outline-item]', (els) => els.map((e) => e.textContent));
  check(outline.length === 4 && outline[2].startsWith('3. Commits e histórico'), 'o índice lista os 4 capítulos dos marcadores do PDF', outline.join(' | '));
  const items = await page.$$('[data-testid=outline-item]');
  await items[2].click();
  await rendered(page, 7);
  const scrolled = await page.$eval('[data-testid=viewer]', (el) => el.scrollTop);
  check((await status(page)).page === 7 && scrolled > 0, 'o capítulo 3 do índice leva à página 7', `scrollTop ${scrolled}`);
  check((await focused(page)) === 'viewer', 'depois do índice, o foco volta à página (as setas rolam)');
  const width100 = await page.$eval('.pdf-page[data-page="7"]', (el) => el.getBoundingClientRect().width);
  await page.keyboard.press('+');
  await page.waitForFunction(() => document.querySelector('[data-testid=zoom-value]')?.textContent === '125%');
  await rendered(page, 7);
  const width125 = await page.$eval('.pdf-page[data-page="7"]', (el) => el.getBoundingClientRect().width);
  check(Math.abs(width125 / width100 - 1.25) < 0.02 && (await status(page)).page === 7, '+ aumenta o zoom para 125%, a página cresce e continua na 7', `${Math.round(width100)} → ${Math.round(width125)} px`);
  await page.keyboard.press('-');
  await page.keyboard.press('End');
  await rendered(page, 12);
  check((await status(page)).page === 12, 'End vai à última página');
  const drawn = await page.$$eval('.pdf-page canvas', (cs) => cs.filter((c) => c.width > 0).length);
  check(drawn > 0 && drawn < 12, 'só as páginas perto da tela ficam desenhadas (as outras liberam a memória)', `${drawn} de 12`);
  // O Ctrl+F do navegador acha o texto das páginas desenhadas (a da tela e as vizinhas); as distantes, descartadas para
  // poupar memória, não entram na busca (limite registrado no README).
  const found = await page.evaluate(() => window.find('4. Branches e merge (continuação)', false, false, true));
  check(found, 'a busca do navegador acha o texto da página na tela (Ctrl+F)');
  await page.click('[data-testid=mode-slide]');
  await rendered(page, 12);
  check((await status(page)).mode === 'slide' && (await status(page)).page === 12, 'trocar para o slide mantém a página');
  check(!(await page.$('[data-testid=download]')), 'sem o campo do autor, não há botão de baixar');
  await page.keyboard.press('Escape');

  // --- 5. O baixar ligado pelo autor ---
  await page.click('[data-testid=allow-download]');
  await page.click('[data-testid=open-apostila]');
  await page.waitForSelector('[data-testid=download]', { timeout: 15000 });
  const href = await page.$eval('[data-testid=download]', (a) => a.getAttribute('href'));
  check(/apostila-ficticia-[\w-]+\.pdf$/.test(href), 'com o campo ligado, o botão "Baixar PDF" aponta para o PDF com hash', href);
  await page.keyboard.press('Escape');
  await page.close();

  // --- 6. Celular: toque ---
  const phone = await browser.newPage();
  await watch(phone);
  await phone.emulate(KnownDevices['iPhone 13']);
  await phone.goto(URL_, { waitUntil: 'networkidle0' });
  await phone.evaluate(() => localStorage.clear());
  await phone.reload({ waitUntil: 'networkidle0' });
  await phone.tap('[data-testid=open-slides]');
  await phone.waitForSelector('[data-testid=page-status]', { timeout: 15000 });
  await rendered(phone, 1);
  const full = await phone.$eval('.dialog.reader', (d) => ({ w: d.getBoundingClientRect().width, h: d.getBoundingClientRect().height, vw: innerWidth, vh: innerHeight }));
  check(Math.abs(full.w - full.vw) < 2 && Math.abs(full.h - full.vh) < 2, 'no celular, o leitor ocupa a tela inteira', `${full.w}×${full.h} de ${full.vw}×${full.vh}`);
  const box = await phone.$eval('[data-testid=viewer]', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  // O deslize na velocidade de um dedo (200 px em ~160 ms, com uma pausa antes de soltar). Um salto de 100 px num
  // evento só é um "arremesso" (fling) para o Chrome, que então suprime o toque seguinte, de propósito: no celular, o
  // toque durante um arremesso só o interrompe. Medido: 3 a 4 de 8 toques perdidos com o salto, nenhum assim.
  await phone.touchscreen.touchStart(box.x + 100, box.y);
  for (let i = 1; i <= 10; i++) {
    await phone.touchscreen.touchMove(box.x + 100 - i * 20, box.y + i);
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  await new Promise((resolve) => setTimeout(resolve, 120));
  await phone.touchscreen.touchEnd();
  await rendered(phone, 2);
  check((await status(phone)).page === 2, 'o deslize para a esquerda passa para a página 2');
  const coarse = await phone.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const hidden = await phone.$eval('.keys-hint', (el) => getComputedStyle(el).display === 'none');
  check(!coarse || hidden, 'no toque, as teclas não aparecem', `pointer coarse: ${coarse}`);
  await phone.tap('[data-testid=mode-scroll]');
  const toScroll = await phone
    .waitForFunction(() => document.querySelector('[data-testid=page-status]')?.dataset.mode === 'scroll', { timeout: 5000 })
    .then(() => true, () => false);
  check(toScroll, 'depois do deslize, o toque no botão "rolagem" troca o modo', await status(phone).then((s) => s.mode));
  if (!toScroll) throw new Error('o toque no botão não trocou o modo; o resto do roteiro do celular depende dele');
  await rendered(phone, 2);
  const client = await phone.createCDPSession();
  const vbox = await phone.$eval('[data-testid=viewer]', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const touch = (type, d) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: vbox.x - d, y: vbox.y, id: 1 }, { x: vbox.x + d, y: vbox.y, id: 2 }],
    });
  await touch('touchStart', 40);
  for (const d of [55, 70, 85]) await touch('touchMove', d);
  await touch('touchEnd', 0);
  await phone.waitForFunction(() => document.querySelector('[data-testid=zoom-value]')?.textContent !== '100%', { timeout: 5000 }).catch(() => undefined);
  const zoom = await phone.$eval('[data-testid=zoom-value]', (el) => el.textContent);
  check(zoom === '200%', 'a pinça (os dedos abrindo ao dobro) aumenta o zoom', zoom);
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 0, 'nada passa da largura do celular', `${overflow}px`);
  await phone.close();

  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhuma requisição a outra origem (nada de CDN)', [...foreign].join(', '));
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

process.exit(failed ? 1 : 0);

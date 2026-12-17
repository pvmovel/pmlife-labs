// Prova no Chrome headless, com o build de verdade, os workers e os WASM de verdade, e teclas e toques reais:
//   1. os tamanhos (gzip) do bundle inicial, do editor, do realce de cada linguagem, do SQLite e do Pyodide saem no log;
//      a página abre sem baixar nada do editor nem dos runners;
//   2. SQL, só pelo teclado (Gherkin "SQL roda no aparelho"): Tab e Enter abrem, o foco vai para o editor, Ctrl+Enter
//      roda o SELECT e o resultado aparece; a única coisa que chega ao servidor é o próprio SQLite (estático, GET), e a
//      segunda execução não faz pedido nenhum; a CTE recursiva infinita para no limite com a página respondendo;
//      Esc no editor não fecha, Esc e Tab saem do editor, Esc fora dele fecha;
//   3. JavaScript (Gherkin "Laço infinito não trava o campus"): o código roda numa origem opaca (sem o localStorage do
//      site); while(true) para no limite e a página continua desenhando; a solução aparece na 3ª execução errada; o
//      rascunho volta ao reabrir e ao recarregar; "Recomeçar" volta ao código inicial;
//   4. Python: a primeira execução pede a confirmação com o tamanho (sem baixar nada antes do sim); o Pyodide vem do
//      próprio site, da pasta versionada; o resultado, o erro com a linha do aluno e o laço infinito parado no limite;
//      depois de recarregar, a confirmação não volta;
//   5. no celular (iPhone 13 emulado): a janela ocupa a tela, o toque no editor e no Rodar funcionam e nada passa da
//      largura.
// E nenhum erro na página nem pedido a outra origem.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, preview } from 'vite';
import puppeteer, { KnownDevices } from 'puppeteer-core';

const OUT = '.e2e-dist';
const PORT = 4203;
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

// Todo pedido que chega ao servidor, inclusive os que saem dos workers (que o navegador não mostra à página).
const served = [];
const logRequests = {
  name: 'log-requests',
  configurePreviewServer(server) {
    server.middlewares.use((req, _res, next) => {
      served.push(`${req.method} ${req.url}`);
      next();
    });
  },
};

await build({ logLevel: 'warn', base: '/', build: { outDir: OUT, emptyOutDir: true } });
const server = await preview({ logLevel: 'warn', plugins: [logRequests], build: { outDir: OUT }, preview: { port: PORT, strictPort: true } });

// --- 1. Os tamanhos (gzip) ---
const assets = readdirSync(`${OUT}/assets`).filter((a) => statSync(`${OUT}/assets/${a}`).isFile());
const gz = (path) => gzipSync(readFileSync(path)).length;
const gzA = (name) => (name ? gz(`${OUT}/assets/${name}`) : 0);
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const html = readFileSync(`${OUT}/index.html`, 'utf8');
const initial = assets.filter((a) => html.includes(`/assets/${a}`) && a.endsWith('.js'));
const langs = assets.filter((a) => /^lang(Javascript|Sql|Python)-.*\.js$/.test(a));
const runnerFiles = assets.filter((a) => /^(sql\.worker|python\.worker|sqlite3)/.test(a));
const editor = assets.filter((a) => a.endsWith('.js') && !initial.includes(a) && !langs.includes(a) && !runnerFiles.includes(a));
const pyDir = readdirSync(`${OUT}/assets`).find((a) => /^pyodide-[\d.]+$/.test(a));
const pyFiles = pyDir ? readdirSync(`${OUT}/assets/${pyDir}`) : [];
const pyGz = pyFiles.reduce((s, f) => s + gz(join(OUT, 'assets', pyDir, f)), 0);
const pyRaw = pyFiles.reduce((s, f) => s + statSync(join(OUT, 'assets', pyDir, f)).size, 0);
const sqlWasm = assets.find((a) => /^sqlite3-.*\.wasm$/.test(a));
const sqlWorker = assets.find((a) => /^sql\.worker-.*\.js$/.test(a));
console.log(`ℹ️  bundle inicial: ${kb(initial.reduce((s, a) => s + gzA(a), 0))} gzip (${initial.join(', ')})`);
console.log(`ℹ️  editor sob demanda: ${kb(editor.reduce((s, a) => s + gzA(a), 0))} gzip (${editor.join(', ')})`);
for (const l of langs) console.log(`ℹ️  realce ${l.split('-')[0].replace('lang', '')}: ${kb(gzA(l))} gzip`);
console.log(`ℹ️  SQL: worker ${kb(gzA(sqlWorker))} + sqlite3.wasm ${kb(gzA(sqlWasm))} gzip`);
console.log(`ℹ️  Python: worker ${kb(gzA(assets.find((a) => /^python\.worker-/.test(a))))} gzip + ${pyDir}/ ${kb(pyGz)} gzip (${(pyRaw / 1048576).toFixed(1)} MB sem compressão, ${pyFiles.length} arquivos, o que o FTPS sobe a cada versão nova)`);
check(initial.length > 0 && editor.some((a) => a.startsWith('CodeExercise-')) && langs.length === 3, 'o build separa o bundle inicial, o editor e o realce de cada linguagem');
const initialText = initial.map((a) => readFileSync(`${OUT}/assets/${a}`, 'utf8')).join('');
check(!/cm-content|loadPyodide|sqlite3_/.test(initialText), 'nada do CodeMirror, do SQLite nem do Pyodide no bundle inicial');
check(!!pyDir && pyFiles.length === 5, 'o Pyodide fica na pasta versionada assets/pyodide-<versão>/', pyDir);
check(!editor.concat(initial).some((a) => readFileSync(`${OUT}/assets/${a}`, 'utf8').includes('pyodide.asm')), 'nenhum arquivo do Pyodide dentro dos chunks (o worker o importa da pasta)');

const RUNNER_PATTERN = /CodeExercise|lang(Javascript|Sql|Python)|sql\.worker|sqlite3|python\.worker|pyodide/;

let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const errors = [];
  const foreign = new Set();
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.host !== `localhost:${PORT}` && !['data:', 'blob:', 'about:'].includes(url.protocol)) foreign.add(url.host);
    });
  };
  const focused = (page) => page.evaluate(() => document.activeElement?.dataset.testid ?? document.activeElement?.tagName);
  const runs = (page, lang) => page.$eval(`[data-testid=metrics-${lang}]`, (el) => Number(el.dataset.runs));
  const verdict = (page) => page.$eval('[data-testid=verdict]', (el) => el.dataset.verdict);
  const text = (page, id) => page.$eval(`[data-testid=${id}]`, (el) => el.textContent);
  const editorText = (page) => page.$eval('.cm-content', (el) => el.innerText.replace(/\u00a0/g, ' ').trim());
  /** Troca todo o texto do editor (Ctrl+A e digitar), como o aluno faria. */
  const typeCode = async (page, code) => {
    await page.focus('.cm-content');
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('Control');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(code);
  };
  /** Ctrl+Enter e espera a execução terminar (o contador de execuções do painel sobe). */
  const runCode = async (page, lang, timeout = 20000) => {
    const before = await runs(page, lang);
    const started = Date.now();
    await page.keyboard.down('Control');
    await page.keyboard.press('Enter');
    await page.keyboard.up('Control');
    await page.waitForFunction((l, n) => Number(document.querySelector(`[data-testid=metrics-${l}]`).dataset.runs) > n, { timeout }, lang, before);
    return Date.now() - started;
  };
  /** Quantos quadros a página desenha em 1,5 s: se a thread da página travasse, seria perto de zero. */
  const framesIn1500ms = (page) =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          let n = 0;
          const t0 = performance.now();
          const tick = () => {
            n++;
            if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
            else resolve(n);
          };
          requestAnimationFrame(tick);
        }),
    );

  const page = await browser.newPage();
  watch(page);
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(URL_, { waitUntil: 'networkidle0' });
  await page.evaluate(() => localStorage.clear());
  served.length = 0;
  await page.reload({ waitUntil: 'networkidle0' });
  check(!served.some((r) => RUNNER_PATTERN.test(r)), 'com a sala carregada e nenhum exercício aberto, o editor e os runners não foram baixados', served.filter((r) => RUNNER_PATTERN.test(r)).join(', '));

  // --- 2. SQL, só pelo teclado ---
  for (let i = 0; i < 10 && (await focused(page)) !== 'open-sql'; i++) await page.keyboard.press('Tab');
  check((await focused(page)) === 'open-sql', 'o Tab chega ao "Abrir" do exercício de SQL');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.dataset.testid === 'editor', { timeout: 15000 });
  check(true, 'Enter abre o exercício com o foco no editor');
  check(served.some((r) => /langSql-/.test(r)) && !served.some((r) => /langJavascript-|langPython-/.test(r)), 'veio só o realce do SQL, não o das outras linguagens');
  const solutionSql = "SELECT numero, valor FROM duplicatas WHERE pago = 0 AND vencimento < '2026-12-01' ORDER BY vencimento;";
  await typeCode(page, solutionSql);
  served.length = 0;
  const firstSql = await runCode(page, 'sql');
  const sqlServed = [...served];
  check((await verdict(page)) === 'pass', 'Gherkin: o SELECT roda e o resultado aparece (certo)', await verdict(page));
  const rows = await page.$$eval('[data-testid=result-table] tbody tr', (trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)));
  check(JSON.stringify(rows) === JSON.stringify([['DM-003', '1500.25'], ['DM-002', '980'], ['DM-006', '410.9']]), 'a tabela mostra as 3 duplicatas vencidas, na ordem', JSON.stringify(rows));
  check(sqlServed.length > 0 && sqlServed.every((r) => /^GET \/assets\/(sql\.worker|sqlite3)-[\w-]+\.(js|wasm)$/.test(r)), 'Gherkin: na 1ª execução, o servidor só entregou o próprio SQLite (estático, GET, com hash); nada do código foi enviado', sqlServed.join(', '));
  console.log(`ℹ️  SQL: 1ª execução (com o carregamento do SQLite) em ${firstSql} ms`);
  served.length = 0;
  const secondSql = await runCode(page, 'sql');
  check(served.length === 0, 'Gherkin: a 2ª execução não faz pedido nenhum ao servidor', served.join(', '));
  console.log(`ℹ️  SQL: 2ª execução em ${secondSql} ms`);

  await typeCode(page, 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c;');
  const before = await runs(page, 'sql');
  const t0 = Date.now();
  await page.keyboard.down('Control');
  await page.keyboard.press('Enter');
  await page.keyboard.up('Control');
  const sqlFrames = await framesIn1500ms(page);
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid=metrics-sql]').dataset.runs) > n, { timeout: 10000 }, before);
  const sqlStop = Date.now() - t0;
  check((await verdict(page)) === 'timeout' && sqlStop < 4500, 'a CTE recursiva infinita para no limite (3 s)', `${sqlStop} ms`);
  check(sqlFrames > 20, 'durante a consulta infinita, a página continuou desenhando', `${sqlFrames} quadros em 1,5 s`);
  await typeCode(page, solutionSql);
  await runCode(page, 'sql');
  check((await verdict(page)) === 'pass', 'depois do limite, o SQL volta a rodar (o worker é recriado)');

  await page.focus('.cm-content');
  await page.keyboard.press('Escape');
  check(!!(await page.$('[role=dialog]')), 'Esc dentro do editor não fecha a janela');
  await page.keyboard.press('Tab');
  const afterTab = await focused(page);
  check(afterTab !== 'editor', 'Esc e depois Tab saem do editor', afterTab);
  await page.keyboard.press('Escape');
  check(!(await page.$('[role=dialog]')), 'Esc fora do editor fecha a janela');
  check((await focused(page)) === 'open-sql', 'o foco volta ao botão que abriu', await focused(page));

  // --- 3. JavaScript ---
  await page.click('[data-testid=open-javascript]');
  await page.waitForFunction(() => document.activeElement?.dataset.testid === 'editor', { timeout: 15000 });
  await typeCode(page, 'console.log(self.origin, typeof document, typeof localStorage)');
  await runCode(page, 'javascript');
  check((await text(page, 'stdout')).trim() === 'null undefined undefined', 'o código roda numa origem opaca, sem a página nem o localStorage do site', (await text(page, 'stdout')).trim());
  check((await page.$$('[data-testid=js-sandbox]')).length === 0, 'o iframe da execução sai da página no fim');

  await typeCode(page, 'while (true) {}');
  const jsBefore = await runs(page, 'javascript');
  const j0 = Date.now();
  await page.keyboard.down('Control');
  await page.keyboard.press('Enter');
  await page.keyboard.up('Control');
  const jsFrames = await framesIn1500ms(page);
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid=metrics-javascript]').dataset.runs) > n, { timeout: 10000 }, jsBefore);
  const jsStop = Date.now() - j0;
  check((await verdict(page)) === 'timeout' && jsStop < 4500, 'Gherkin: o laço infinito para no limite de tempo (3 s)', `${jsStop} ms`);
  check(jsFrames > 20, 'Gherkin: durante o laço infinito, o campus não travou (a página continuou desenhando)', `${jsFrames} quadros em 1,5 s`);
  check(!(await page.$('[data-testid=toggle-solution]')), 'depois de 2 execuções erradas, a solução ainda não aparece');
  await typeCode(page, 'console.log(1)');
  await runCode(page, 'javascript');
  check((await verdict(page)) === 'fail', 'a 3ª execução errada');
  check(!!(await page.$('[data-testid=toggle-solution]')), 'na 3ª execução errada, aparece "Ver a solução"');
  await page.click('[data-testid=toggle-solution]');
  await page.click('[data-testid=use-solution]');
  check((await editorText(page)).startsWith('const installments'), '"Usar a solução no editor" troca o código');
  await runCode(page, 'javascript');
  check((await verdict(page)) === 'pass' && (await text(page, 'stdout')).trim() === '3730.75', 'a solução do autor passa', (await text(page, 'stdout')).trim());
  await typeCode(page, 'console.log("rascunho")');
  await new Promise((r) => setTimeout(r, 400));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await page.click('[data-testid=open-javascript]');
  await page.waitForSelector('.cm-content');
  check((await editorText(page)) === 'console.log("rascunho")', 'o rascunho volta ao reabrir', await editorText(page));
  await page.reload({ waitUntil: 'networkidle0' });
  await page.click('[data-testid=open-javascript]');
  await page.waitForSelector('.cm-content');
  check((await editorText(page)) === 'console.log("rascunho")', 'o rascunho volta depois de recarregar a página');
  check(!!(await page.$('[data-testid=toggle-solution]')), 'as tentativas também: a solução continua liberada');
  await page.click('[data-testid=restart]');
  check((await editorText(page)).startsWith('const installments = [1250.5, 980, 1500.25];'), '"Recomeçar" volta ao código inicial');
  await page.click('[data-testid=close]');

  // --- 4. Python ---
  served.length = 0;
  await page.click('[data-testid=open-python]');
  await page.waitForFunction(() => document.activeElement?.dataset.testid === 'editor', { timeout: 15000 });
  await page.keyboard.down('Control');
  await page.keyboard.press('Enter');
  await page.keyboard.up('Control');
  await page.waitForSelector('[data-testid=python-confirm]');
  const confirmText = await text(page, 'python-confirm');
  check(/\d+(,\d)? MB/.test(confirmText), 'a 1ª execução de Python pede a confirmação, com o tamanho', confirmText.match(/\d+(,\d)? MB/)?.[0]);
  check((await focused(page)) === 'python-accept', 'o foco vai para "Baixar e rodar"');
  check(!served.some((r) => /pyodide|python\.worker/.test(r)), 'antes do sim, nada do Python foi baixado');
  const p0 = Date.now();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=metrics-python]').dataset.runs) > 0, { timeout: 120000 });
  const pyFirst = Date.now() - p0;
  const pyServed = served.filter((r) => /pyodide|python\.worker/.test(r));
  check(pyServed.some((r) => /^GET \/assets\/pyodide-[\d.]+\/pyodide\.asm\.wasm$/.test(r)) && pyServed.every((r) => /^GET \/assets\//.test(r)), 'o Pyodide veio do próprio site, da pasta versionada', pyServed.map((r) => r.split('/').pop()).join(', '));
  const loadMs = await page.$eval('[data-testid=metrics-python] td:nth-child(2)', (td) => td.textContent);
  console.log(`ℹ️  Python: 1ª execução (com o carregamento do Pyodide, ${loadMs}) em ${pyFirst} ms`);
  check((await verdict(page)) === 'fail', 'o código inicial não imprime nada: ainda não');
  await typeCode(page, 'grades = [7.5, 8.0, 9.5, 6.0]; print(f"{sum(grades) / len(grades):.2f}")');
  const pySecond = await runCode(page, 'python');
  check((await verdict(page)) === 'pass' && (await text(page, 'stdout')).trim() === '7.75', 'o print da média passa', (await text(page, 'stdout')).trim());
  console.log(`ℹ️  Python: execução seguinte em ${pySecond} ms`);
  await typeCode(page, 'total = 1\nprint(totl)');
  await runCode(page, 'python');
  const pyErr = await text(page, 'error');
  check((await verdict(page)) === 'error' && pyErr.includes('line 2') && pyErr.includes('NameError') && !pyErr.includes('_pyodide'), 'o erro mostra a linha do aluno e o tipo, sem as linhas internas', pyErr.replace(/\n/g, ' | '));

  await typeCode(page, 'while True:\npass');
  const pyBefore = await runs(page, 'python');
  const w0 = Date.now();
  await page.keyboard.down('Control');
  await page.keyboard.press('Enter');
  await page.keyboard.up('Control');
  const pyFrames = await framesIn1500ms(page);
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid=metrics-python]').dataset.runs) > n, { timeout: 15000 }, pyBefore);
  const pyStop = Date.now() - w0;
  check((await verdict(page)) === 'timeout' && pyStop < 7000, 'o laço infinito do Python para no limite (5 s)', `${pyStop} ms`);
  check(pyFrames > 20, 'durante o laço do Python, a página continuou desenhando', `${pyFrames} quadros em 1,5 s`);
  await typeCode(page, 'print("de novo")');
  const pyReload = await runCode(page, 'python', 60000);
  check((await text(page, 'stdout')).trim() === 'de novo', 'depois do limite, o Python volta (carregado de novo, do cache do navegador)', `${pyReload} ms`);
  await page.click('[data-testid=close]');
  await page.reload({ waitUntil: 'networkidle0' });
  await page.click('[data-testid=open-python]');
  await page.waitForSelector('.cm-content');
  await page.click('[data-testid=run]');
  await new Promise((r) => setTimeout(r, 300));
  check(!(await page.$('[data-testid=python-confirm]')), 'depois de recarregar, a confirmação não volta (vale por versão do Pyodide, no aparelho)');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=metrics-python]').dataset.runs) > 0, { timeout: 60000 });
  const cachedLoad = await page.$eval('[data-testid=metrics-python] td:nth-child(2)', (td) => td.textContent);
  console.log(`ℹ️  Python: carregamento depois de recarregar a página (do cache do navegador): ${cachedLoad}`);

  // --- 5. Celular ---
  // A página do computador sai antes (o Pyodide carregado ocupa memória e CPU, que o runner compartilhado do CI não tem).
  await page.close();
  const phone = await browser.newPage();
  watch(phone);
  await phone.emulate(KnownDevices['iPhone 13']);
  await phone.goto(URL_, { waitUntil: 'networkidle0' });
  await phone.tap('[data-testid=open-sql]');
  await phone.waitForSelector('.cm-content');
  const box = await phone.$eval('[role=dialog]', (el) => ({ w: el.getBoundingClientRect().width, vw: innerWidth }));
  check(Math.abs(box.w - box.vw) < 2, 'no celular, a janela ocupa a largura da tela', `${box.w} de ${box.vw}`);
  await phone.tap('.cm-content');
  check((await focused(phone)) === 'editor', 'o toque no editor abre a digitação');
  await phone.keyboard.type(' ');
  await phone.tap('[data-testid=run]');
  await phone.waitForFunction(() => Number(document.querySelector('[data-testid=metrics-sql]').dataset.runs) > 0, { timeout: 20000 });
  check(['pass', 'fail'].includes(await verdict(phone)), 'o toque em Rodar roda o SQL no celular', `${await verdict(phone)}; ${await phone.$eval('[data-testid=metrics-sql]', (el) => el.textContent)}`);
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 0, 'nada passa da largura da tela', `${overflow}px`);

  check(errors.length === 0, 'nenhum erro na página', errors.join(' | '));
  check(foreign.size === 0, 'nenhum pedido a outra origem', [...foreign].join(', '));
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

if (failed) {
  console.error('e2e: FALHOU');
  process.exit(1);
}
console.log('e2e: tudo certo');

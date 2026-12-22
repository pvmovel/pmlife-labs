// Gera a imagem da prévia do link (Open Graph), 1200 × 627, o tamanho que o LinkedIn recomenda. É rodado à mão quando o
// visual muda (`yarn og`), e o PNG fica no repositório: o build não depende do Chrome. O Vite põe o hash no nome.
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const OUT = 'src/Presentation/assets/og-card.png';
const chrome =
  process.env.CHROME_PATH ??
  ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
if (!chrome) {
  console.error('ERRO: Chrome/Chromium não encontrado (defina CHROME_PATH).');
  process.exit(1);
}

const colors = ['#4f7cff', '#7c5cff', '#2fb3a3', '#f2a541', '#e25d7a', '#4f7cff', '#2fb3a3'];
const heights = [190, 290, 230, 340, 250, 300, 210];
const windows = (h) => {
  let out = '';
  for (let y = 18; y + 18 < h - 20; y += 34) {
    for (const x of [12, 40]) out += `<div style="position:absolute;top:${y}px;left:${x}px;width:16px;height:16px;background:rgba(255,255,255,.78);border-radius:2px"></div>`;
  }
  return out;
};
const buildings = heights
  .map((h, i) => `<div style="position:absolute;bottom:90px;left:${560 + i * 88}px;width:68px;height:${h}px;background:${colors[i]};border-radius:6px 6px 0 0">${windows(h)}</div>`)
  .join('');

const html = `<!doctype html><html><body style="margin:0">
<div style="width:1200px;height:627px;position:relative;overflow:hidden;background:linear-gradient(160deg,#16203a,#2b3a66);font-family:system-ui,sans-serif;color:#fff">
  <div style="position:absolute;left:0;right:0;bottom:0;height:120px;background:#2e3b5e"></div>
  ${buildings}
  <div style="position:absolute;left:70px;top:90px;width:520px">
    <div style="font-size:30px;font-weight:800;letter-spacing:.04em;color:#f2a541">PMLife</div>
    <div style="font-size:58px;font-weight:800;line-height:1.08;margin-top:18px">O curso vira uma cidade 3D</div>
    <div style="font-size:26px;line-height:1.35;margin-top:22px;color:#d5dcf0">Campus gamificado para instituições de ensino, cursinhos e empresas</div>
  </div>
</div></body></html>`;

const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 627 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: OUT, type: 'png' });
  console.log(`✅ ${OUT}`);
} finally {
  await browser.close();
}

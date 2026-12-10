// A demo: os arquivos do acervo como a placa os vê (a imagem e o PDF que abre em outra aba, com o nome com hash), e os
// casos da regra de quem pode usá-los, rodados no navegador.
import cases from '../../cases/documents.json';
import manifest from '../Content/showcase-assets.json';
import t from '../Content/Locales/pt-BR.json';
import { assetRefProblems, type PublicAsset, type PublishContext } from '../Domain/PublicAssets';
import { assetUrl } from './assetUrls';
import './style.css';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};

const app = document.getElementById('app')!;
app.append(el('h1', t.title), el('p', t.intro), el('h2', t.assets));

const grid = el('div', undefined, { class: 'grid' });
for (const a of manifest.assets as PublicAsset[]) {
  const url = assetUrl(a.name) ?? '';
  const card = el('figure', undefined, { class: 'card' });
  if (a.kind === 'image') card.append(el('img', undefined, { src: url, alt: a.name, width: '320', height: '180' }));
  const caption = el('figcaption');
  caption.append(el('code', `public:${a.name}`), el('br'), el('small', `${t.file}: ${url.split('/').pop()}`), el('br'));
  caption.append(el('a', t.open, { href: url, target: '_blank', rel: 'noopener noreferrer' }));
  card.append(caption);
  grid.append(card);
}
app.append(grid, el('h2', t.rule));

const table = el('table');
const head = el('tr');
for (const h of [t.case, t.context, t.result]) head.append(el('th', h, { scope: 'col' }));
table.append(head);
for (const c of cases.cases as { name: string; context: 'platform' | 'tenant' | 'overlay' | 'copy'; base?: unknown; doc: unknown; expected: unknown[] }[]) {
  const context: PublishContext = c.context === 'overlay' || c.context === 'copy' ? { kind: c.context, base: c.base } : { kind: c.context };
  const got = assetRefProblems(c.doc, manifest.assets as PublicAsset[], context);
  const same = JSON.stringify(got) === JSON.stringify(c.expected);
  const row = el('tr');
  row.append(el('td', c.name), el('td', t[c.context]));
  const result = got.length === 0 ? t.accepted : got.map((p) => p.code).join(', ');
  row.append(el('td', `${result} (${same ? t.ok : t.wrong})`, { class: same ? 'ok' : 'bad' }));
  table.append(row);
}
app.append(table);

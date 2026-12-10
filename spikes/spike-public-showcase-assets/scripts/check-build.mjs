// Confere o build (yarn verify): cada arquivo do manifesto sai em assets/ com o hash do conteúdo no nome, nada do acervo
// vira data: dentro do bundle, e o JavaScript aponta para os nomes com hash. É o que deixa o Cloudflare guardar o arquivo
// por um ano sem ninguém ver a versão antiga.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] ?? 'dist';
const manifest = JSON.parse(readFileSync(new URL('../src/Content/showcase-assets.json', import.meta.url), 'utf8'));
const built = readdirSync(join(out, 'assets'));
const js = built.filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(out, 'assets', f), 'utf8')).join('\n');
let failed = false;
const check = (ok, label) => {
  console.log(`${ok ? '✅' : '❌'} ${label}`);
  if (!ok) failed = true;
};

for (const a of manifest.assets) {
  const [stem, ext] = [a.file.replace(/\.[a-z]+$/, ''), a.file.split('.').pop()];
  const hashed = built.filter((f) => new RegExp(`^${stem}-[A-Za-z0-9_-]{8,}\\.${ext}$`).test(f));
  check(hashed.length === 1, `${a.file} ➔ assets/${hashed[0] ?? '(não saiu)'}: com o hash no nome`);
  check(hashed.length === 1 && js.includes(hashed[0]), `o bundle aponta para o nome com hash de ${a.name}`);
}
check(!/data:(image|application\/pdf)/.test(js), 'nenhum arquivo do acervo virou data: no bundle');
process.exit(failed ? 1 : 0);

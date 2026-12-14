// O catálogo gerado pelo script de preparo (US68): os arquivos de cada modelo, o atlas único e o orçamento de peso da
// US56. E a trava de licenças: todo arquivo de src/Content/models está no manifesto, com licença CC0 (o cenário "Asset
// sem licença barra o CI", da US65).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toModelCatalog } from '../Domain/Models';
import generated from '../Content/models.generated.json';
import bench from '../Content/models-bench.json';

const ROOT = join(__dirname, '../Content/models');
const CATALOG = toModelCatalog(generated);
const MANIFEST = readFileSync(join(ROOT, 'LICENSES.md'), 'utf8');

/** As linhas da tabela do manifesto: arquivo ➔ licença. */
function manifest(): Map<string, string> {
  const rows = new Map<string, string>();
  for (const line of MANIFEST.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    const file = /^`((?:glb|textures)\/[^`]+)`$/.exec(cells[1] ?? '')?.[1];
    if (file) rows.set(file, cells[cells.length - 2]);
  }
  return rows;
}

/** Os arquivos sem licença conferida (o que a trava do CI barraria). */
export function unlicensed(files: readonly string[], rows: Map<string, string>): string[] {
  return files.filter((f) => rows.get(f) !== 'CC0-1.0');
}

describe('o catálogo dos modelos', () => {
  it('tem os 4 pacotes CC0, sem a Quaternius', () => {
    expect(CATALOG.packs.every((p) => p.license === 'CC0-1.0')).toBe(true);
    expect(CATALOG.models.some((m) => /quaternius/.test(m.id))).toBe(false);
  });
  it('todo modelo tem o GLB, e todo GLB está no catálogo (nenhum arquivo esquecido)', () => {
    for (const m of CATALOG.models) expect(existsSync(join(ROOT, 'glb', m.file)), m.file).toBe(true);
    expect(readdirSync(join(ROOT, 'glb')).sort()).toEqual(CATALOG.models.map((m) => m.file).sort());
  });
  it('um atlas só, em 1024 e 512 px, para todos os modelos', () => {
    expect(readdirSync(join(ROOT, 'textures')).sort()).toEqual(['atlas-1024.png', 'atlas-512.png']);
  });
  it('cabe no orçamento da US56: cada GLB abaixo de 100 KB, o atlas abaixo de 256 KB, o catálogo inteiro abaixo de 1 MB', () => {
    let total = 0;
    for (const f of readdirSync(join(ROOT, 'glb'))) {
      const size = statSync(join(ROOT, 'glb', f)).size;
      total += size;
      expect(size, f).toBeLessThan(100 * 1024);
    }
    for (const f of readdirSync(join(ROOT, 'textures'))) expect(statSync(join(ROOT, 'textures', f)).size, f).toBeLessThan(256 * 1024);
    expect(total).toBeLessThan(1024 * 1024);
  });
  it('a medição do preparo: Meshopt e Draco para cada modelo, os dois bem menores que o original', () => {
    expect(bench.models.map((b) => b.id).sort()).toEqual(CATALOG.models.map((m) => m.file.replace('.glb', '')).sort());
    for (const b of bench.models) {
      expect(b.meshopt, b.id).toBeLessThan(b.original);
      expect(b.draco, b.id).toBeLessThan(b.original);
    }
  });
});

describe('a trava de licenças', () => {
  const files = [...readdirSync(join(ROOT, 'glb')).map((f) => `glb/${f}`), ...readdirSync(join(ROOT, 'textures')).map((f) => `textures/${f}`)];
  it('Gherkin: todo arquivo de modelo está no manifesto, com licença CC0', () => {
    expect(unlicensed(files, manifest())).toEqual([]);
  });
  it('Gherkin: asset sem licença barra o CI — um modelo novo fora do manifesto é apontado', () => {
    expect(unlicensed([...files, 'glb/quaternius-casa.glb'], manifest())).toEqual(['glb/quaternius-casa.glb']);
  });
  it('uma linha com outra licença também é apontada', () => {
    const rows = manifest();
    rows.set('glb/kenney-nature-arvore.glb', 'CC-BY-4.0');
    expect(unlicensed(files, rows)).toEqual(['glb/kenney-nature-arvore.glb']);
  });
});

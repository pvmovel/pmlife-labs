// O catálogo dos móveis gerado pelo preparo (US110): os arquivos de cada modelo, o atlas do interior e o orçamento de peso
// da US56. E a trava de licenças, como na US68: todo arquivo de src/Content/furniture está no manifesto, com licença CC0.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { modelsOfKind, parseFurnitureCatalog } from '../Domain/Furniture';
import generated from '../Content/furniture.generated.json';
import bench from '../Content/furniture-bench.json';

const ROOT = join(__dirname, '../Content/furniture');
const CATALOG = parseFurnitureCatalog(generated);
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
function unlicensed(files: readonly string[], rows: Map<string, string>): string[] {
  return files.filter((f) => rows.get(f) !== 'CC0-1.0');
}

describe('o catálogo dos móveis', () => {
  it('um pacote só, CC0, com móveis de chão e objetos de parede', () => {
    expect(CATALOG.packs.map((p) => [p.id, p.license])).toEqual([['kaykit-furniture', 'CC0-1.0']]);
    expect(modelsOfKind(CATALOG, 'furniture').length).toBeGreaterThanOrEqual(15);
    expect(modelsOfKind(CATALOG, 'wall-decor').length).toBeGreaterThanOrEqual(4);
  });
  it('o tapete e os quadros não são obstáculo; os outros móveis são', () => {
    for (const m of CATALOG.models) expect(m.solid, m.id).toBe(m.kind === 'furniture' && !m.id.includes('tapete'));
  });
  it('na escala da sala: a mesa com 0,8 m, a luminária com 2 m, nada mais alto que a parede', () => {
    const size = (id: string) => CATALOG.models.find((m) => m.id === `kaykit-furniture:${id}`)!.size;
    expect(size('mesa')[1]).toBeCloseTo(0.8, 1);
    expect(size('luminaria')[1]).toBeCloseTo(2, 1);
    for (const m of CATALOG.models) expect(m.size[1], m.id).toBeLessThan(2.4);
  });
  it('todo modelo tem o GLB, e todo GLB está no catálogo (nenhum arquivo esquecido)', () => {
    for (const m of CATALOG.models) expect(existsSync(join(ROOT, 'glb', m.file)), m.file).toBe(true);
    expect(readdirSync(join(ROOT, 'glb')).sort()).toEqual(CATALOG.models.map((m) => m.file).sort());
  });
  it('um atlas do interior só, em 1024 e 512 px, separado do atlas da cidade', () => {
    expect(readdirSync(join(ROOT, 'textures')).sort()).toEqual(['interior-1024.png', 'interior-512.png']);
  });
  it('cabe no orçamento da US56: cada GLB abaixo de 50 KB, o atlas abaixo de 64 KB, todos os móveis abaixo de 300 KB', () => {
    let total = 0;
    for (const f of readdirSync(join(ROOT, 'glb'))) {
      const size = statSync(join(ROOT, 'glb', f)).size;
      total += size;
      expect(size, f).toBeLessThan(50 * 1024);
    }
    for (const f of readdirSync(join(ROOT, 'textures'))) expect(statSync(join(ROOT, 'textures', f)).size, f).toBeLessThan(64 * 1024);
    expect(total).toBeLessThan(300 * 1024);
  });
  it('a medição do preparo: Meshopt e Draco para cada modelo, os dois menores que o original', () => {
    expect(bench.models.map((b) => b.id).sort()).toEqual(CATALOG.models.map((m) => m.file.replace('.glb', '')).sort());
    for (const b of bench.models) {
      expect(b.meshopt, b.id).toBeLessThan(b.original);
      expect(b.draco, b.id).toBeLessThan(b.original);
    }
  });
  it('recusa o catálogo quebrado: licença que não é CC0, tipo desconhecido, modelo repetido', () => {
    const doc = JSON.parse(JSON.stringify(generated));
    expect(() => parseFurnitureCatalog({ ...doc, packs: [{ ...doc.packs[0], license: 'CC-BY-4.0' }] })).toThrow(/licença/);
    expect(() => parseFurnitureCatalog({ ...doc, models: [{ ...doc.models[0], kind: 'prop' }] })).toThrow(/tipo/);
    expect(() => parseFurnitureCatalog({ ...doc, models: [doc.models[0], doc.models[0]] })).toThrow(/repetido/);
  });
});

describe('a trava de licenças', () => {
  const files = [...readdirSync(join(ROOT, 'glb')).map((f) => `glb/${f}`), ...readdirSync(join(ROOT, 'textures')).map((f) => `textures/${f}`)];
  it('Gherkin: todo arquivo de móvel está no manifesto, com licença CC0', () => {
    expect(unlicensed(files, manifest())).toEqual([]);
  });
  it('Gherkin: asset sem licença barra o CI — um móvel novo fora do manifesto é apontado', () => {
    expect(unlicensed([...files, 'glb/outro-sofa.glb'], manifest())).toEqual(['glb/outro-sofa.glb']);
  });
  it('uma linha com outra licença também é apontada', () => {
    const rows = manifest();
    rows.set('glb/kaykit-furniture-sofa.glb', 'CC-BY-4.0');
    expect(unlicensed(files, rows)).toEqual(['glb/kaykit-furniture-sofa.glb']);
  });
});

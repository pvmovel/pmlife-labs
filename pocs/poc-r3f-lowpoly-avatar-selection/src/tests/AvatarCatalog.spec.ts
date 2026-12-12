// O catálogo gerado pelo script de preparo (US65): os 44 personagens dos 4 pacotes CC0, cada um com os arquivos, os
// clipes e dentro do orçamento de peso da US56. E a trava de licenças: todo arquivo de src/Content/avatars está no
// manifesto, com licença CC0 (o cenário "Asset sem licença barra o CI").
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { availableModels, toCatalog } from '../Domain/AvatarLook';
import generated from '../Content/avatars.generated.json';
import palettes from '../Content/avatarPalettes.json';

const ROOT = join(__dirname, '../Content/avatars');
const CATALOG = toCatalog(generated as Parameters<typeof toCatalog>[0], palettes);
const MANIFEST = readFileSync(join(ROOT, 'LICENSES.md'), 'utf8');

/** As linhas da tabela do manifesto: arquivo ➔ licença. */
function manifest(): Map<string, string> {
  const rows = new Map<string, string>();
  for (const line of MANIFEST.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    const file = /^`((?:models|textures)\/[^`]+)`$/.exec(cells[1] ?? '')?.[1];
    if (file) rows.set(file, cells[cells.length - 2]);
  }
  return rows;
}

/** Os arquivos sem licença conferida (o que a trava do CI barraria). */
export function unlicensed(files: readonly string[], rows: Map<string, string>): string[] {
  return files.filter((f) => rows.get(f) !== 'CC0-1.0');
}

describe('o catálogo dos avatares', () => {
  it('tem os 4 pacotes CC0 e os 44 personagens (sem a Quaternius e sem o ladrão de loja)', () => {
    expect(CATALOG.packs.map((p) => p.id)).toEqual(['kenney', 'kaykit', 'vuena', 'gobkit']);
    expect(CATALOG.packs.every((p) => p.license === 'CC0-1.0')).toBe(true);
    const count = (pack: string) => CATALOG.models.filter((m) => m.pack === pack).length;
    expect([count('kenney'), count('kaykit'), count('vuena'), count('gobkit')]).toEqual([20, 9, 8, 7]);
    expect(CATALOG.models.some((m) => /shoplifter|quaternius/.test(m.id))).toBe(false);
  });
  it('todo personagem tem o GLB, a paleta de 512 e de 256 px e os clipes de parado, andando e correndo', () => {
    for (const m of CATALOG.models) {
      expect(existsSync(join(ROOT, 'models', m.file)), m.file).toBe(true);
      for (const px of [512, 256]) expect(existsSync(join(ROOT, 'textures', `${m.map}-${px}.png`)), `${m.map}-${px}`).toBe(true);
      expect(m.clips).toEqual(expect.arrayContaining(['idle', 'walk', 'run']));
    }
  });
  it('cabe no orçamento da US56: cada GLB abaixo de 1 MB, cada paleta abaixo de 512 KB, 1 ou 2 draw calls por personagem', () => {
    for (const f of readdirSync(join(ROOT, 'models'))) expect(statSync(join(ROOT, 'models', f)).size, f).toBeLessThan(1024 * 1024);
    for (const f of readdirSync(join(ROOT, 'textures'))) expect(statSync(join(ROOT, 'textures', f)).size, f).toBeLessThan(512 * 1024);
    for (const m of CATALOG.models) expect(m.draws, m.id).toBeLessThanOrEqual(2);
  });
  it('quase todo personagem aceita cor na roupa; os que têm pele mostram a troca de pele', () => {
    expect(CATALOG.models.every((m) => m.parts.includes('top'))).toBe(true);
    expect(CATALOG.models.filter((m) => m.parts.includes('skin')).length).toBeGreaterThanOrEqual(25);
    expect(CATALOG.models.find((m) => m.id === CATALOG.defaultModel)?.parts).toEqual(['skin', 'top', 'bottom']);
  });
  it('as listas da demo deixam sempre algum personagem e o padrão', () => {
    for (const list of [undefined, ['kenney'], ['kenney', 'gobkit'], ['kaykit', 'vuena']]) {
      const ids = availableModels(CATALOG, list).map((m) => m.id);
      expect(ids).toContain(CATALOG.defaultModel);
    }
  });
});

describe('a trava de licenças', () => {
  const files = [...readdirSync(join(ROOT, 'models')).map((f) => `models/${f}`), ...readdirSync(join(ROOT, 'textures')).map((f) => `textures/${f}`)];
  it('Gherkin: todo arquivo de avatar está no manifesto, com licença CC0', () => {
    expect(unlicensed(files, manifest())).toEqual([]);
  });
  it('Gherkin: asset sem licença barra o CI — um modelo novo fora do manifesto é apontado', () => {
    expect(unlicensed([...files, 'models/quaternius-hero.glb'], manifest())).toEqual(['models/quaternius-hero.glb']);
  });
  it('o manifesto não lista arquivo que não existe', () => {
    for (const f of manifest().keys()) expect(files, f).toContain(f);
  });
});

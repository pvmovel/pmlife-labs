#!/usr/bin/env node
// Preparo dos móveis das salas (US110), feito uma vez, fora do build: baixa o KayKit Furniture Bits 1.0 (CC0, no GitHub)
// e grava, em src/Content/furniture, um GLB por modelo num formato só, o atlas do interior e o catálogo gerado.
//
//   node scripts/prepare-furniture.mjs [pasta-do-pacote]
//
// Sem a pasta, o script clona o repositório do pacote (no commit conferido) em .furniture-src/ (fora do git).
//
// Para cada modelo:
//  1. Junta tudo numa malha só, com as transformações dos nós aplicadas aos vértices (1 material, 1 draw call).
//  2. Põe a origem no lugar onde o objeto se apoia: no centro do chão (os móveis) ou no meio das costas, encostado na
//     parede (os quadros e as prateleiras).
//  3. Mantém as coordenadas de textura: o pacote já usa uma textura só, de 1024 px, que vira o atlas do interior. O atlas
//     da cidade (US68) não muda: nenhum GLB da cidade precisa ser refeito.
//  4. Comprime com Meshopt (o que vai para a demo) e com Draco (só para comparar o peso).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, meshopt, quantize } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { PNG } from 'pngjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const REPO = 'https://github.com/KayKit-Game-Assets/KayKit-Furniture-Bits-1.0.git';
// O commit conferido em 2026-12-23 (o LICENSE.txt dele diz CC0 1.0, crédito opcional).
const COMMIT = '96d5930a8dbdb363409bbc2d3341718b00e17c9c';
let src = process.argv[2];
if (!src) {
  src = join(root, '.furniture-src');
  if (!existsSync(join(src, 'LICENSE.txt'))) {
    rmSync(src, { recursive: true, force: true });
    execFileSync('git', ['clone', '--quiet', REPO, src], { stdio: 'inherit' });
    execFileSync('git', ['-C', src, 'checkout', '--quiet', COMMIT], { stdio: 'inherit' });
  }
}
const license = readFileSync(join(src, 'LICENSE.txt'), 'utf8');
if (!/Creative Commons Zero, CC0/.test(license)) throw new Error('o LICENSE.txt do pacote não diz CC0');
const DIR = join(src, 'addons/kaykit_furniture_bits/Assets/gltf');
const TEXTURE = join(DIR, 'furniturebits_texture.png');
const OUT = join(root, 'src/Content/furniture');
const BENCH = join(root, '.furniture-bench');

const PACK = { id: 'kaykit-furniture', author: 'Kay Lousberg (KayKit)', title: 'Furniture Bits 1.0', url: 'https://github.com/KayKit-Game-Assets/KayKit-Furniture-Bits-1.0' };

// Os modelos escolhidos, com a altura na sala (em metros, na escala das estações de 1 m e das paredes de 3 m: o pacote
// vem num tamanho um pouco maior, e todos os móveis levam o mesmo fator). `solid`: o móvel é obstáculo (o tapete não).
// Os do tipo `wall-decor` (quadros e prateleiras) ficam pendurados na parede, sem colisão.
const SCALE = 0.8;
const F = (id, file, solid = true) => ({ id, file, kind: 'furniture', solid });
const W = (id, file) => ({ id, file, kind: 'wall-decor', solid: false });
const MODELS = [
  F('mesa', 'table_medium.gltf'),
  F('mesa-longa', 'table_medium_long.gltf'),
  F('mesa-pequena', 'table_small.gltf'),
  F('mesa-de-centro', 'table_low.gltf'),
  F('cadeira', 'chair_A.gltf'),
  F('cadeira-madeira', 'chair_A_wood.gltf'),
  F('cadeira-estofada', 'chair_C.gltf'),
  F('banqueta', 'chair_stool_wood.gltf'),
  F('sofa', 'couch_pillows.gltf'),
  F('poltrona', 'armchair_pillows.gltf'),
  F('armario', 'cabinet_medium_decorated.gltf'),
  F('armario-pequeno', 'cabinet_small_decorated.gltf'),
  F('luminaria', 'lamp_standing.gltf'),
  F('cacto', 'cactus_medium_A.gltf'),
  F('cacto-b', 'cactus_medium_B.gltf'),
  F('cacto-pequeno', 'cactus_small_A.gltf'),
  F('tapete', 'rug_rectangle_A.gltf', false),
  F('tapete-oval', 'rug_oval_A.gltf', false),
  F('tapete-listrado', 'rug_rectangle_stripes_A.gltf', false),
  W('quadro-largo', 'pictureframe_large_B.gltf'),
  W('quadro', 'pictureframe_large_A.gltf'),
  W('quadro-medio', 'pictureframe_medium.gltf'),
  W('quadro-pequeno', 'pictureframe_small_A.gltf'),
  W('prateleira-livros', 'shelf_B_large_decorated.gltf'),
  W('prateleira-pequena', 'shelf_B_small_decorated.gltf'),
];

await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.encoder': await draco3d.createEncoderModule(),
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });

const mul = (m, [x, y, z], w) => [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w, m[2] * x + m[6] * y + m[10] * z + m[14] * w];
const norm = ([x, y, z]) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

/** Lê um modelo e devolve os vértices já no mundo, na escala da sala, com o UV do pacote: uma malha só. */
async function bake(model) {
  const doc = await io.read(join(DIR, model.file));
  const pos = [];
  const nrm = [];
  const uvs = [];
  const idx = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const P_ = prim.getAttribute('POSITION');
      const N_ = prim.getAttribute('NORMAL');
      const T_ = prim.getAttribute('TEXCOORD_0');
      const base = pos.length / 3;
      for (let i = 0; i < P_.getCount(); i++) {
        pos.push(...mul(m, P_.getElement(i, []), 1).map((v) => v * SCALE));
        nrm.push(...norm(mul(m, N_ ? N_.getElement(i, []) : [0, 1, 0], 0)));
        uvs.push(...(T_ ? T_.getElement(i, []) : [0.5, 0.5]));
      }
      const I = prim.getIndices();
      if (I) for (let i = 0; i < I.getCount(); i++) idx.push(base + I.getScalar(i));
      else for (let i = 0; i < P_.getCount(); i++) idx.push(base + i);
    }
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], pos[i + k]);
      max[k] = Math.max(max[k], pos[i + k]);
    }
  // O móvel: a origem no centro do chão. O quadro: no meio das costas (z mínimo), na altura do centro.
  const off = model.kind === 'wall-decor' ? [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]] : [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) pos[i + k] -= off[k];
  const size = [0, 1, 2].map((k) => +(max[k] - min[k]).toFixed(3));
  return { pos, nrm, uvs, idx, size };
}

/** Um GLB com uma malha e um material sem textura (o atlas é posto no material pelo código, uma vez). */
function toDocument(id, { pos, nrm, uvs, idx }) {
  const doc = new Document();
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  const buffer = doc.createBuffer();
  const material = doc.createMaterial('atlas-interior').setRoughnessFactor(0.8).setMetallicFactor(0);
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uvs)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)).setBuffer(buffer))
    .setMaterial(material);
  const mesh = doc.createMesh(id).addPrimitive(prim);
  doc.createScene().addChild(doc.createNode(id).setMesh(mesh));
  return doc;
}

rmSync(OUT, { recursive: true, force: true });
rmSync(BENCH, { recursive: true, force: true });
mkdirSync(join(OUT, 'glb'), { recursive: true });
mkdirSync(join(OUT, 'textures'), { recursive: true });
mkdirSync(BENCH, { recursive: true });

const catalog = [];
const bench = [];
for (const model of MODELS) {
  const original = readFileSync(join(DIR, model.file)).length + readFileSync(join(DIR, model.file.replace('.gltf', '.bin'))).length;
  const baked = await bake(model);
  const id = `${PACK.id}-${model.id}`;
  const forMeshopt = toDocument(id, baked);
  await forMeshopt.transform(quantize({ pattern: /^(POSITION|NORMAL|TEXCOORD_0)$/ }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  const mo = await io.writeBinary(forMeshopt);
  const forDraco = toDocument(id, baked);
  await forDraco.transform(draco());
  const dr = await io.writeBinary(forDraco);
  const file = `${id}.glb`;
  writeFileSync(join(OUT, 'glb', file), mo);
  writeFileSync(join(BENCH, `${id}.draco.glb`), dr);
  catalog.push({ id: `${PACK.id}:${model.id}`, pack: PACK.id, kind: model.kind, file, size: baked.size, triangles: baked.idx.length / 3, solid: model.solid });
  bench.push({ id, original, meshopt: mo.length, draco: dr.length, triangles: baked.idx.length / 3 });
  console.log(`${id.padEnd(38)} ${String(baked.idx.length / 3).padStart(5)} tri · ${String(Math.round(original / 1024)).padStart(3)} KB ➔ ${String(Math.round(mo.length / 1024)).padStart(3)} KB meshopt · ${String(Math.round(dr.length / 1024)).padStart(3)} KB draco · ${baked.size.join('×')}`);
}

// O atlas do interior: a textura do pacote em 1024 px (computador) e reduzida a 512 px (celular) pelo pixel do meio
// (é uma paleta: misturar cores borraria as bordas).
const atlas = PNG.sync.read(readFileSync(TEXTURE));
if (atlas.width !== 1024 || atlas.height !== 1024) throw new Error(`textura do pacote com ${atlas.width}×${atlas.height}, esperado 1024×1024`);
const small = new PNG({ width: 512, height: 512 });
for (let y = 0; y < 512; y++)
  for (let x = 0; x < 512; x++) {
    const s = ((y * 2 + 1) * 1024 + x * 2 + 1) * 4;
    small.data.set(atlas.data.subarray(s, s + 4), (y * 512 + x) * 4);
  }
const big = PNG.sync.write(atlas);
const little = PNG.sync.write(small);
writeFileSync(join(OUT, 'textures/interior-1024.png'), big);
writeFileSync(join(OUT, 'textures/interior-512.png'), little);

writeFileSync(
  join(root, 'src/Content/furniture.generated.json'),
  JSON.stringify(
    {
      $comment: 'Gerado por scripts/prepare-furniture.mjs. Não editar à mão.',
      atlas: { file1024: 'interior-1024.png', file512: 'interior-512.png', sha256: createHash('sha256').update(big).digest('hex').slice(0, 16) },
      packs: [{ ...PACK, license: 'CC0-1.0' }],
      models: catalog,
    },
    null,
    2,
  ) + '\n',
);
writeFileSync(join(root, 'src/Content/furniture-bench.json'), JSON.stringify({ $comment: 'O peso de cada móvel: o original, com Meshopt e com Draco (gerado por scripts/prepare-furniture.mjs).', models: bench }, null, 2) + '\n');

// O manifesto de licenças: cada arquivo de src/Content/furniture, o pacote e a origem. O teste FurnitureCatalog.spec.ts
// barra qualquer arquivo fora desta tabela ou com licença diferente de CC0 (o "asset sem licença" da US65).
writeFileSync(
  join(OUT, 'LICENSES.md'),
  [
    '# Licenças dos móveis das salas (US110)',
    '',
    'Todo arquivo desta pasta vem do pacote **CC0 1.0** abaixo (domínio público: uso comercial liberado, sem crédito obrigatório).',
    'O teste `src/tests/FurnitureCatalog.spec.ts` falha se um arquivo de `glb/` ou de `textures/` estiver fora desta tabela, ou com',
    'licença diferente de `CC0-1.0`.',
    '',
    `Os arquivos foram baixados em 2026-12-23 do repositório do pacote, no commit \`${COMMIT}\`, e preparados por`,
    '`scripts/prepare-furniture.mjs`: uma malha e um material por modelo, a origem onde o objeto se apoia, a escala da sala',
    '(fator 0,8) e a compressão Meshopt.',
    '',
    '## Pacote',
    '',
    '| Pacote | Autor | Versão | Fonte | Licença conferida em |',
    '| :--- | :--- | :--- | :--- | :--- |',
    `| \`${PACK.id}\` | ${PACK.author} | ${PACK.title} | ${PACK.url} | \`LICENSE.txt\` do repositório (CC0, crédito opcional) |`,
    '',
    '## Arquivos',
    '',
    '| Arquivo | Pacote | Origem | Licença |',
    '| :--- | :--- | :--- | :--- |',
    ...MODELS.map((m) => `| \`glb/${PACK.id}-${m.id}.glb\` | ${PACK.author}, ${PACK.title} | ${m.file} | CC0-1.0 |`),
    `| \`textures/interior-1024.png\` | ${PACK.author}, ${PACK.title} | furniturebits_texture.png | CC0-1.0 |`,
    `| \`textures/interior-512.png\` | ${PACK.author}, ${PACK.title} | furniturebits_texture.png reduzida | CC0-1.0 |`,
    '',
  ].join('\n'),
);

const sum = (k) => bench.reduce((s, b) => s + b[k], 0);
console.log(`\n${bench.length} modelos · original ${(sum('original') / 1024).toFixed(0)} KB · meshopt ${(sum('meshopt') / 1024).toFixed(0)} KB · draco ${(sum('draco') / 1024).toFixed(0)} KB · atlas ${Math.round(big.length / 1024)} KB (1024 px) e ${Math.round(little.length / 1024)} KB (512 px)`);

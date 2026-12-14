#!/usr/bin/env node
// Preparo dos modelos da cidade (US68), feito uma vez, fora do build: lê os 4 pacotes CC0 baixados e grava, em
// src/Content, um GLB por modelo num formato só, o atlas de textura único e o catálogo gerado.
//
//   node scripts/prepare-models.mjs <pasta-dos-downloads>
//
// A pasta tem os pacotes descompactados: kenney_city-kit-commercial_2.1, kenney_city-kit-suburban_20, kenney_nature-kit
// e kaykit (o repositório KayKit-City-Builder-Bits-1.0).
//
// Para cada modelo:
//  1. Junta tudo numa malha só, com as transformações dos nós aplicadas aos vértices (1 material, 1 draw call).
//  2. Põe a origem no centro do chão do modelo (x e z no meio, o y mais baixo em 0) e mede a caixa.
//  3. Leva as coordenadas de textura para o quadrante do pacote no atlas. O Nature Kit não tem textura (cada parte tem
//     uma cor lisa): cada cor vira um quadradinho no quarto quadrante, e a parte aponta para o centro dele.
//  4. Tira a textura de dentro do GLB: o atlas é um só, baixado e enviado à GPU uma vez, em 1024 px e 512 px.
//  5. Comprime com Meshopt (o que vai para a demo) e com Draco (só para comparar o peso).
import { createHash } from 'node:crypto';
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
const src = process.argv[2];
if (!src || !existsSync(src)) {
  console.error('uso: node scripts/prepare-models.mjs <pasta-dos-downloads>');
  process.exit(1);
}
const OUT = join(root, 'src/Content/models');
const BENCH = join(root, '.models-bench');

// Os pacotes, com a fonte e a licença conferidas em 2026-12-13, e o quadrante de cada um no atlas (u0, v0; cada
// quadrante é meio atlas). O Nature Kit não tem textura: o quadrante dele recebe as cores lisas.
const PACKS = [
  {
    id: 'kenney-commercial',
    author: 'Kenney',
    title: 'City Kit (Commercial) 2.1',
    url: 'https://kenney.nl/assets/city-kit-commercial',
    dir: join(src, 'kenney_city-kit-commercial_2.1/Models/GLB format'),
    texture: join(src, 'kenney_city-kit-commercial_2.1/Models/GLB format/Textures/colormap.png'),
    quadrant: [0, 0],
  },
  {
    id: 'kenney-suburban',
    author: 'Kenney',
    title: 'City Kit (Suburban) 2.0',
    url: 'https://kenney.nl/assets/city-kit-suburban',
    dir: join(src, 'kenney_city-kit-suburban_20/Models/GLB format'),
    texture: join(src, 'kenney_city-kit-suburban_20/Models/GLB format/Textures/colormap.png'),
    quadrant: [0.5, 0],
  },
  {
    id: 'kaykit-city',
    author: 'Kay Lousberg (KayKit)',
    title: 'City Builder Bits 1.0',
    url: 'https://github.com/KayKit-Game-Assets/KayKit-City-Builder-Bits-1.0',
    dir: join(src, 'kaykit/addons/kaykit_city_builder_bits/Assets/gltf'),
    texture: join(src, 'kaykit/addons/kaykit_city_builder_bits/Assets/texture/citybits_texture.png'),
    quadrant: [0, 0.5],
  },
  {
    id: 'kenney-nature',
    author: 'Kenney',
    title: 'Nature Kit 2.1',
    url: 'https://kenney.nl/assets/nature-kit',
    dir: join(src, 'kenney_nature-kit/Models/GLTF format'),
    texture: null,
    quadrant: [0.5, 0.5],
  },
];

// Os modelos escolhidos. Prédios: cabem na caixa do prédio do documento, então o tamanho deles não importa aqui.
// Decoração: `height` é a altura na escala 1 (em metros da cidade, onde o avatar tem cerca de 1,2 m), `radius` é o raio
// da colisão (o tronco da árvore, o pé do poste); sem `radius`, o avatar passa por cima (flores, grama, arbusto baixo).
const B = (pack, id, file) => ({ pack, id, file, kind: 'building' });
const P = (pack, id, file, height, radius) => ({ pack, id, file, kind: 'prop', height, ...(radius ? { radius } : {}) });
const MODELS = [
  B('kenney-commercial', 'loja-a', 'building-a.glb'),
  B('kenney-commercial', 'loja-larga', 'building-e.glb'),
  B('kenney-commercial', 'comercial-i', 'building-i.glb'),
  B('kenney-commercial', 'comercial-l', 'building-l.glb'),
  B('kenney-commercial', 'torre-a', 'building-skyscraper-a.glb'),
  B('kenney-commercial', 'torre-d', 'building-skyscraper-d.glb'),
  B('kenney-suburban', 'casa-a', 'building-type-a.glb'),
  B('kenney-suburban', 'casa-b', 'building-type-b.glb'),
  B('kenney-suburban', 'casa-f', 'building-type-f.glb'),
  B('kenney-suburban', 'casa-t', 'building-type-t.glb'),
  B('kaykit-city', 'bloco-a', 'building_A_withoutBase.gltf'),
  B('kaykit-city', 'bloco-c', 'building_C_withoutBase.gltf'),
  B('kaykit-city', 'bloco-e', 'building_E_withoutBase.gltf'),
  B('kaykit-city', 'bloco-h', 'building_H_withoutBase.gltf'),
  P('kenney-nature', 'arvore', 'tree_default.glb', 3, 0.25),
  P('kenney-nature', 'arvore-carvalho', 'tree_oak.glb', 2.8, 0.25),
  P('kenney-nature', 'arvore-cone', 'tree_cone.glb', 3.2, 0.25),
  P('kenney-nature', 'pinheiro', 'tree_pineRoundA.glb', 3.2, 0.3),
  P('kenney-nature', 'palmeira', 'tree_palmTall.glb', 3.6, 0.2),
  P('kenney-nature', 'arvore-pequena', 'tree_small.glb', 2, 0.2),
  P('kenney-nature', 'arbusto', 'plant_bush.glb', 0.6),
  P('kenney-nature', 'arbusto-grande', 'plant_bushLarge.glb', 0.7),
  P('kenney-nature', 'flores', 'flower_redA.glb', 0.35),
  P('kenney-nature', 'grama-alta', 'grass_large.glb', 0.3),
  P('kenney-nature', 'pedra', 'rock_largeA.glb', 0.6, 0.45),
  P('kenney-nature', 'vaso', 'pot_large.glb', 0.45, 0.3),
  P('kenney-nature', 'toco', 'stump_round.glb', 0.35, 0.2),
  P('kenney-suburban', 'floreira', 'planter.glb', 0.45, 0.4),
  P('kaykit-city', 'banco', 'bench.gltf', 0.3, 0.45),
  P('kaykit-city', 'poste', 'streetlight.gltf', 2.6, 0.12),
  P('kaykit-city', 'semaforo', 'trafficlight_A.gltf', 2.2, 0.12),
  P('kaykit-city', 'hidrante', 'firehydrant.gltf', 0.5, 0.15),
  P('kaykit-city', 'cacamba', 'dumpster.gltf', 0.8, 0.5),
];

const ATLAS = 1024;
const HALF = ATLAS / 2;
// As cores lisas do Nature Kit: quadradinhos de 32 px no quarto quadrante (16 × 16 = 256 cores cabem).
const CELL = 32;
const CELLS_PER_ROW = HALF / CELL;

await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.encoder': await draco3d.createEncoderModule(),
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });

// ---------------------------------------------------------------- o atlas
const atlas = new PNG({ width: ATLAS, height: ATLAS });
atlas.data.fill(255);
/** Copia a paleta de um pacote para o quadrante dele, reduzida a 512 px pelo pixel mais perto (paleta: sem mistura). */
function paste(file, [u0, v0]) {
  const img = PNG.sync.read(readFileSync(file));
  for (let y = 0; y < HALF; y++)
    for (let x = 0; x < HALF; x++) {
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / HALF));
      const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / HALF));
      const s = (sy * img.width + sx) * 4;
      const d = ((v0 * ATLAS + y) * ATLAS + u0 * ATLAS + x) * 4;
      for (let k = 0; k < 4; k++) atlas.data[d + k] = img.data[s + k];
    }
}
for (const p of PACKS) if (p.texture) paste(p.texture, p.quadrant);

const colors = new Map(); // "r,g,b" (0-255) ➔ índice do quadradinho
// O Nature Kit grava as cores já em sRGB (a prévia do pacote mostra exatamente esses tons), então elas vão para o atlas
// como estão. O verde-água das folhas e da grama e o laranja da madeira são o estilo da Kenney, mas destoam da grama e do
// asfalto da cidade (US90): por isso essas cores trocam por tons naturais, pelo nome do material.
const NATURAL = {
  leafsGreen: '#5aa83c',
  leafsDark: '#2f7d3a',
  grass: '#6dbf45',
  woodBark: '#8b5a3c',
  woodBarkDark: '#6e4a34',
  dirt: '#8a6a4a',
  wood: '#b5774a',
};
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** O centro (u, v) do quadradinho da cor lisa do material, criado na primeira vez que a cor aparece. */
function colorCell(material, [u0, v0]) {
  const name = material?.getName() ?? '';
  const rgb = NATURAL[name] ? hexRgb(NATURAL[name]) : (material?.getBaseColorFactor() ?? [1, 1, 1, 1]).slice(0, 3).map((c) => Math.round(c * 255));
  const key = rgb.join(',');
  if (!colors.has(key)) {
    const i = colors.size;
    if (i >= CELLS_PER_ROW * CELLS_PER_ROW) throw new Error('cores lisas demais para o quadrante');
    colors.set(key, i);
    const cx = (i % CELLS_PER_ROW) * CELL;
    const cy = Math.floor(i / CELLS_PER_ROW) * CELL;
    for (let y = 0; y < CELL; y++)
      for (let x = 0; x < CELL; x++) {
        const d = ((v0 * ATLAS + cy + y) * ATLAS + u0 * ATLAS + cx + x) * 4;
        atlas.data.set([...rgb, 255], d);
      }
  }
  const i = colors.get(key);
  return [u0 + ((i % CELLS_PER_ROW) * CELL + CELL / 2) / ATLAS, v0 + (Math.floor(i / CELLS_PER_ROW) * CELL + CELL / 2) / ATLAS];
}

// ---------------------------------------------------------------- os modelos
const mul = (m, [x, y, z], w) => [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w, m[2] * x + m[6] * y + m[10] * z + m[14] * w];
const norm = ([x, y, z]) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

/** Lê um modelo e devolve os vértices já no mundo, com o UV no atlas, e os índices: uma malha só. */
async function bake(pack, file) {
  const doc = await io.read(join(pack.dir, file));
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
      const flat = pack.texture ? null : colorCell(prim.getMaterial(), pack.quadrant);
      for (let i = 0; i < P_.getCount(); i++) {
        pos.push(...mul(m, P_.getElement(i, []), 1));
        nrm.push(...norm(mul(m, N_ ? N_.getElement(i, []) : [0, 1, 0], 0)));
        if (flat) uvs.push(...flat);
        else {
          const [u, v] = T_.getElement(i, []);
          uvs.push(pack.quadrant[0] + u / 2, pack.quadrant[1] + v / 2);
        }
      }
      const I = prim.getIndices();
      if (I) for (let i = 0; i < I.getCount(); i++) idx.push(base + I.getScalar(i));
      else for (let i = 0; i < P_.getCount(); i++) idx.push(base + i);
    }
  }
  // A origem no centro do chão do modelo.
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], pos[i + k]);
    max[k] = Math.max(max[k], pos[i + k]);
  }
  const off = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) pos[i + k] -= off[k];
  const size = [0, 1, 2].map((k) => +(max[k] - min[k]).toFixed(4));
  return { pos, nrm, uvs, idx, size };
}

/** Um GLB com uma malha e um material sem textura (o atlas é posto no material pelo código, uma vez). */
function toDocument(id, { pos, nrm, uvs, idx }) {
  const doc = new Document();
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  const buffer = doc.createBuffer();
  const material = doc.createMaterial('atlas').setRoughnessFactor(0.8).setMetallicFactor(0);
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
mkdirSync(BENCH, { recursive: true });

const catalog = [];
const bench = [];
for (const model of MODELS) {
  const pack = PACKS.find((p) => p.id === model.pack);
  const original = readFileSync(join(pack.dir, model.file)).length + (model.file.endsWith('.gltf') ? readFileSync(join(pack.dir, model.file.replace('.gltf', '.bin'))).length : 0);
  const baked = await bake(pack, model.file);
  const id = `${pack.id}-${model.id}`;

  const forMeshopt = toDocument(id, baked);
  await forMeshopt.transform(quantize({ pattern: /^(POSITION|NORMAL|TEXCOORD_0)$/ }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  const mo = await io.writeBinary(forMeshopt);
  const forDraco = toDocument(id, baked);
  await forDraco.transform(draco());
  const dr = await io.writeBinary(forDraco);

  const file = `${id}.glb`;
  writeFileSync(join(OUT, 'glb', file), mo);
  writeFileSync(join(BENCH, `${id}.draco.glb`), dr);
  catalog.push({
    id: `${pack.id}:${model.id}`,
    pack: pack.id,
    kind: model.kind,
    file,
    size: baked.size,
    triangles: baked.idx.length / 3,
    ...(model.kind === 'prop' ? { height: model.height, ...(model.radius ? { radius: model.radius } : {}) } : {}),
  });
  bench.push({ id, original, meshopt: mo.length, draco: dr.length, triangles: baked.idx.length / 3 });
  console.log(`${id.padEnd(34)} ${String(baked.idx.length / 3).padStart(5)} tri · ${String(Math.round(original / 1024)).padStart(4)} KB ➔ ${String(Math.round(mo.length / 1024)).padStart(3)} KB meshopt · ${String(Math.round(dr.length / 1024)).padStart(3)} KB draco · ${baked.size.join('×')}`);
}

// O atlas em 1024 px (computador) e 512 px (celular), com o hash do conteúdo no nome do arquivo gerado pelo build.
const small = new PNG({ width: HALF, height: HALF });
for (let y = 0; y < HALF; y++)
  for (let x = 0; x < HALF; x++) {
    const s = ((y * 2 + 1) * ATLAS + x * 2 + 1) * 4;
    small.data.set(atlas.data.subarray(s, s + 4), (y * HALF + x) * 4);
  }
mkdirSync(join(OUT, 'textures'), { recursive: true });
const big = PNG.sync.write(atlas);
const little = PNG.sync.write(small);
writeFileSync(join(OUT, 'textures/atlas-1024.png'), big);
writeFileSync(join(OUT, 'textures/atlas-512.png'), little);

const generated = {
  $comment: 'Gerado por scripts/prepare-models.mjs. Não editar à mão.',
  atlas: { file1024: 'atlas-1024.png', file512: 'atlas-512.png', sha256: createHash('sha256').update(big).digest('hex').slice(0, 16) },
  packs: PACKS.map(({ id, author, title, url }) => ({ id, author, title, url, license: 'CC0-1.0' })),
  models: catalog,
};
writeFileSync(join(root, 'src/Content/models.generated.json'), JSON.stringify(generated, null, 2) + '\n');
writeFileSync(join(root, 'src/Content/models-bench.json'), JSON.stringify({ $comment: 'O peso de cada modelo: o original, com Meshopt e com Draco (gerado por scripts/prepare-models.mjs).', models: bench }, null, 2) + '\n');

// O manifesto de licenças: cada arquivo de src/Content/models, o pacote e a origem. O teste ModelCatalog.spec.ts barra
// qualquer arquivo fora desta tabela ou com licença diferente de CC0 (o "asset sem licença" da US65).
const rows = MODELS.map((m) => {
  const pack = PACKS.find((p) => p.id === m.pack);
  return `| \`glb/${pack.id}-${m.id}.glb\` | ${pack.author}, ${pack.title} | ${m.file} | CC0-1.0 |`;
});
const atlasFrom = PACKS.map((p) => (p.texture ? `${p.title}: ${p.texture.split('/').slice(-1)[0]}` : `${p.title}: as cores lisas dos materiais`)).join('; ');
writeFileSync(
  join(OUT, 'LICENSES.md'),
  [
    '# Licenças dos modelos da cidade (US68)',
    '',
    'Todo arquivo desta pasta vem de um pacote **CC0 1.0** (domínio público: uso comercial liberado, sem crédito obrigatório).',
    'O teste `src/tests/ModelCatalog.spec.ts` falha se um arquivo de `glb/` ou de `textures/` estiver fora desta tabela, ou com',
    'licença diferente de `CC0-1.0` (o cenário Gherkin "Asset sem licença barra o CI", da US65).',
    '',
    'Os arquivos foram baixados em 2026-12-13 e preparados por `scripts/prepare-models.mjs`: uma malha e um material por modelo,',
    'a origem no centro do chão, as coordenadas de textura levadas para o atlas único e a compressão Meshopt.',
    '',
    '## Pacotes',
    '',
    '| Pacote | Autor | Versão | Fonte | Licença conferida em |',
    '| :--- | :--- | :--- | :--- | :--- |',
    ...PACKS.map((p) => `| \`${p.id}\` | ${p.author} | ${p.title} | ${p.url} | \`License.txt\` / \`LICENSE.txt\` do pacote (CC0, crédito opcional) |`),
    '',
    '**Ficaram de fora:** Quaternius (a licença do site proíbe redistribuir os arquivos, e este repositório é público) e os',
    'modelos de rua prontos dos pacotes (as ruas da cidade são desenhadas pelo traçado da US79).',
    '',
    '## Arquivos',
    '',
    '| Arquivo | Pacote | Origem | Licença |',
    '| :--- | :--- | :--- | :--- |',
    ...rows,
    `| \`textures/atlas-1024.png\` | todos os pacotes | ${atlasFrom} | CC0-1.0 |`,
    `| \`textures/atlas-512.png\` | todos os pacotes | o atlas de 1024 px reduzido | CC0-1.0 |`,
    '',
  ].join('\n'),
);

const sum = (k) => bench.reduce((s, b) => s + b[k], 0);
console.log(`\n${bench.length} modelos · original ${(sum('original') / 1048576).toFixed(2)} MB · meshopt ${(sum('meshopt') / 1024).toFixed(0)} KB · draco ${(sum('draco') / 1024).toFixed(0)} KB · ${colors.size} cores lisas · atlas ${Math.round(big.length / 1024)} KB (1024 px) e ${Math.round(little.length / 1024)} KB (512 px)`);

#!/usr/bin/env node
// Preparo dos avatares (US65), feito uma vez, fora do build: lê os pacotes CC0 baixados e grava, em src/Content, um GLB
// por personagem num formato só, mais o catálogo gerado.
//
//   node scripts/prepare-avatars.mjs <pasta-dos-downloads>
//
// A pasta tem os pacotes descompactados: dl-kenney/x, dl-kaykit/<repos>, dl-vuena/repo e dl-gobkit/x.
//
// Para cada personagem:
//  1. Guarda só os clipes usados, com nomes únicos: idle, walk, run e (quando existe) greet.
//  2. Tira as armas e os objetos de mão; o que é roupa (chapéu, capa, capacete) vira parte da malha, preso ao osso.
//  3. Junta tudo numa malha com esqueleto por material (1 draw call, 2 nos esqueletos com olhos que brilham).
//  4. Marca cada vértice com a parte que aceita cor (_PART: 0 mantém, 1 pele, 2 roupa de cima, 3 roupa de baixo).
//  5. Tira a textura de dentro do GLB: cada pacote divide a sua paleta, salva em PNG de 512 e de 256 px.
//  6. Comprime com Meshopt (o que vai para a demo) e com Draco (só para comparar o peso).
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, draco, meshopt, prune, quantize, resample } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { PNG } from 'pngjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const src = process.argv[2];
if (!src || !existsSync(src)) {
  console.error('uso: node scripts/prepare-avatars.mjs <pasta-dos-downloads>');
  process.exit(1);
}
const OUT = join(root, 'src/Content/avatars');
const BENCH = join(root, '.avatars-bench');

const kenneyDir = join(src, 'dl-kenney/x/Models/GLB format');
const kaykitAdv = join(src, 'dl-kaykit/KayKit-Character-Pack-Adventures-1.0/addons/kaykit_character_pack_adventures/Characters/gltf');
const kaykitSkel = join(src, 'dl-kaykit/KayKit-Character-Pack-Skeletons-1.0/addons/kaykit_character_pack_skeletons/Characters/gltf');
const vuenaDir = join(src, 'dl-vuena/repo/GLB');
const gobkitDir = join(src, 'dl-gobkit/x');

// Os pacotes, com a fonte e a licença conferidas em 2026-12-12. Os clipes de cada pacote, pelo nome original.
const PACKS = [
  {
    id: 'kenney',
    author: 'Kenney',
    title: 'Mini Characters 2.0',
    url: 'https://kenney.nl/assets/mini-characters',
    filter: 'nearest',
    clips: { idle: 'idle', walk: 'walk', run: 'sprint', greet: 'emote-yes' },
    models: [
      ...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((l) => ({ id: `male-${l}`, file: join(kenneyDir, `character-male-${l}.glb`) })),
      ...['a', 'b', 'c', 'd', 'e', 'f'].map((l) => ({ id: `female-${l}`, file: join(kenneyDir, `character-female-${l}.glb`) })),
      ...['worker', 'soldier', 'knight', 'raider', 'alien', 'robot', 'zombie'].map((n) => ({ id: n, file: join(kenneyDir, `character-${n}.glb`), noSkin: n === 'robot' })),
    ],
  },
  {
    id: 'kaykit',
    author: 'Kay Lousberg',
    title: 'KayKit Adventurers 1.0 + Skeletons 1.0',
    url: 'https://github.com/KayKit-Game-Assets',
    filter: 'linear',
    clips: { idle: 'Idle', walk: 'Walking_A', run: 'Running_A', greet: 'Cheer' },
    models: [
      ...['Barbarian', 'Knight', 'Mage', 'Rogue', 'Rogue_Hooded'].map((n) => ({ id: n.toLowerCase().replace('_', '-'), file: join(kaykitAdv, `${n}.glb`) })),
      ...['Mage', 'Minion', 'Rogue', 'Warrior'].map((n) => ({ id: `skeleton-${n.toLowerCase()}`, file: join(kaykitSkel, `Skeleton_${n}.glb`) })),
    ],
  },
  {
    id: 'vuena',
    author: 'Vuena',
    title: '8 Free Blocky Characters 1.1',
    url: 'https://github.com/Vuena/free-low-poly-characters-cc0',
    filter: 'nearest',
    clips: { idle: 'idle', walk: 'walk', run: 'run', greet: 'wave' },
    models: ['01_hero', '03_knight', '05_wizard', '06_pirate', '07_astronaut', '08_robot', '09_zombie', '19_princess'].map((n) => ({
      id: n.slice(3),
      file: join(vuenaDir, `blocky_${n}.glb`),
    })),
  },
  {
    id: 'gobkit',
    author: 'Gobkit',
    title: 'Free Character Pack Vol.1',
    url: 'https://gobkit.itch.io/gobkit-free-character-pack-vol-1',
    filter: 'nearest',
    clips: { idle: 'Idle', walk: 'Walk', run: 'Run' },
    // O "Shoplifter" (ladrão de loja) fica de fora; o Special só é saudação em 3 deles (nos outros é um pulo).
    models: [
      { id: 'office-lady', file: join(gobkitDir, 'OfficeLady.glb'), greet: 'Special' },
      { id: 'schoolkid', file: join(gobkitDir, 'Schoolkid.glb') },
      { id: 'cashier', file: join(gobkitDir, 'Cashier.glb') },
      { id: 'food-courier', file: join(gobkitDir, 'FoodCourier.glb') },
      { id: 'grandma', file: join(gobkitDir, 'GrandmaShopper.glb'), greet: 'Special' },
      { id: 'stock-clerk', file: join(gobkitDir, 'StockClerk.glb') },
      { id: 'store-manager', file: join(gobkitDir, 'StoreManager.glb'), greet: 'Special' },
    ],
  },
];

/** Objetos de mão: saem do personagem (armas, escudos, livros, canecas). */
const HELD = /sword|shield|axe|crossbow|bow|dagger|staff|wand|spellbook|book|arrow|quiver|mug|blade|knife|throwable|scythe|hammer/i;
const LEG = /leg|thigh|knee|foot|toe|shin|calf/i;
const HEAD = /head|neck|skull|jaw/i;

// ---------- matemática 4×4 (coluna-maior, como o glTF) ----------
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
function invert(m) {
  const inv = new Array(16);
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  inv[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; inv[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  inv[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; inv[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  inv[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; inv[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  inv[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; inv[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  inv[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; inv[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  inv[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; inv[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  inv[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; inv[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  inv[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; inv[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return inv;
}
const point = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
const dir = (m, [x, y, z]) => {
  const n = [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
  const l = Math.hypot(...n) || 1;
  return n.map((v) => v / l);
};

// ---------- cor ----------
function hsv([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, max ? d / max : 0, max];
}
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** O brilho no espaço linear (o mesmo do shader, depois de a textura sRGB ser lida). */
const luma = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
/** Parece pele? (do bem claro ao bem escuro: tons de 0° a 50°, saturação moderada). */
const skinLike = (c) => { const [h, s, v] = hsv(c); return (h <= 50 || h >= 345) && s >= 0.15 && s <= 0.78 && v >= 0.2; };
const sameTone = (a, b) => {
  const [ha, sa, va] = hsv(a), [hb, sb, vb] = hsv(b);
  const dh = Math.min(Math.abs(ha - hb), 360 - Math.abs(ha - hb));
  return dh < 9 && Math.abs(sa - sb) < 0.12 && va / Math.max(vb, 1e-3) > 0.72 && va / Math.max(vb, 1e-3) < 1.38;
};

function readPng(bytes) {
  const png = PNG.sync.read(Buffer.from(bytes));
  return { w: png.width, h: png.height, data: png.data };
}
function sample(img, u, v) {
  const fu = ((u % 1) + 1) % 1, fv = ((v % 1) + 1) % 1;
  const x = Math.min(img.w - 1, Math.floor(fu * img.w)), y = Math.min(img.h - 1, Math.floor(fv * img.h));
  const i = (y * img.w + x) * 4;
  return [img.data[i] / 255, img.data[i + 1] / 255, img.data[i + 2] / 255];
}
/** Reduz pela metade (média de 2×2) até o lado caber em `size`. */
function shrink(img, size) {
  let cur = img;
  while (cur.w > size || cur.h > size) {
    const w = Math.max(1, cur.w >> 1), h = Math.max(1, cur.h >> 1), data = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let c = 0; c < 4; c++) {
          let s = 0;
          for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) s += cur.data[((y * 2 + dy) * cur.w + (x * 2 + dx)) * 4 + c];
          data[(y * w + x) * 4 + c] = Math.round(s / 4);
        }
    cur = { w, h, data };
  }
  const png = new PNG({ width: cur.w, height: cur.h });
  cur.data.copy(png.data);
  return PNG.sync.write(png, { colorType: 6 });
}

// ---------- leitura de acessórios ----------
function floats(acc) {
  if (!acc) return null;
  const n = acc.getCount(), k = acc.getElementSize(), out = new Float32Array(n * k), el = [];
  for (let i = 0; i < n; i++) { acc.getElement(i, el); for (let j = 0; j < k; j++) out[i * k + j] = el[j]; }
  return out;
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.WARN))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.encoder': await draco3d.createEncoderModule(),
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });

rmSync(OUT, { recursive: true, force: true });
rmSync(BENCH, { recursive: true, force: true });
mkdirSync(join(OUT, 'models'), { recursive: true });
mkdirSync(join(OUT, 'textures'), { recursive: true });
mkdirSync(BENCH, { recursive: true });

const textures = new Map(); // hash ➔ chave
const catalog = { $comment: 'Gerado por scripts/prepare-avatars.mjs: não editar à mão.', packs: [], models: [] };
const bench = [];

async function prepare(pack, model) {
  const doc = await io.read(model.file);
  const rootDef = doc.getRoot();
  const buffer = rootDef.listBuffers()[0];

  // 1. Os clipes.
  const wanted = { ...pack.clips, ...(model.greet ? { greet: model.greet } : {}) };
  if (pack.id === 'gobkit' && !model.greet) delete wanted.greet;
  const byOriginal = new Map(Object.entries(wanted).map(([k, v]) => [v, k]));
  const clips = [];
  for (const a of rootDef.listAnimations()) {
    const name = byOriginal.get(a.getName());
    if (name) { a.setName(name); clips.push(name); } else a.dispose();
  }
  for (const need of ['idle', 'walk', 'run']) if (!clips.includes(need)) throw new Error(`${pack.id}:${model.id} sem o clipe ${need}`);

  // 2 e 3. As peças: as malhas com esqueleto e o que é roupa presa a um osso.
  const meshNodes = rootDef.listNodes().filter((n) => n.getMesh());
  const skinned = meshNodes.filter((n) => n.getSkin());
  const skin = skinned[0].getSkin();
  const joints = skin.listJoints();
  const ibm = floats(skin.getInverseBindMatrices());
  const jointWorld = joints.map((j) => j.getWorldMatrix());
  const bindOf = (ji) => mul(jointWorld[ji], Array.from(ibm.subarray(ji * 16, ji * 16 + 16)));
  const pieces = [];
  const removed = [];
  for (const node of meshNodes) {
    if (node.getSkin()) {
      const local = node.getSkin().listJoints();
      const remap = local.map((j) => joints.indexOf(j));
      if (remap.some((i) => i < 0)) throw new Error(`${pack.id}:${model.id}: esqueletos diferentes`);
      for (const prim of node.getMesh().listPrimitives()) pieces.push({ prim, remap, rigid: null });
      continue;
    }
    if (HELD.test(node.getName())) { removed.push(node.getName()); continue; }
    let p = node.getParentNode();
    while (p && joints.indexOf(p) < 0) p = p.getParentNode();
    if (!p) { removed.push(node.getName()); continue; }
    const ji = joints.indexOf(p);
    const m = mul(invert(bindOf(ji)), node.getWorldMatrix());
    for (const prim of node.getMesh().listPrimitives()) pieces.push({ prim, remap: null, rigid: { ji, m } });
  }

  // Junta por material.
  const groups = new Map();
  for (const pc of pieces) {
    const mat = pc.prim.getMaterial();
    if (!groups.has(mat)) groups.set(mat, []);
    groups.get(mat).push(pc);
  }
  const merged = [];
  for (const [mat, list] of groups) {
    const pos = [], nor = [], uv = [], jo = [], we = [], idx = [];
    for (const { prim, remap, rigid } of list) {
      const P = floats(prim.getAttribute('POSITION')), N = floats(prim.getAttribute('NORMAL')), T = floats(prim.getAttribute('TEXCOORD_0'));
      const J = floats(prim.getAttribute('JOINTS_0')), W = floats(prim.getAttribute('WEIGHTS_0'));
      const n = P.length / 3, base = pos.length / 3;
      for (let i = 0; i < n; i++) {
        let p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        let q = N ? [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]] : [0, 1, 0];
        if (rigid) { p = point(rigid.m, p); q = dir(rigid.m, q); }
        pos.push(...p); nor.push(...q);
        uv.push(T ? T[i * 2] : 0, T ? T[i * 2 + 1] : 0);
        if (rigid) { jo.push(rigid.ji, 0, 0, 0); we.push(1, 0, 0, 0); }
        else {
          for (let k = 0; k < 4; k++) jo.push(remap[J[i * 4 + k]] ?? 0);
          const w = [W[i * 4], W[i * 4 + 1], W[i * 4 + 2], W[i * 4 + 3]], s = w[0] + w[1] + w[2] + w[3] || 1;
          we.push(...w.map((x) => x / s));
        }
      }
      const I = prim.getIndices() ? floats(prim.getIndices()) : Float32Array.from({ length: n }, (_, i) => i);
      for (const i of I) idx.push(base + i);
    }
    merged.push({ mat, pos, nor, uv, jo, we, idx });
  }

  // 4. As partes. Os ossos: perna, cabeça ou corpo (pelo nome; sem nome legível, pela posição).
  const jp = joints.map((_, i) => { const m = jointWorld[i]; return [m[12], m[13], m[14]]; });
  let kind = joints.map((j) => (LEG.test(j.getName()) ? 'leg' : HEAD.test(j.getName()) ? 'head' : 'body'));
  if (!kind.some((k) => k === 'leg')) {
    // Gobkit: os ossos têm nomes aleatórios. O quadril é o osso com 3 ou mais filhos; as pernas, os filhos que
    // descem; a cabeça, o osso mais alto e os que vêm dele.
    const kids = joints.map((j) => j.listChildren().filter((c) => joints.includes(c)));
    const hips = kids.reduce((best, k, i) => (k.length > (kids[best]?.length ?? 0) ? i : best), 0);
    const mark = (j, k) => { kind[joints.indexOf(j)] = k; for (const c of j.listChildren()) if (joints.includes(c)) mark(c, k); };
    kind = joints.map(() => 'body');
    const lowest = (j) => Math.min(jp[joints.indexOf(j)][1], ...j.listChildren().filter((c) => joints.includes(c)).map(lowest));
    for (const c of kids[hips]) if (lowest(c) < jp[hips][1] - 1e-6) mark(c, 'leg');
    const top = jp.reduce((b, p, i) => (p[1] > jp[b][1] ? i : b), 0);
    mark(joints[top], 'head');
  }
  // A altura e o rosto, na pose de ligação (bind).
  let minY = Infinity, maxY = -Infinity;
  const bindPos = (g, i) => {
    let o = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = g.we[i * 4 + k];
      if (!w) continue;
      const p = point(bindOf(g.jo[i * 4 + k]), [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]]);
      o = o.map((v, a) => v + w * p[a]);
    }
    return o;
  };
  const texOf = new Map();
  for (const g of merged) {
    const tex = g.mat?.getBaseColorTexture();
    texOf.set(g, tex ? readPng(tex.getImage()) : null);
    for (let i = 0; i < g.pos.length / 3; i++) { const y = bindPos(g, i)[1]; minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  }
  const height = maxY - minY;
  const dominant = (g, i) => { let b = 0; for (let k = 1; k < 4; k++) if (g.we[i * 4 + k] > g.we[i * 4 + b]) b = k; return g.jo[i * 4 + b]; };
  // As mãos: o osso do corpo mais afastado do centro de cada lado, com os que vêm dele.
  const hand = new Set();
  for (const side of [1, -1]) {
    let best = -1;
    joints.forEach((_, i) => { if (kind[i] === 'body' && jp[i][0] * side > 0 && (best < 0 || jp[i][0] * side > jp[best][0] * side)) best = i; });
    const add = (i) => { hand.add(i); for (const c of joints[i].listChildren()) if (joints.includes(c)) add(joints.indexOf(c)); };
    if (best >= 0) add(best);
    // Kenney: o braço inteiro é um osso só; vale também o osso pai (o antebraço) quando a mão é só a ponta.
    const parent = best >= 0 ? joints[best].getParentNode() : null;
    if (parent && joints.includes(parent) && kind[joints.indexOf(parent)] === 'body' && Math.abs(jp[joints.indexOf(parent)][0]) > 1e-6) hand.add(joints.indexOf(parent));
  }
  const handColors = [];
  for (const g of merged) {
    const img = texOf.get(g);
    if (!img) continue;
    for (let i = 0; i < g.pos.length / 3; i++) if (hand.has(dominant(g, i))) handColors.push(sample(img, g.uv[i * 2], g.uv[i * 2 + 1]));
  }
  // A cor da pele: a cor "de pele" mais comum na frente da cabeça, que também aparece nas mãos (cabelo e couro não).
  const votes = new Map();
  for (const g of merged) {
    const img = texOf.get(g);
    if (!img) continue;
    for (let i = 0; i < g.pos.length / 3; i++) {
      if (kind[dominant(g, i)] !== 'head') continue;
      const nz = dir(bindOf(dominant(g, i)), [g.nor[i * 3], g.nor[i * 3 + 1], g.nor[i * 3 + 2]])[2];
      if (nz < 0.6) continue;
      const c = sample(img, g.uv[i * 2], g.uv[i * 2 + 1]);
      if (!skinLike(c)) continue;
      const key = c.map((v) => Math.round(v * 31)).join(',');
      votes.set(key, { c, n: (votes.get(key)?.n ?? 0) + 1 });
    }
  }
  const skinTone = model.noSkin
    ? null
    : ([...votes.values()].sort((a, b) => b.n - a.n).find((v) => handColors.filter((h) => sameTone(h, v.c)).length >= 6)?.c ?? null);
  const count = [0, 0, 0, 0], lumaSum = [0, 0, 0, 0];
  for (const g of merged) {
    const img = texOf.get(g);
    g.part = new Uint8Array(g.pos.length / 3);
    if (!img) continue;
    for (let i = 0; i < g.part.length; i++) {
      const c = sample(img, g.uv[i * 2], g.uv[i * 2 + 1]);
      const k = kind[dominant(g, i)];
      let part = 0;
      if (skinTone && sameTone(c, skinTone)) part = 1;
      else if (k === 'leg') part = 3;
      else if (k === 'body') part = 2;
      g.part[i] = part;
      count[part]++;
      lumaSum[part] += luma(c);
    }
  }
  const total = count.reduce((a, b) => a + b, 0) || 1;
  // Uma parte só vale se cobrir pelo menos 3% do personagem (senão a troca de cor quase não aparece).
  const parts = ['skin', 'top', 'bottom'].filter((_, i) => count[i + 1] / total >= 0.03);
  const meanLuma = Object.fromEntries(['skin', 'top', 'bottom'].map((p, i) => [p, +(count[i + 1] ? lumaSum[i + 1] / count[i + 1] : 0.5).toFixed(3)]));

  // 5. As texturas saem do GLB: cada uma é gravada uma vez (o pacote divide a mesma paleta).
  const texKey = (tex) => {
    if (!tex) return null;
    const bytes = Buffer.from(tex.getImage());
    const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 8);
    if (!textures.has(hash)) {
      const key = `${pack.id}-${hash}`;
      const img = readPng(bytes);
      writeFileSync(join(OUT, 'textures', `${key}-512.png`), shrink(img, 512));
      writeFileSync(join(OUT, 'textures', `${key}-256.png`), shrink(img, 256));
      textures.set(hash, { key, size: Math.max(img.w, img.h) });
    }
    return textures.get(hash).key;
  };
  let mapKey = null, emissiveKey = null;
  for (const g of merged) {
    const m = g.mat;
    if (!m) continue;
    const base = texKey(m.getBaseColorTexture());
    if (base) mapKey = base;
    const emi = texKey(m.getEmissiveTexture());
    if (emi) emissiveKey = emi;
  }

  // Monta a malha nova (no nó da primeira malha com esqueleto) e apaga o resto.
  const target = skinned[0];
  const mesh = doc.createMesh(`${pack.id}:${model.id}`);
  for (const g of merged) {
    const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(g.pos)))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(g.nor)))
      .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(g.uv)))
      .setAttribute('JOINTS_0', acc('VEC4', new Uint16Array(g.jo)))
      .setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(g.we)))
      .setIndices(acc('SCALAR', g.pos.length / 3 > 65535 ? new Uint32Array(g.idx) : new Uint16Array(g.idx)))
      .setMaterial(g.mat);
    if (g.mat && texOf.get(g)) prim.setAttribute('_PART', acc('SCALAR', g.part));
    mesh.addPrimitive(prim);
    if (g.mat) {
      g.mat.setBaseColorTexture(null);
      g.mat.setEmissiveTexture(null);
      g.mat.setName(texOf.get(g) ? 'avatar' : g.mat.getName());
    }
  }
  for (const node of meshNodes) {
    if (node === target) continue;
    node.dispose();
  }
  const old = target.getMesh();
  target.setMesh(mesh);
  old.dispose();
  for (const t of rootDef.listTextures()) t.dispose();
  // keepAttributes: as coordenadas de textura ficam, mesmo sem a textura dentro do GLB (a paleta vem de fora).
  await doc.transform(prune({ keepAttributes: true }), dedup(), resample());

  const plain = await io.writeBinary(doc);
  // 6. Meshopt (vai para a demo) e Draco (só para comparar).
  const forMeshopt = await io.readBinary(plain);
  await forMeshopt.transform(
    // Nem o _PART (0 a 3, inteiro: o shader lê o número exato) nem as coordenadas de textura são quantizados: a
    // quantização delas depende de uma transformação presa à textura do material, e a paleta sai do GLB.
    quantize({ pattern: /^(POSITION|NORMAL|WEIGHTS_\d)$/ }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  const mo = await io.writeBinary(forMeshopt);
  const forDraco = await io.readBinary(plain);
  await forDraco.transform(draco());
  const dr = await io.writeBinary(forDraco);
  const id = `${pack.id}:${model.id}`;
  const file = `${pack.id}-${model.id}.glb`;
  writeFileSync(join(OUT, 'models', file), mo);
  writeFileSync(join(BENCH, `${pack.id}-${model.id}.draco.glb`), dr);
  const original = readFileSync(model.file).length;
  bench.push({ id, original, plain: plain.length, meshopt: mo.length, draco: dr.length });
  catalog.models.push({
    id,
    pack: pack.id,
    file,
    map: mapKey,
    ...(emissiveKey ? { emissive: emissiveKey } : {}),
    height: +height.toFixed(4),
    minY: +minY.toFixed(4),
    clips,
    parts,
    meanLuma,
    draws: merged.length,
    triangles: merged.reduce((a, g) => a + g.idx.length / 3, 0),
  });
  console.log(
    `${id.padEnd(26)} ${String(Math.round(original / 1024)).padStart(5)} KB ➔ ${String(Math.round(mo.length / 1024)).padStart(4)} KB meshopt · ${String(Math.round(dr.length / 1024)).padStart(4)} KB draco · ${merged.length} draw · partes ${parts.join('+') || '—'}${removed.length ? ` · sem ${removed.join(', ')}` : ''}`,
  );
}

for (const pack of PACKS) {
  catalog.packs.push({ id: pack.id, author: pack.author, title: pack.title, url: pack.url, license: 'CC0-1.0', filter: pack.filter });
  for (const model of pack.models) await prepare(pack, model);
}
catalog.textures = [...textures.values()].map(({ key, size }) => ({ key, source: size }));
writeFileSync(join(root, 'src/Content/avatars.generated.json'), JSON.stringify(catalog, null, 2) + '\n');
writeFileSync(join(root, 'src/Content/avatars-bench.json'), JSON.stringify(bench, null, 2) + '\n');
const sum = (k) => bench.reduce((a, b) => a + b[k], 0);
console.log(`\n${bench.length} personagens · original ${(sum('original') / 1048576).toFixed(1)} MB · meshopt ${(sum('meshopt') / 1048576).toFixed(2)} MB · draco ${(sum('draco') / 1048576).toFixed(2)} MB · ${textures.size} texturas`);

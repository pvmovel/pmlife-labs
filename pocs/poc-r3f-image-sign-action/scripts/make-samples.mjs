// Gera as amostras fictícias da demo (src/Content/samples/): as imagens das placas, desenhadas pixel a pixel e gravadas
// em PNG (zlib do Node, sem dependência), e o PDF do "Guia do Instituto Aurora", com o texto escrito à mão. Tudo é
// inventado; rode de novo só se mudar o desenho: `node scripts/make-samples.mjs`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Buffer } from 'node:buffer';

const OUT = new URL('../src/Content/samples/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/** Um PNG RGBA de w×h, com a cor de cada pixel vinda de paint(x, y) -> [r, g, b, a]. */
function png(w, h, paint) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = paint(x, y);
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const NAVY = [16, 32, 64];
const GOLD = [250, 176, 5];
const SKY = [120, 190, 230];
const WHITE = [248, 250, 252];

// A marca fictícia do "Instituto Aurora": o sol nascendo sobre três ondas, num fundo azul-escuro (1024×512).
writeFileSync(
  new URL('aurora-marca.png', OUT),
  png(1024, 512, (x, y) => {
    const dx = x - 512;
    const dy = y - 330;
    const r = Math.hypot(dx, dy);
    if (y < 330 && r < 150) return GOLD;
    if (y < 330 && r > 175 && r < 290) {
      const ang = Math.atan2(-dy, dx);
      if (Math.abs(((ang / (Math.PI / 9)) % 1) - 0.5) < 0.18) return GOLD;
    }
    for (let k = 0; k < 3; k++) {
      const base = 355 + k * 40;
      if (Math.abs(y - (base + 10 * Math.sin((x + k * 60) / 45))) < 8 && x > 180 && x < 844) return k === 0 ? WHITE : SKY;
    }
    if (x < 14 || x > 1009 || y < 14 || y > 497) return GOLD;
    return NAVY;
  }),
);

// A placa de boas-vindas (no chão): uma seta para dentro da sala, sobre um fundo claro (768×512).
writeFileSync(
  new URL('boas-vindas.png', OUT),
  png(768, 512, (x, y) => {
    const inArrowBody = x > 170 && x < 470 && y > 206 && y < 306;
    const inArrowHead = x >= 470 && x < 620 && Math.abs(y - 256) < (620 - x) * 1.0;
    if (inArrowBody || inArrowHead) return [12, 133, 153];
    if (x < 18 || x > 749 || y < 18 || y > 493) return NAVY;
    return WHITE;
  }),
);

// A placa da biblioteca (na parede, abre o PDF): um livro aberto, com transparência fora do cartão (512×512).
writeFileSync(
  new URL('biblioteca.png', OUT),
  png(512, 512, (x, y) => {
    const card = Math.hypot(Math.max(Math.abs(x - 256) - 200, 0), Math.max(Math.abs(y - 256) - 200, 0)) < 40;
    if (!card) return [0, 0, 0, 0];
    const page = y > 150 && y < 380 && Math.abs(x - 256) > 8 && Math.abs(x - 256) < 170 - (y - 150) * 0.05;
    if (page) {
      const line = (y - 180) % 34 < 6 && y > 180 && y < 360 && Math.abs(x - 256) > 36 && Math.abs(x - 256) < 140;
      return line ? [148, 163, 184] : WHITE;
    }
    return [25, 113, 194];
  }),
);

// O "Guia do Instituto Aurora" (fictício), um PDF de uma página com o texto em Helvetica.
const lines = ['Instituto Aurora (ficticio)', '', 'Guia do aluno', '', 'Este PDF e uma amostra do PMLife Labs.', 'No produto, ele fica na pasta da instituicao,', 'fora do site, e abre pela sessao do aluno.'];
const text = lines.map((l, i) => `BT /F1 ${i === 0 ? 22 : 14} Tf 72 ${720 - i * 26} Td (${l}) Tj ET`).join('\n');
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
];
let pdf = '%PDF-1.7\n';
const offsets = [];
objects.forEach((o, i) => {
  offsets.push(Buffer.byteLength(pdf));
  pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
});
const xref = Buffer.byteLength(pdf);
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(new URL('guia-aurora.pdf', OUT), pdf);

console.log('amostras gravadas em src/Content/samples/');

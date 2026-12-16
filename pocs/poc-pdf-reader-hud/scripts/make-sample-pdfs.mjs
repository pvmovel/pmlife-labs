// Gera os dois PDFs fictícios da demo, sem biblioteca: o PDF é escrito à mão (objetos, xref e trailer), com a fonte
// Helvetica padrão (WinAnsiEncoding, que tem os acentos do português) e o índice (os marcadores do PDF, /Outlines).
//   - apostila-ficticia.pdf: 12 páginas em pé (A4), 4 capítulos no índice, texto corrido para a rolagem;
//   - slides-ficticios.pdf: 12 slides deitados (16:9), um marcador por slide, para o modo slide.
// O conteúdo é inventado (uma aula de "Git para iniciantes"), sem material real nem dado de pessoa.
// Rodar: node scripts/make-sample-pdfs.mjs (os arquivos saem em src/Content/pdfs/ e são importados com hash).
import { writeFileSync } from 'node:fs';

const OUT = new URL('../src/Content/pdfs/', import.meta.url);

/** O texto vira bytes Latin-1 (WinAnsi) escapados para uma string literal do PDF. */
function pdfString(text) {
  let out = '(';
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code > 0xff) throw new Error(`caractere fora do WinAnsi: ${ch}`);
    if (ch === '(' || ch === ')' || ch === '\\') out += `\\${ch}`;
    else if (code < 0x20 || code > 0x7e) out += `\\${code.toString(8).padStart(3, '0')}`;
    else out += ch;
  }
  return `${out})`;
}

/** Quebra o parágrafo em linhas de até `width` caracteres (a Helvetica não é monoespaçada; a margem cobre). */
function wrap(text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if ((line + ' ' + word).trim().length > width) {
      lines.push(line);
      line = word;
    } else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return lines;
}

function buildPdf({ size: [W, H], pages, outline }) {
  const objects = []; // índice 0 = objeto 1
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add(null);
  const pagesObj = add(null);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pageIds = [];
  for (const page of pages) {
    const ops = ['0.95 0.96 0.98 rg', `0 0 ${W} ${H} re f`, '0.12 0.16 0.24 rg'];
    for (const { text, x, y, size, strong } of page) ops.push(`BT /${strong ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td ${pdfString(text)} Tj ET`);
    const stream = ops.join('\n');
    const content = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${font} 0 R /F2 ${bold} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  // O índice: uma lista plana de marcadores (Title, Dest para a página, Prev/Next entre irmãos).
  const outlinesObj = add(null);
  const itemIds = outline.map(() => add(null));
  outline.forEach(({ title, page }, i) => {
    const links = [i > 0 ? `/Prev ${itemIds[i - 1]} 0 R` : '', i < itemIds.length - 1 ? `/Next ${itemIds[i + 1]} 0 R` : ''].join(' ');
    objects[itemIds[i] - 1] = `<< /Title ${pdfString(title)} /Parent ${outlinesObj} 0 R ${links} /Dest [${pageIds[page - 1]} 0 R /Fit] >>`;
  });
  objects[outlinesObj - 1] = `<< /Type /Outlines /First ${itemIds[0]} 0 R /Last ${itemIds[itemIds.length - 1]} 0 R /Count ${itemIds.length} >>`;
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R /Outlines ${outlinesObj} 0 R /PageMode /UseOutlines /Lang (pt-BR) >>`;
  const info = add(`<< /Title ${pdfString('Material fictício · PMLife Labs')} /Producer (make-sample-pdfs.mjs) >>`);

  let pdf = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

// --- A apostila: A4 em pé, 4 capítulos de 3 páginas ---
const chapters = [
  ['1. O que é controle de versão', 'Guardar cada versão do trabalho, voltar atrás quando algo quebra e saber quem mudou o quê.'],
  ['2. O primeiro repositório', 'git init cria o repositório; git status mostra o que mudou; git add escolhe o que entra no próximo commit.'],
  ['3. Commits e histórico', 'Cada commit é uma foto do projeto com uma mensagem; git log conta a história e git diff mostra a diferença.'],
  ['4. Branches e merge', 'A branch é uma linha paralela de trabalho; o merge junta as linhas; o conflito pede uma decisão de quem edita.'],
];
const filler =
  'Este é um texto fictício de exemplo, escrito para a demonstração do leitor de PDF. Ele existe para ocupar a página e permitir testar a rolagem, o zoom, a seleção e a busca do navegador. A palavra-chave desta página é a que aparece no título; procure por ela com Ctrl+F.';
const apostilaPages = [];
for (let c = 0; c < chapters.length; c++) {
  for (let p = 0; p < 3; p++) {
    const n = c * 3 + p + 1;
    const [title, lead] = chapters[c];
    const items = [
      { text: 'Git para iniciantes · apostila fictícia', x: 56, y: 800, size: 9 },
      { text: p === 0 ? title : `${title} (continuação)`, x: 56, y: 740, size: 22, strong: true },
    ];
    let y = 700;
    for (const line of wrap(lead, 80)) {
      items.push({ text: line, x: 56, y, size: 12 });
      y -= 18;
    }
    y -= 12;
    for (let k = 0; k < 4; k++) {
      for (const line of wrap(`${filler} (parágrafo ${k + 1} da página ${n})`, 88)) {
        items.push({ text: line, x: 56, y, size: 11 });
        y -= 16;
      }
      y -= 10;
    }
    items.push({ text: `Página ${n} de 12`, x: 500, y: 40, size: 9 });
    apostilaPages.push(items);
  }
}
writeFileSync(
  new URL('apostila-ficticia.pdf', OUT),
  buildPdf({ size: [595, 842], pages: apostilaPages, outline: chapters.map(([title], c) => ({ title, page: c * 3 + 1 })) }),
);

// --- Os slides: 16:9 deitado, 12 slides ---
const slideTitles = [
  'Git para iniciantes',
  'Por que versionar?',
  'git init',
  'git status',
  'git add',
  'git commit',
  'git log',
  'git diff',
  'Branches',
  'Merge',
  'Conflitos',
  'Resumo da aula',
];
const slidePages = slideTitles.map((title, i) => [
  { text: `Slide ${i + 1} de 12`, x: 40, y: 500, size: 14 },
  { text: title, x: 40, y: 380, size: 44, strong: true },
  { text: 'Aula fictícia de exemplo · PMLife Labs', x: 40, y: 330, size: 18 },
  { text: i === 0 ? 'Use as setas para passar os slides.' : `Tópico ${i + 1}: ${title.toLowerCase()}.`, x: 40, y: 200, size: 20 },
]);
writeFileSync(
  new URL('slides-ficticios.pdf', OUT),
  buildPdf({ size: [960, 540], pages: slidePages, outline: slideTitles.map((title, i) => ({ title: `${i + 1}. ${title}`, page: i + 1 })) }),
);

console.log('PDFs gerados em src/Content/pdfs/');

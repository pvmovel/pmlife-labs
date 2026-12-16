# PoC: leitor de PDF no campus

## O que esta PoC mostra

Uma sala simulada com **dois objetos PDF**, como o autor os poria no editor do mundo. O material é fictício, uma aula de "Git para iniciantes":

| Objeto | O PDF | Abre no modo |
| :--- | :--- | :--- |
| **Slides da aula** | 12 slides deitados (16:9), um marcador por slide | **slide** |
| **Apostila** | 12 páginas em pé (A4), com 4 capítulos no índice | **rolagem** |

- **O pdf.js só vem quando o aluno abre um PDF.** O leitor e o pdf.js formam um chunk à parte, e o bundle inicial não tem nada dele.
- **O modo slide:** uma página por vez, do tamanho que cabe na tela. No toque, o deslize lateral passa a página.
- **O modo rolagem:**
  - as páginas ficam em coluna, com zoom de 50% a 200%, pelos botões, pelas teclas + e − ou pela pinça;
  - o índice vem dos marcadores do PDF e leva ao capítulo;
  - só as páginas perto da tela ficam desenhadas, e as outras liberam a memória.
- **A camada de texto do pdf.js** fica por cima do desenho. Com ela, o leitor de tela lê a página, dá para selecionar o texto, e o Ctrl+F do navegador encontra o texto.
- **Onde o aluno parou:** a página e o modo de cada PDF ficam guardados no aparelho. Ao reabrir, mesmo depois de recarregar, o leitor volta à mesma página.
- **O botão "Baixar PDF"** só aparece quando o autor liga. Na demo, a chave "Permitir baixar" faz o papel do campo do autor.
- **Tudo pelo teclado:**

| Tecla | Slide | Rolagem |
| :--- | :--- | :--- |
| **→** ou **PageDown** | próxima página | (rola) |
| **←** ou **PageUp** | página anterior | (rola) |
| **↑ ↓** | — | rolam |
| **+** e **−** | — | zoom |
| **Home** e **End** | primeira e última | primeira e última |
| **Ctrl+F** | busca do navegador | busca do navegador |
| **Esc** | fecha | fecha |

As decisões do Pablo (2026-12-16) que a PoC segue:
- **O modo inicial:** o autor escolhe, e o padrão é o slide. O aluno troca quando quiser.
- **Onde parou:** fica guardado só no aparelho.
- **O botão de baixar:** o autor decide, e o padrão é sem botão.
- **O PDF da placa de imagem (US81):** passa a abrir neste leitor. Isso fica para a Etapa 2.
- **O pdf.js "legacy":** é o build para navegadores mais antigos (ver o Achado).

## Como funciona

```text
scripts/
├── make-sample-pdfs.mjs     gera os 2 PDFs fictícios à mão (objetos, xref e índice), sem biblioteca
└── e2e.mjs                  a prova no Chrome headless
src/
├── Content/
│   ├── pdfs/                os 2 PDFs fictícios (importados pelo código, com hash)
│   └── Locales/             os textos da tela (pt-BR e en-US)
├── Domain/                  TypeScript puro
│   ├── Reader.ts            a página, o modo e o zoom; as teclas por modo; o deslize e a pinça
│   ├── ReaderOptions.ts     os campos do autor (arquivo, modo inicial, baixar) e o validador
│   ├── Resume.ts            onde o aluno parou, com o que não se lê mais descartado
│   └── Outline.ts           o índice: a árvore de marcadores vira uma lista com a profundidade
└── Presentation/
    ├── pdf/PdfSource.ts     a porta do PDF (o leitor só conhece isto)
    ├── pdf/pdfjsSource.ts   o adaptador do pdf.js: o worker com hash, as fontes na pasta da versão
    ├── HUD/PdfReaderLoader.tsx  o ponto de corte do bundle (o import() do leitor e do pdf.js)
    ├── HUD/PdfReader.tsx    a janela do leitor: slide, rolagem, índice, zoom, teclado e toque
    ├── HUD/Modal.tsx        a janela acessível: foco preso, Esc e o foco de volta
    ├── storage.ts           onde parou, no localStorage
    └── App.tsx              a sala simulada e o status do que já foi baixado
```

| Técnica | Por quê |
| :--- | :--- |
| **O leitor num chunk à parte** | O `import()` do leitor e do adaptador só acontece ao abrir o primeiro PDF. Até lá, o campus não baixa nada do pdf.js. |
| **O worker com hash, do próprio site** | O worker vem por `import … ?url` e o Vite põe o hash no nome. Nada vem de CDN, e o cache longo vale. |
| **As fontes do pdf.js na pasta da versão** | O pdf.js busca as fontes padrão, os CMaps, os perfis ICC e os decodificadores WASM por pasta, então não dá para pôr hash arquivo a arquivo. O plugin do `vite.config.ts` os publica em `pdfjs-<versão>/`. A versão nova nasce noutra pasta, e o cache do Cloudflare nunca serve a antiga. |
| **A porta do PDF** | O leitor fala com `PdfSource`, `PdfDocument` e `PdfPage`. Os testes de tela usam um PDF falso, sem pdf.js nem canvas, e o pdf.js de verdade é provado no e2e. |
| **Desenhar só o que está perto** | Na rolagem, um `IntersectionObserver` desenha as páginas a até uma tela e meia da área visível. As outras viram espaço reservado, com o canvas esvaziado. Um PDF de 300 páginas não estoura a memória do celular. |
| **A nitidez sem exagero** | O canvas usa a densidade da tela, mas no máximo 2×, para o desenho ficar nítido sem pesar no celular. |
| **A troca de modo mantém a página** | Quem estava no slide 4 continua na página 4 da rolagem, e vice-versa. |
| **As setas da rolagem são do navegador** | Na rolagem, ↑ ↓ e PageUp/PageDown rolam do jeito nativo, porque o foco fica na área das páginas. O leitor só captura + e −, Home e End. |
| **O que vem do aparelho não é confiável** | O `resumeFrom` descarta a página que deixou de existir numa versão nova do PDF e o modo desconhecido. Nesses casos, vale o modo do autor e a página 1. |

### Medido (build de produção, gzip)

| Parte | Tamanho | Quando vem |
| :--- | :--- | :--- |
| Bundle inicial (React e a página) | 70,9 KB | na carga |
| Leitor e pdf.js (`PdfReader` + `pdfjsSource`) | 151,2 KB | ao abrir o primeiro PDF |
| Worker do pdf.js | 387,6 KB | ao abrir o primeiro PDF |
| Fontes, CMaps e WASM do pdf.js | só o que o PDF pedir | quando o PDF precisa (os de exemplo não pedem nada) |

### Testes

**No Node** (`yarn test`, 29 testes):

- **a navegação:**
  - o Gherkin da US63: → três vezes leva à página 4;
  - as pontas, o Home e o End;
  - a troca de modo mantendo a página;
  - o ir a uma página com o valor fora do limite;
- **as teclas por modo, o zoom em degraus, o deslize e a pinça;**
- **as opções do autor:** os padrões (slide e sem baixar) e cada campo errado, com o código e o caminho;
- **onde parou:** a página e o modo guardados, e o que não se lê mais;
- **o índice:** a árvore achatada, sem o marcador sem destino;
- **a tela, com um PDF falso:**
  - o foco na página;
  - o teclado;
  - reabrir onde parou;
  - o zoom;
  - o índice;
  - o botão de baixar;
  - o Esc, que libera o documento;
  - o PDF que não abre;
  - a página da demo sem o pdf.js.

**No Chrome headless** (`yarn e2e`), com o build e o pdf.js de verdade:

- **o bundle:** os tamanhos medidos e nenhum arquivo do pdf.js no bundle inicial;
- **o Gherkin "Leitor fora do bundle inicial":** a página aberta não baixa nada do pdf.js;
- **o slide só pelo teclado:**
  - o Tab e o Enter abrem o leitor, com o foco na página;
  - o Gherkin "Modo slide pelo teclado": → três vezes mostra a página 4;
  - o desenho não está em branco, e a camada de texto tem o texto da página;
  - o worker veio do próprio site, com hash;
  - o Esc fecha e devolve o foco;
- **onde parou:** fechar e reabrir, e recarregar a página, voltam à página 4;
- **a rolagem:**
  - a apostila abre no modo do autor;
  - o índice leva à página 7;
  - o + aumenta a página em 25%;
  - o End vai à 12;
  - só 7 de 12 páginas ficam desenhadas;
  - o Ctrl+F do navegador acha o texto da página na tela;
  - a troca para o slide mantém a página;
- **o baixar:** sem o campo do autor não há botão; com ele, o botão aponta para o PDF com hash;
- **no celular (iPhone 13 emulado):**
  - o leitor ocupa a tela inteira;
  - o deslize passa a página;
  - a pinça leva a 200%;
  - as teclas somem, e nada passa da largura;
- **nenhum erro e nenhuma requisição a outra origem.**

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e no Chrome headless
yarn dev      # demo em http://localhost:5173
yarn sample   # gera de novo os 2 PDFs fictícios
```

## Achados

- **O build padrão do pdf.js 6 não abre em navegador um pouco antigo.**
  - O build moderno usa o `Uint8Array.prototype.toHex`, que só existe no Chrome 140 e no Safari 18.2. No Chrome 139, o PDF não abria ("a.toHex is not a function").
  - A PoC usa o build **legacy**, que o pdf.js indica para navegadores mais antigos: Chrome e Edge 125+, Firefox ESR e Safari 18+. Ele custa cerca de 43 KB gzip a mais, baixados só na primeira abertura. Decisão do Pablo, 2026-12-16.
  - No produto, o e2e precisa rodar num Chrome que não seja o mais novo, para pegar a próxima vez que isso acontecer.
- **A página trocada no meio do toque engolia o toque seguinte.**
  - No slide, o dedo pousava na página (no canvas ou num trecho da camada de texto). O deslize trocava a página, e esse elemento saía do DOM antes do `touchend`. O Chrome perdia o fim do gesto e descartava o clique do toque seguinte.
  - O e2e pegou isso no botão "rolagem". Agora, no toque, a página do slide não recebe eventos, e o gesto fica com a área do leitor, que não muda.
  - Mesmo assim, o primeiro roteiro ainda perdia o toque no CI. O teste movia o dedo 100 px num evento só, e o Chrome entendia isso como um "arremesso" (fling). Ele suprime de propósito o toque seguinte, porque no celular o toque durante um arremesso só o interrompe. Com o deslize na velocidade de um dedo, nenhum toque se perdeu em 8 tentativas. Com o salto, perdiam-se 3 a 4 de 8.
- **O worker é um `.mjs`.** O navegador só aceita o worker de módulo com um MIME de JavaScript, e o Apache pode não conhecer a extensão. O `.htaccess` do labs ganhou `AddType text/javascript .mjs`, e o smoke do Deploy Labs confere o `Content-Type`. O `pmlife` precisa da mesma linha.

## Limites

- **O Ctrl+F do navegador só acha o texto das páginas desenhadas:** a da tela e as vizinhas. As páginas distantes ficam fora da busca, porque são descartadas para poupar memória. Uma busca no PDF inteiro, pela API de texto do pdf.js, fica para depois, se as instituições pedirem.
- **Sem servidor:** no produto (Etapa 2), o arquivo vem da biblioteca da instituição (US62), servido pela sessão, ou do acervo público da vitrine. Onde o aluno parou vai para o SQLite WASM do aparelho.
- **O baixar não é uma trava:** o arquivo chega ao navegador de qualquer jeito. O campo só tira o botão, para respeitar quem vende o material.
- **Leitor de tela:** a camada de texto, a página anunciada (`aria-live`) e o foco seguem o WAI-ARIA, e os testes conferem cada um. A conferência com um leitor de tela de verdade fica para a homolog do produto.

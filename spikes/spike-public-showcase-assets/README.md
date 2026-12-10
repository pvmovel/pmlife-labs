# Spike: o acervo público da vitrine

**Pergunta:** a placa de imagem da sala aponta para a biblioteca do curso, que só abre para quem tem matrícula. O curso de demonstração da plataforma é aberto a qualquer visitante, sem conta: com a biblioteca, ele não veria nada. Dá para a plataforma ter um acervo público próprio, com imagens e PDFs, que:
- passe pelo Cloudflare sem que ninguém veja uma versão antiga;
- só o curso da plataforma use;
- não abra nenhum caminho para a biblioteca protegida das instituições?

**Resposta:** sim, com três peças:
1. **Os arquivos são importados pelo código.** O Vite os publica com o hash do conteúdo no nome e com cache de um ano (`immutable`). A versão nova tem outro nome, e o Cloudflare nunca serve a antiga.
2. **O documento aponta para o acervo com `public:<nome>`,** nos mesmos campos da placa (`image` e `actionFile`). Nada muda no registro de tipos nem no editor.
3. **Uma regra única de quem pode usar o acervo,** igual no TypeScript e no PHP, provada pelos mesmos 20 casos.

## A regra

| Quem publica | O acervo público |
| :--- | :--- |
| O curso da plataforma | pode usar, com um nome do manifesto e do tipo certo (o PDF não serve de imagem) |
| O curso da instituição | **não** pode (`PUBLIC_ASSET_NOT_ALLOWED`) |
| A camada da instituição sobre o curso da plataforma | mantém o que veio da plataforma, mas não acrescenta nem troca nenhuma referência pública |
| A cópia do curso da plataforma | igual à camada: as placas copiadas continuam valendo, e a placa nova da instituição não usa o acervo |

**Como o lugar da placa é identificado.** Pelos ids da fase, do prédio e da placa, e não pela posição na lista. Assim, um objeto a mais da instituição não desloca as placas da plataforma, e a mesma placa em outro prédio não herda a referência.

**Quem não é placa fica de fora.** Um quadro com um campo `image` não passa pela regra.

O nome do acervo só aceita minúsculas, números e hífen. `public:../../php/config` é recusado antes de qualquer leitura de arquivo, e o arquivo nunca é procurado pelo nome do documento: só pelo manifesto.

### Achados que o spike trouxe
- **A camada e a cópia.** O servidor valida o curso já combinado com a camada da instituição. Esse curso traz as referências públicas da plataforma, e elas são legítimas. Por isso a regra compara com o curso de origem: a camada é a versão adotada, e a cópia é a versão guardada no `copiedFrom`. Ela não recusa toda referência pública num documento de instituição.
- **O PDF não pode virar `data:`.** O navegador recusa abrir `data:` como página, e o PDF precisa abrir em outra aba. Por isso o build usa `assetsInlineLimit: 0`, e o teste do build confere que nada do acervo foi embutido no bundle.

## Os arquivos de exemplo
São desenhados pelo próprio spike (`yarn assets`, com `scripts/make-assets.py`), sem nada de terceiros e sem licença a conferir. Os textos são genéricos e bilíngues:

| Nome | Arquivo | Tamanho |
| :--- | :--- | :--- |
| `jornada-discovery` | PNG 1024 × 576, o mapa da jornada | ~11 KB |
| `funil-metricas` | PNG 1024 × 576, o funil de métricas e a North Star | ~11 KB |
| `template-entrevista` | PDF de uma página com texto de verdade (Helvetica, WinAnsi), o roteiro de entrevista de discovery | ~2 KB |

As imagens usam uma paleta reduzida, para ficarem leves no celular.

## O que o `yarn verify` prova (sem internet)
- **Fronteiras (ESLint):** o Domain é TypeScript puro; só a Presentation conhece o DOM e o `import.meta.glob`.
- **TypeScript (Vitest):**
  - os 20 casos de [`cases/documents.json`](cases/documents.json);
  - o lugar da placa pelos ids;
  - a tela: cada nome do manifesto tem a URL do arquivo importado, nunca `data:`, e a placa resolve o acervo pela URL do build e a biblioteca pela rota protegida de sempre.
- **PHP (`scripts/verify.php`):**
  - os mesmos 20 casos, com o mesmo resultado;
  - o manifesto: cada arquivo existe, com o nome seguro e a assinatura do tipo (PNG ou PDF);
  - nenhum arquivo na pasta fica fora do manifesto.
- **Build (`scripts/check-build.mjs`):** cada arquivo sai em `assets/<nome>-<hash>.<ext>`, o bundle aponta para o nome com hash, e nada do acervo vira `data:`.

### No ar
O `.htaccess` do labs dá `Cache-Control: public, max-age=31536000, immutable` a tudo em `dist/assets/` (e, no produto, o `public/.htaccess` faz o mesmo em `assets/`). Para conferir:

```bash
curl -sI <endereço da demo>/dist/assets/template-entrevista-<hash>.pdf | grep -iE 'content-type|cache-control'
# content-type: application/pdf
# cache-control: public, max-age=31536000, immutable
```

## Como vai para o produto (US86, Etapa 2)
- O manifesto e os arquivos vão para `src/Content/Platform/showcase-assets/`. O build copia o manifesto para o servidor, para o validador PHP.
- A regra entra nos dois validadores do documento. O PHP chama com o contexto de quem publica:
  - o curso da plataforma, no CI;
  - o curso da instituição, na publicação;
  - a camada, com a versão adotada;
  - a cópia, com a versão do `copiedFrom`.
- A tela resolve `public:` na placa (a imagem e a ação "abrir arquivo") pela URL do build. A biblioteca protegida não muda.
- O editor do mundo não precisa do acervo: o curso da plataforma é versionado no repositório, e o admin não o edita. O acervo também não aparece para as instituições.

## Como rodar
```bash
yarn install
yarn verify     # lint, typecheck, os testes TS, os testes PHP, o build e a conferência do build
yarn assets     # refaz as imagens e o PDF de exemplo (precisa do Python com o Pillow)
yarn dev        # a demo: os arquivos como a placa os vê e os casos rodados no navegador
```

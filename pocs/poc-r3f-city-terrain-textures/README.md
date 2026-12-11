# PoC: a cidade com textura (o padrão para toda cidade, sem mexer no banco)

## O que esta PoC mostra

As quatro cidades fictícias da [PoC das ruas](../poc-r3f-city-blocks-streets) (sem ruas, grade 3×3, grade 5×5 e
radial), **publicadas sem nenhum campo de textura**, como as que já existem no banco de cada instituição. Elas abrem no
**padrão do catálogo**: grama nas quadras, asfalto nas ruas, calçada de concreto e a fachada de concreto **na cor de cada
prédio**. Nenhuma cidade precisou ser republicada, e nenhum dado mudou.

| Na demo | O que acontece |
| :--- | :--- |
| **1 a 4** (ou os botões) | trocam a cidade; cada uma guarda as próprias escolhas |
| **G, R, C e F** | trocam a textura do chão, das ruas, das calçadas e das fachadas da cidade inteira, até a "Lisa (sem textura)" |
| **B** | troca a textura da quadra mais perto do avatar: "como o chão" ➔ cada textura de chão ➔ "como o chão" |
| **X** | troca a fachada do prédio no alcance: "como a cidade" ➔ cada fachada ➔ "como a cidade" |
| **Y** | o **mostruário**: cada prédio ganha uma fachada diferente, para comparar lado a lado; de novo, as próximas (duas vezes mostram todas) |
| **0** | volta ao padrão da plataforma: a cidade fica igual à publicada antes das texturas |
| **Q** | troca a resolução das texturas: 512 px (computador) ou 256 px (celular) |
| **P** | tenta publicar uma fachada que não está no catálogo: **recusada**, apontando o campo (`SURFACE_UNKNOWN em /buildings/0/surface`), e nada muda |
| andar com **WASD** ou as setas | o avatar anda pelas ruas e quadras; o aviso mostra o prédio no alcance e a fachada dele |

O painel abaixo da cena mostra a escolha de cada parte (e se é o padrão), o peso das texturas (baixado e na GPU) e os
draw calls de cada quadro. A cidade e os nomes dos prédios são inventados.

## O catálogo

| Parte | Padrão | Outras escolhas |
| :--- | :--- | :--- |
| Chão (e quadras) | grama | terra, areia, piso de pedra, lisa |
| Ruas | asfalto | paralelepípedo, terra batida, lisa |
| Calçadas | calçada de concreto | pedra portuguesa, lisa |
| Fachadas | concreto | tijolo, vidro, reboco, vidro com brises, vidro escuro, vidro espelhado, escritório aceso, escritório com janelas, porcelanato, metal ondulado, painéis de concreto, placas escuras, telha metálica, lisa |

As 22 imagens são **CC0** (domínio público): 19 do [ambientCG](https://ambientcg.com/) e 3 do
[Poly Haven](https://polyhaven.com/). De cada material, só o mapa de cor, reduzido para **WebP** de 512 e de 256 px.

**As fachadas com janelas** (os vidros, os escritórios e as placas escuras) têm `tint: false` no catálogo: a cor do
prédio só tinge de leve (20%), senão o vidro sairia vermelho ou roxo. As outras (concreto, tijolo, reboco, porcelanato e
as chapas) são multiplicadas pela cor inteira do prédio. O mosaico das fachadas com janelas faz cada andar ter cerca de
1,25 m, na escala dos prédios da demo. A fonte de cada arquivo está em
[`src/Content/surfaces/LICENSES.md`](src/Content/surfaces/LICENSES.md).

## Como funciona

```text
src/
├── Content/surfaces.json              o catálogo: id, parte, padrão, arquivo e quantos metros a textura cobre
├── Content/surfaces/                  as 24 imagens WebP (12 materiais × 512 e 256 px) e o manifesto de licenças
├── Domain/Surfaces.ts                 TypeScript puro: o padrão, a prioridade, as regras e as malhas do chão
├── Domain/Editing.ts                  o editor mínimo: trocar, voltar ao padrão e publicar só sem problemas
└── Presentation/Engine3D/
    ├── surfaceTextures.ts             cada imagem importada pelo código (com hash), baixada uma vez só
    ├── Ground3D.tsx                   o chão e as quadras com textura própria (uma malha por textura)
    ├── Streets3D.tsx                  as ruas e as calçadas (2 malhas), agora com textura
    └── Building3D.tsx                 a fachada com textura, tingida pela cor do prédio
```

| Técnica | Por quê |
| :--- | :--- |
| **O padrão vale quando o documento não escolhe** | Sem o campo `surfaces`, a cidade usa a textura `default` de cada parte do catálogo. É assim que **toda cidade que já existe** ganha a textura no deploy: as versões publicadas são imutáveis (o hash e o ETag valem para os bytes exatos), e reescrevê-las no banco de cada instituição seria arriscado e desnecessário. Trocar o padrão no futuro é mudar uma linha do catálogo. |
| **Escolhas opcionais, em 3 níveis** | `surfaces` (chão, ruas, calçadas e fachadas da cidade inteira), `blocks` (uma quadra) e `surface` em cada prédio. A prioridade é: prédio ou quadra ➔ cidade ➔ padrão. |
| **A quadra pelo ponto, não pelo número** | `blocks: [{ at: [x, z], surface }]`: a quadra é a que contém o ponto. Se o autor mexe nas ruas sem tirar o ponto da quadra, a escolha continua valendo. |
| **As regras** | Id fora do catálogo (`SURFACE_UNKNOWN`), textura de outra parte, como asfalto na fachada (`SURFACE_WRONG_KIND`), ponto fora de toda quadra ou numa cidade sem grade (`BLOCK_POINT_OUTSIDE`) e duas escolhas para a mesma quadra (`BLOCK_DUPLICATE`), sempre apontando o campo. |
| **A cor lisa é uma escolha** | "Lisa (sem textura)" existe em cada parte: o autor que preferir o visual de antes escolhe e publica. No chão liso da cidade sem ruas, a grade de referência volta. |
| **A fachada tingida** | A textura multiplica a cor do prédio: cada prédio continua com a sua cor, e a fachada ganha o desenho. A repetição segue o tamanho do prédio, para o tijolo não esticar. |
| **Coordenadas de textura em metros** | O chão, as quadras e as ruas usam u = x e v = z. A malha não depende da textura (o mosaico é só a repetição do material), e as quadras vizinhas e as ruas que se cruzam continuam o desenho sem emenda. |
| **Sem draw call a mais** | A textura entra no material que já existia: o chão é 1 malha, as ruas e as calçadas são 2, e cada prédio continua com a dele. Só uma quadra com textura diferente do chão custa 1 draw call **por textura** (as quadras iguais se juntam). |
| **Faces para cima** | Os triângulos do chão e das ruas giram no sentido anti-horário visto de cima, e o material desenha só a frente. A PoC das ruas tinha a ordem invertida (o asfalto saía quase preto com o material de dois lados); aqui ela está corrigida, com teste. |
| **Hash e cache** | As imagens são importadas pelo código (`import.meta.glob` com `?url`): o build dá um hash a cada uma, e uma textura nova nunca fica presa no cache do navegador nem da CDN. As menores de 4 KB vão dentro do próprio bundle. |
| **Só o que a cidade usa** | Cada imagem é baixada uma vez e enviada à GPU uma vez só; cada material usa um clone que compartilha a imagem e muda só a repetição. A cidade sem ruas nem baixa o asfalto. Enquanto a textura chega, a cidade aparece na cor lisa. |

### O peso e os draw calls (Chrome headless)

| Cidade | Draw calls | Na PoC das ruas | Texturas baixadas | Na GPU |
| :--- | :--- | :--- | :--- | :--- |
| sem ruas | 27 | 28 | grama e concreto | — |
| grade 3×3 | 38 | 38 | 4 | 5,3 MB (512 px) |
| grade 5×5 | 46 | 46 | 4 | 5,3 MB (512 px) |
| radial | 37 | 37 | 4 | 5,3 MB (512 px) |
| grade 3×3 no celular | 28 | — | 4 | **1,3 MB (256 px)** |

O padrão inteiro (4 imagens de 512 px) pesa **138 KB baixados**; em 256 px, menos de 30 KB. O catálogo inteiro (22 imagens), nas duas
resoluções, soma cerca de 1 MB, mas só se baixa o que a cidade usa. As texturas **não acrescentam nenhum draw call**, e o pior caso continua 46 de 100.

### WebP ou KTX2

**WebP.** Com imagens tão pequenas, o KTX2 (Basis Universal) não compensa agora: ele economiza memória na GPU (a imagem
fica comprimida lá dentro), mas exige o decodificador WASM (cerca de 580 KB a mais no primeiro acesso) e um codificador
no build. Com o padrão em 5,3 MB de GPU no computador e 1,3 MB no celular, a memória não é o gargalo. O KTX2 fica como o
caminho se o catálogo crescer para texturas de 1024 px ou mais.

### Testes

**No Node** (`yarn test`, 67 testes):

- **o domínio das texturas** (`Surfaces.spec.ts`): o catálogo (um padrão por parte), os cenários do Gherkin (a cidade de
  antes ganha o padrão, a quadra com textura, o prédio com fachada própria, a textura desconhecida recusada, a cor lisa
  por escolha), a prioridade, a quadra pelo ponto, o editor e as malhas do chão;
- **o domínio das ruas** (`Streets.spec.ts`), herdado da US79, agora com o teste das faces para cima;
- **a tela** (`App.spec.tsx`): as teclas, o painel, cada cidade com as próprias escolhas, nada disparando enquanto se
  digita, e o inglês;
- **a escala, o joystick e a câmera**, herdados da US79, da US29 e da US20.

**No Chrome headless** (`yarn e2e`, o build de verdade, com WebGL por software):

1. as 4 cidades, sem campo de textura, desenham o padrão (lido do grafo do three.js), dentro do orçamento, com o peso medido;
2. B pinta a quadra mais perto de terra (1 draw call a mais), e X troca só a fachada do Ginásio para tijolo;
3. P: a publicação recusada, apontando o campo, e a cena igual; 0 volta ao padrão; Y monta o mostruário (14 fachadas em
   duas vezes, sem draw call a mais);
4. a cor lisa no chão da cidade sem ruas, com a grade de antes;
5. Q troca para 256 px; no celular emulado, as texturas já abrem em 256 px, sem teclas na tela e nada passando da largura;
6. toda imagem baixada tem hash no nome, nenhum erro na página e nenhuma requisição a outra origem.

## Como rodar

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e no Chrome headless
yarn dev      # demo em http://localhost:5173
```

## O que vai para o produto (US90, Etapa 2)

- o catálogo de texturas, lido pelo TypeScript e pelo PHP, com o manifesto de licenças;
- o padrão para toda cidade sem o campo, sem migration e sem versão nova no banco;
- os campos opcionais `surfaces`, `blocks` e `surface` no documento da cidade (ADR-012, schema 1), com as regras nos
  validadores TypeScript e PHP e os casos de conformidade;
- o chão, as ruas, as calçadas e as fachadas com textura, dentro do orçamento da US56, em 256 px no celular;
- no editor do mundo, a escolha de cada parte, da quadra e do prédio, com "Padrão da plataforma";
- o curso da vitrine com cada textura em alguma cidade.

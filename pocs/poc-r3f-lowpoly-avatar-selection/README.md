# PoC: o avatar low-poly animado, escolhido e com cores (US65)

## O que esta PoC mostra

O aluno escolhe o personagem entre **44 personagens CC0 de 4 pacotes** e troca a cor da pele, da roupa de cima e da
roupa de baixo. Na praça, até **24 colegas** andam, correm e param, cada um com o personagem e as cores que escolheu. A
escolha viaja como um texto curto (`kenney:female-c|0|1|`), como o servidor guardaria no cadastro da pessoa e mandaria
na presença. A instituição pode liberar só parte dos pacotes; um personagem fora da lista vira o padrão com as mesmas
cores, e uma escolha quebrada também vira o padrão, sem erro.

| Na demo | O que acontece |
| :--- | :--- |
| **P** (ou o botão "Meu avatar") | abre a janela: ↑/↓ escolhem a linha, ←/→ trocam o personagem ou a cor, **Enter** salva, **Esc** cancela. A câmera dá a volta e mostra o avatar de frente, já com a escolha, e os colegas perto dele somem para não tapar a prévia |
| **WASD** ou as setas, **Shift** | o avatar anda e corre, com a animação de cada um |
| **N** | quantos colegas aparecem: 24, 8 ou 0 |
| **M** | o **mostruário**: os personagens liberados em fileiras, parados, para comparar |
| **J** | a lista liberada pela instituição: todos, só Kenney, Kenney e Gobkit (pessoas) ou KayKit e Vuena (fantasia) |
| **X** | simula uma escolha quebrada vinda do servidor (`pacote-x:nada|99||`): a cena desenha o padrão |
| **Q** | o modo celular: paletas de 256 px e a tela em 1× |
| **K** | mostra as partes que aceitam cor: pele, roupa de cima e roupa de baixo, cada uma de uma cor |

A escolha fica salva **neste aparelho** (como o visitante do produto). O painel mostra a escolha, a lista da
instituição, os draw calls de cada quadro, os quadros por segundo e o peso (os personagens baixados e as paletas na GPU).
No celular, os botões e o joystick fazem o mesmo, sem teclas na tela.

## Os pacotes

Todos **CC0 1.0** (domínio público: uso comercial liberado, sem crédito obrigatório), animados e em glTF. A licença de
cada um foi conferida no arquivo do próprio pacote; a fonte de cada arquivo está em
[`src/Content/avatars/LICENSES.md`](src/Content/avatars/LICENSES.md).

| Pacote | Personagens | Animações usadas | Observação |
| :--- | :--- | :--- | :--- |
| [Kenney Mini Characters 2.0](https://kenney.nl/assets/mini-characters) | 20: 13 pessoas modernas e 7 temas (operário, soldado, cavaleiro, saqueador, alien, robô, zumbi) | parado, andando, correndo e "sim" (saudação) | uma paleta de cor chapada para os 20 |
| [KayKit Adventurers 1.0 + Skeletons 1.0](https://github.com/KayKit-Game-Assets) | 9: 5 aventureiros e 4 esqueletos | Idle, Walking_A, Running_A e Cheer | um atlas em degradê por personagem; os esqueletos têm os olhos que brilham (2 draw calls) |
| [Vuena, 8 Free Blocky Characters](https://github.com/Vuena/free-low-poly-characters-cc0) | 8 (herói, cavaleiro, mago, pirata, astronauta, robô, zumbi, princesa) | idle, walk, run e wave | o CC0 vale só para a amostra grátis do repositório |
| [Gobkit Free Character Pack Vol.1](https://gobkit.itch.io/gobkit-free-character-pack-vol-1) | 7 pessoas comuns (fica fora o "Shoplifter") | Idle, Walk e Run (e Special como saudação, em 3 deles) | um atlas para os 7 |

**Ficaram de fora:**

- **Quaternius:** a página dos pacotes diz CC0, mas a licença nova do site (QAL v1.0, de 28/08/2026) proíbe redistribuir
  os arquivos, e este repositório é público. Os personagens base também vêm sem animação.
- **Mixamo:** proíbe redistribuir.
- **Polygonal Mind (100 Avatars):** CC0, mas sem animação.
- **As armas e os objetos na mão** de todos os pacotes (espadas, escudos, cajados, canecas): o script de preparo os tira.
  Os chapéus, os elmos e as capas ficam, presos ao osso da cabeça ou do tronco.

## Como funciona

```text
scripts/prepare-avatars.mjs              o preparo, feito uma vez (yarn avatars:prepare <pasta dos downloads>)
src/
├── Content/avatars.generated.json       o catálogo gerado: pacotes, personagens, clipes, partes e o brilho de cada parte
├── Content/avatarPalettes.json          o personagem padrão e as paletas fechadas (8 tons de pele e 12 cores de roupa)
├── Content/avatars/                     os 44 GLB, as 9 imagens de paleta e de brilho (512 e 256 px) e o manifesto de licenças
├── Domain/AvatarLook.ts                 TypeScript puro: a escolha, as regras, a lista da instituição e a animação
├── Domain/Crowd.ts                      os colegas simulados (determinísticos, para o e2e)
└── Presentation/
    ├── avatarCatalog.ts                 o catálogo e as URLs com hash, sem o three.js (a página inteira lê daqui)
    ├── HUD/AvatarPicker.tsx             a janela "Meu avatar"
    └── Engine3D/
        ├── avatarAssets.ts              a paleta de cada pacote (uma vez só) e o material que troca a cor no shader
        ├── AvatarModel.tsx              o GLB clonado, o mixer de animação e a transição suave
        └── Crowd3D.tsx                  os colegas e o mostruário
```

### O preparo dos arquivos

Os pacotes chegam em formatos diferentes: GLB com a textura do lado de fora, várias malhas por personagem, armas na mão,
dezenas de animações. O script `scripts/prepare-avatars.mjs` (com o [glTF Transform](https://gltf-transform.dev/))
deixa todos iguais:

| Passo | Por quê |
| :--- | :--- |
| **Só 4 clipes**, renomeados para `idle`, `walk`, `run` e `greet` | o código pede a animação pelo nome, igual em todos os pacotes; as outras dezenas de clipes eram a maior parte do peso |
| **Sem as armas e os objetos na mão** | sala de aula não tem espada; e cada objeto era uma malha (um draw call) a mais |
| **Os acessórios rígidos viram parte do esqueleto** | o chapéu, o elmo e a capa, que eram presos a um osso, passam a ser pele com peso 1 nesse osso: se juntam ao corpo |
| **Uma malha por material** | o personagem inteiro vira **1 draw call** (2 nos esqueletos da KayKit, por causa do brilho dos olhos) |
| **A marca das partes** (`_PART` em cada vértice: 0 fica, 1 pele, 2 roupa de cima, 3 roupa de baixo) | os ossos da perna marcam a roupa de baixo; a cor mais comum na frente da cabeça, que também aparece nas mãos, marca a pele; o resto do tronco, a roupa de cima. Uma parte só conta se cobrir pelo menos 3% do personagem. No robô da Kenney a pele está desligada à mão |
| **A paleta fora do GLB**, uma por pacote, em PNG de 512 e de 256 px | os 20 personagens da Kenney dividem a mesma imagem: baixada e enviada à GPU uma vez só |
| **Meshopt**, com a posição, a normal e os pesos quantizados | o menor arquivo e a descompressão mais rápida (ver abaixo) |

### Meshopt ou Draco

Medido pelo script em todos os 44 personagens (sem as texturas, que ficam fora do GLB):

| Pacote | Original | Preparado, sem compressão | **Meshopt** | Draco |
| :--- | ---: | ---: | ---: | ---: |
| Kenney (20) | 4,9 MB | 3,3 MB | **0,7 MB** | 1,5 MB |
| KayKit (9) | 35,6 MB | 24,0 MB | **1,9 MB** | 21,8 MB |
| Vuena (8) | 3,0 MB | 2,8 MB | **0,8 MB** | 1,2 MB |
| Gobkit (7) | 3,1 MB | 2,8 MB | 0,7 MB | **0,5 MB** |
| **Total** | **46,6 MB** | **32,9 MB** | **4,0 MB** | **25,0 MB** |

**Meshopt.** O Draco comprime só a malha; as animações ficam como estavam, e são elas o grosso do peso (na KayKit, 22 MB
de 24). O Meshopt comprime a malha e as animações, e o decodificador é pequeno e já vem com o three.js (o do Draco é um
WASM à parte). O maior GLB tem 247 KB; uma praça com 24 colegas diferentes baixa cerca de 2,2 MB.

### A cor no shader, não uma cópia da paleta

Cada avatar ganha um material próprio, mas todos **dividem a mesma paleta** do pacote. A troca de cor acontece no shader
(`onBeforeCompile`): o vértice traz a parte (`_PART`), e o fragmento troca a cor da textura pela escolhida, mantendo o
sombreado (a cor nova é multiplicada pelo brilho do texel dividido pelo brilho médio daquela parte). Todos os avatares
usam **o mesmo programa** na GPU (`customProgramCacheKey`).

| | Cópia da paleta repintada por avatar | **Cor no shader** (esta PoC) |
| :--- | :--- | :--- |
| Memória na GPU com 25 avatares diferentes, em 512 px | cerca de 35 MB (1,4 MB por combinação, calculado) | **7,7 MB** medidos (as 9 paletas, uma vez) |
| No celular, em 256 px | cerca de 9 MB | **2,4 MB** medidos |
| Trocar a cor na janela | repintar e reenviar uma imagem | mudar 3 números (instantâneo) |
| A cor fora das partes (olhos, cabelo, detalhes) | igual | igual |

### O orçamento (Chrome headless, WebGL por software)

| Cena | Draw calls | Orçamento do celular |
| :--- | ---: | ---: |
| 25 avatares andando, no computador (com as sombras) | **48** | 100 |
| 25 avatares no celular (256 px) | **42** | 100 |
| O mostruário com os 44 personagens + o avatar | 100 | (só para comparar; não é uma cena do produto) |

A página inicial pesa 277 KB de JavaScript (87 KB com gzip): o three.js e os modelos ficam no pedaço da cena, carregado
sob demanda. Só se baixam os personagens que aparecem; enquanto um GLB chega, aparece uma cápsula no lugar.

### As regras da escolha (o que o servidor vai repetir)

| Caso | Ao salvar | Ao desenhar (nunca falha) |
| :--- | :--- | :--- |
| Personagem que não existe | `MODEL_UNKNOWN` | o padrão, com as mesmas cores |
| Personagem fora da lista da instituição | `MODEL_NOT_ENABLED` | o padrão, com as mesmas cores |
| Cor fora da paleta | `COLOR_OUT_OF_PALETTE` | a cor original do personagem |
| Cor numa parte que o personagem não tem (a pele do robô) | `PART_NOT_COLORABLE` (a janela já tira antes de salvar) | ignorada |
| Texto quebrado ou maior que 60 caracteres | recusado | o padrão |

A lista da instituição aceita pacotes inteiros (`kenney`) ou personagens (`kaykit:mage`), e o personagem padrão fica
sempre liberado, para ninguém ficar sem avatar: é o gancho da US91 (avatares por instituição).

### Testes

**No Node** (`yarn test`, 52 testes):

- **a escolha** (`AvatarLook.spec.ts`): o catálogo conferido ao abrir, a lista da instituição, o texto de ida e volta,
  as regras ao salvar, os cenários do Gherkin ("escolha fora do catálogo volta ao padrão"), a janela e a animação pela
  velocidade;
- **o catálogo gerado e as licenças** (`AvatarCatalog.spec.ts`): os 44 personagens dos 4 pacotes, cada GLB com as
  paletas e os clipes, abaixo de 1 MB, e o Gherkin "asset sem licença barra o CI": todo arquivo de `src/Content/avatars`
  está no manifesto, com licença CC0, e um modelo novo fora dele é apontado;
- **os colegas** (`Crowd.spec.ts`): determinísticos, dentro da praça, parando, andando e correndo;
- **a tela** (`App.spec.tsx`): a janela pelo teclado, salvar e recarregar, o personagem sem pele, a lista da
  instituição, a escolha quebrada, as teclas nos botões e o inglês;
- **a escala, o joystick e a câmera**, herdados das PoCs anteriores.

**No Chrome headless** (`yarn e2e`, o build de verdade, com WebGL por software), lendo do grafo do three.js:

1. o padrão e os 24 colegas, cada um com o personagem e as cores que chegaram para ele (o Gherkin "colega vê o meu
   personagem com as minhas cores"), parando, andando e correndo, dentro do orçamento;
2. o avatar anda e corre com a animação certa;
3. a janela pelo teclado: a prévia mostra a escolha sem colega na frente, ela fica salva e volta ao recarregar;
4. a lista da instituição tira o pacote e o avatar vira o padrão com as mesmas cores; a escolha quebrada vira o padrão;
5. o mostruário: os 44 personagens carregam e animam;
6. no celular emulado: paletas de 256 px, joystick, sem teclas na tela e nada passando da largura;
7. todo GLB e toda paleta com hash no nome, nenhum erro na página e nenhuma requisição a outra origem.

## Como rodar

```bash
yarn install --frozen-lockfile
yarn verify   # lint + tsc + testes + e2e no Chrome headless
yarn dev      # demo em http://localhost:5173
```

Para preparar os arquivos de novo, baixe os 4 pacotes (os links estão acima) e rode
`yarn avatars:prepare <pasta>`; o caminho de cada pacote dentro da pasta está no começo do script. A comparação com o
Draco é gravada em `.avatars-bench/` (fora do git) e resumida em `src/Content/avatars-bench.json`.

## O que vai para o produto (US65, Etapa 2)

- o catálogo, as paletas e o manifesto de licenças em `src/Content/Platform/`, lidos pelo TypeScript e pelo PHP;
- a escolha no cadastro da pessoa, no banco da instituição (`people.avatar VARCHAR(60)`, migration da instituição), com
  `POST /api/avatar.php`, a escolha no `me` e o campo `a` na presença; o visitante guarda no aparelho;
- a janela "Meu avatar" pela tecla **P** (na lista única de teclas, no Help e na janela de boas-vindas);
- o avatar e os colegas com o personagem, as cores e a animação, dentro do orçamento da US56;
- a trava de licenças no CI e a página de créditos na documentação pública;
- a vitrine com todos os personagens.

**Depois** (já registradas): a US91 (a instituição escolhe os avatares liberados), a US92 (acessórios: chapéu, boné,
colar e pulseira, presos a um osso) e a US93 (o inventário do aluno).

# PoC: decoração das salas (móveis no chão e quadros na parede)

## O que esta PoC mostra

As salas dos prédios do PMLife eram caixas com as estações das missões, os quadros e os totens. Aqui elas ganham
**móveis e quadros 3D CC0**: sofá, poltrona, mesa de centro, tapetes, armários, luminária, cactos, quadros e prateleiras
com livros. Tudo é desenhado **com instância** (uma malha por modelo) e dentro do orçamento de 100 draw calls.

Três decisões guiam a PoC:
- **Toda sala que já existe ganha a decoração automática**, calculada pelo tamanho dela e pelo que ela já tem, sem
  migration e sem tocar nas versões publicadas. É o mesmo caminho da decoração da cidade (US68).
- **O autor pode trocar** pela decoração feita à mão (o campo `props`) ou por nenhuma (`decor: "none"`).
- **A decoração nunca atrapalha a aula:** as mesmas regras valem para a automática e para a feita à mão, e a recusada
  aponta o código e o campo.

| Na demo | O que acontece |
| :--- | :--- |
| **1 a 3** (ou os botões) | trocam a sala: a do Git (18 m), a do Docker (14 m, com elevador, totens no chão e pé-direito de 4 m) e a de Produto (12 m, com seis estações) |
| **F** | troca a decoração: automática, feita à mão (que começa como cópia da automática) ou nenhuma |
| **O** | escolhe o móvel que o **T** põe |
| **T** | põe o móvel 1,6 m à frente do avatar, virado para ele (em cima da estação, por exemplo, é **recusado**: `PROP_ON_STATION em /props/17/at`) |
| **R** | gira 90° o móvel mais perto |
| **X** | tira o objeto mais perto (móvel ou quadro) |
| **B** | escolhe o quadro ou a prateleira que o **P** pendura |
| **P** | pendura na parede mais perto, no ponto do avatar |
| **I** | liga e desliga a instância: sem ela, uma malha por cópia, só para comparar |
| **Q** | troca o atlas do interior: 1024 px (computador) ou 512 px (celular) |
| andar com **WASD** ou as setas | o avatar anda pela sala e esbarra nos móveis, nas estações e nos objetos de aula |

No toque, o joystick anda e os botões fazem o resto. As teclas **A** e **W** ficam com o avatar (WASD). Por isso o modo
da decoração ficou na **F** e o quadro na **P**. O painel mostra a decoração em uso, o modo de desenho, os triângulos por
quadro, o peso baixado, os draw calls e os **quadros por segundo medidos no aparelho**. As salas são inventadas.

## O pacote

[KayKit Furniture Bits 1.0](https://github.com/KayKit-Game-Assets/KayKit-Furniture-Bits-1.0), de Kay Lousberg,
**CC0 1.0**: domínio público, uso comercial liberado e crédito opcional. O `LICENSE.txt` do repositório foi conferido.
O pacote está no GitHub, então o preparo o baixa sozinho, fixado num commit; não precisa do download manual que os
pacotes da Kenney pediram na US68.

`yarn furniture:prepare` (`scripts/prepare-furniture.mjs`) clona o repositório nesse commit, confere a licença e prepara
25 modelos:
- **uma malha por modelo**, na escala da sala (fator 0,8: a mesa fica com 0,8 m, a luminária com 2 m);
- **a origem onde o objeto se apoia:** o móvel no centro do chão, e o quadro no meio das costas;
- **a compressão Meshopt**, a mesma do produto (o Draco é medido só para comparar);
- **um atlas próprio do interior** em 1024 e 512 px. É a textura do próprio pacote, separada do atlas da cidade, então
  nada do que já está em produção precisa ser refeito.

| Medida | Valor |
| :--- | :--- |
| Os 25 modelos originais (glTF + bin) | 416 KB |
| Com Meshopt (o formato da PoC) | 155 KB |
| Com Draco (só comparação) | 83 KB |
| O atlas do interior | 13 KB (1024 px) e 7 KB (512 px) |
| Baixado numa sala (12 a 13 modelos) | cerca de 80 KB de móveis + 13 KB do atlas |

O `src/tests/FurnitureCatalog.spec.ts` é a trava de licenças: falha se um arquivo de `src/Content/furniture/` estiver
fora do `LICENSES.md` ou com licença diferente de `CC0-1.0`. Também confere o orçamento de peso e a escala.

## O formato da sala

O documento da sala é o do PMLife, com dois campos opcionais novos:

```jsonc
{
  "id": "sala-git", "halfSize": 9, "doorX": 0, "stations": [...], "wallItems": [...], "floorItems": [...],
  // opcional: a decoração feita à mão; sem o campo, vale o `decor`
  "props": [
    { "model": "kaykit-furniture:sofa", "at": [4.5, -8.21] },                        // no chão: centro [x, z]
    { "model": "kaykit-furniture:cacto", "at": [8.4, 8.4], "rotation": 90, "scale": 1.2 },
    { "model": "kaykit-furniture:quadro", "wall": "west", "offset": -4, "height": 1.8 } // na parede
  ],
  // opcional: sem `props`, "auto" (o padrão) ou "none"
  "decor": "auto"
}
```

- `rotation` vai de 0 a 359 graus. Em 0, a frente do móvel olha para o sul (a porta); encostado na parede norte, 0; na
  sul, 180; na leste, 270; na oeste, 90.
- `scale` vai de 0,5 a 1,5.
- O quadro usa `wall` e `offset` como os objetos de aula, e `height` é a altura do centro (o padrão é 1,7 m).

## As regras

Ficam no domínio, em TypeScript puro (`src/Domain/RoomDecor.ts`), e cada problema sai com o código e o caminho do campo
(JSON Pointer), nos moldes do `cityModelProblems` da US68:

| Código | Quando |
| :--- | :--- |
| `MODEL_UNKNOWN` / `MODEL_WRONG_KIND` | o modelo não está no catálogo, ou é de outro tipo (o sofá na parede, o quadro no chão) |
| `PROPS_TOO_MANY` | mais de 60 objetos na sala |
| `PROP_SCALE_RANGE` / `PROP_ROTATION_RANGE` | a escala ou o giro fora da faixa |
| `PROP_OUT_OF_ROOM` | o móvel passa da parede (vale também para o tapete) |
| `PROP_ON_STATION` / `PROP_ON_FLOOR_ITEM` | o móvel em cima de uma estação ou de um objeto de aula no chão |
| `PROP_OVERLAPS` | o móvel em cima de outro |
| `PROP_COVERS_WALL_ITEM` | o móvel encostado na frente de um quadro de aula, da porta, do elevador ou de um quadro já pendurado |
| `PROP_BLOCKS_DOOR` / `PROP_BLOCKS_ELEVATOR` | o móvel no corredor da porta (3 m para dentro) ou na frente do elevador |
| `PROP_BLOCKS_ACCESS` | o móvel fecha o caminho até uma estação, um objeto de aula ou o elevador |
| `WALL_DECOR_RANGE` | o quadro passa da ponta da parede, ou fica baixo ou alto demais |
| `WALL_DECOR_OVERLAPS` | o quadro em cima de um quadro de aula, da porta, do elevador, de outro quadro ou atrás de um armário alto |

- **O tapete e os quadros não são obstáculo:** o tapete passa por baixo das mesas, e o avatar anda por cima dele.
- **O caminho livre** é uma busca em largura numa grade de 0,25 m, com a caixa do avatar (0,5 m de meia largura), que
  parte da entrada. Um alvo conta como alcançado quando o avatar chega ao alcance da tecla E (1,4 m da estação, 1,6 m do
  objeto de aula). Os objetos são conferidos em ordem, e o erro vai para o primeiro que fecha a passagem. Só se cobra o
  que já era alcançável sem a decoração: o erro do autor da sala não é da decoração.
- **Um objeto recusado não conta para os seguintes**, então o problema aponta só o primeiro de dois móveis no mesmo lugar.

## A decoração automática

`autoRoomProps` é determinística: a mesma sala dá sempre a mesma decoração, e a ordem das paredes vem de um hash do id e
do tamanho. Ela monta, nesta ordem:
1. um **canto de leitura**: o sofá encostado numa parede livre, a mesa de centro e o tapete à frente, a luminária e a
   poltrona ao lado;
2. até três **armários** encostados nas paredes;
3. os **cactos nos quatro cantos**;
4. o **tapete no meio**, se o canto de leitura não coube;
5. até dois **quadros ou prateleiras por parede**, nos trechos livres. A parede da porta fica sem eles: a câmera atrás do
   avatar olha através dela quase o tempo todo, e o quadro ficaria solto no ar.

Cada objeto passa pela mesma conferência da feita à mão antes de entrar (a classe `DecorChecker`), e o que não cabe fica
de fora. As três salas de exemplo ganham entre 14 e 17 objetos.

## Resultados

| Sala | Objetos | Modelos | Draw calls | Triângulos por quadro |
| :--- | ---: | ---: | ---: | ---: |
| Git (18 m, 3 estações) | 17 | 12 | 43 | 14.894 |
| Docker (14 m, elevador e totens) | 17 | 13 | 47 | 16.142 |
| Produto (12 m, 6 estações) | 14 | 10 | 45 | 15.546 |
| Git sem decoração | 0 | 0 | 17 | — |

Medidas do e2e no Chrome headless (WebGL por software), com as sombras. No celular emulado, a sala do Git fica em 39
draw calls. Os FPS de verdade se leem no painel, nos aparelhos de referência da US56.

- **A instância:** cada modelo é uma malha só (`InstancedMesh`), e todos dividem um material (o atlas do interior). Os 4
  cactos da sala são 1 malha. Sem a instância, a sala do Git sobe de 12 para 17 malhas. Os draw calls quase não mudam
  nessa pose, porque a cópia separada fora da câmera não é desenhada; a diferença cresce com a sala cheia.
- **Os testes de unidade** (49) cobrem cada código com o caminho, o caminho livre com o móvel que fecha a passagem, a
  decoração automática em **300 salas aleatórias** (sempre sem problema, e tudo o que se alcançava antes continua
  alcançável), o determinismo, a resolução sem migration, as edições, o movimento com colisão e o desenho no grafo do
  three.js.
- **O e2e** (`scripts/e2e.mjs`, puppeteer) roda o build de verdade e confere:
  - as três salas com a automática, uma malha instanciada por modelo, dentro do orçamento;
  - a estação continua sendo obstáculo, e o T em cima dela é recusado com o código e o caminho;
  - o móvel posto tem colisão, e a edição vira a decoração feita à mão;
  - a decoração "nenhuma";
  - o atlas de 512 px e o celular;
  - o hash no nome de todo GLB e do atlas, nenhum erro e nenhuma requisição externa.

## Achados para a Etapa 2

1. **O espelho das regras no PHP**, com os casos compartilhados (`contract-cases`), como na cidade: o servidor recusa a
   versão com a decoração fora das regras. A busca do caminho livre é barata (uma grade de até 77×77 células), e o PHP
   faz o mesmo cálculo.
2. **A decoração automática roda no front**, na abertura da sala, como a da cidade. Nada é gravado, e a versão publicada
   não muda; o campo `props` só existe quando o autor decora à mão.
3. **O editor do mundo para as salas:** escolher o móvel numa lista com miniatura, pôr e girar no chão, pendurar na
   parede, a opção "Automática / Feita à mão / Nenhuma" e os erros com o campo, como na cidade. O modo Avatar fica 100%
   teclado (F, O, T, R, X, B e P aqui; no produto, as teclas entram no `shortcuts.json`).
4. **A vitrine** com salas decoradas à mão, salas na automática e uma sala com `decor: "none"`, e o
   `ShowcaseCoverage.spec.ts` cobrando as variações (chão, parede, giro, escala e as três opções).
5. **As capturas do site de arquitetura** refeitas com as salas mobiliadas.
6. **O atlas do interior** entra no orçamento da US56 ao lado do atlas da cidade: no celular, os 512 px pesam 7 KB.
7. **A câmera:** as paredes são planos de uma face só, voltados para dentro, então a câmera atrás do avatar vê a sala
   como numa casa de bonecas. É o mesmo comportamento do produto.

## Estrutura

```
scripts/prepare-furniture.mjs   o preparo do pacote (clona, confere a licença, gera GLB, atlas e catálogo)
scripts/e2e.mjs                 o e2e no Chrome headless
src/Domain/                     Room, Furniture, RoomDecor (regras e automática), Editing, Movement, FollowCamera, TouchJoystick
src/Content/                    rooms.json, furniture.generated.json, furniture-bench.json, furniture/ (GLB, atlas, LICENSES.md), Locales/
src/Presentation/               App, Engine3D (RoomCanvas, Furniture3D, furnitureAssets), HUD, hooks, i18n
src/tests/                      domínio, catálogo e licenças, edições e movimento, cena e página
```

## Como rodar

```bash
yarn install --frozen-lockfile
yarn verify   # lint + tsc + testes + e2e no Chrome headless (teclado, toque, celular)
yarn dev      # demo em http://localhost:5173
yarn furniture:prepare   # refaz os GLB, o atlas e o catálogo a partir do pacote (opcional)
```

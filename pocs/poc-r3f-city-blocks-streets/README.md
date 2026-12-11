# PoC: cidade em quadras (o avatar menor, ruas em grade e traçado radial)

## O que esta PoC mostra

Um mapa fictício de **30 × 30 m** em quatro traçados, com o avatar em duas escalas:

| Traçado | Ruas | Quadras | Prédios |
| :--- | :--- | :--- | :--- |
| **sem ruas** (a cidade de antes, sem o campo `streets`) | 0 | — | 5 |
| **grade 3×3** (ruas de 3 m) | 6 | 16 | 8 |
| **grade 5×5** (ruas de 2 m, o máximo) | 10 | 36 | 10, o dobro da cidade sem ruas |
| **radial** (um prédio central e uma rua até cada prédio ao redor) | 6 | — | 7 |

| Na demo | O que acontece |
| :--- | :--- |
| **1 a 4** (ou os botões) | trocam o traçado; o mapa continua com 30 m |
| **K** | troca a escala do avatar: a nova (0,6) ou a de antes (1) |
| **P** | tenta publicar a cidade com um prédio sobre a rua: **recusada**, apontando o prédio (`BUILDING_ON_STREET em /buildings/1`), e a cena não muda |
| andar com **WASD** ou as setas | o avatar anda pela rua e pelas quadras, e o aviso mostra o prédio no alcance |

O painel abaixo da cena mostra os draw calls de cada quadro, lidos do renderizador. A cidade e os nomes dos prédios são inventados.

## Como funciona

```text
src/
├── Content/cities/                    as 4 cidades de exemplo (none, grid3, grid5, radial), no formato das cidades do produto
├── Domain/Campus.ts                   o mapa, com o campo opcional streets (grade ou radial), e a leitura do JSON
├── Domain/Streets.ts                  TypeScript puro: os trechos de rua, a distância ao prédio, as regras, as quadras e a malha
├── Domain/Scale.ts                    a escala do avatar: o movimento (colisão e velocidade) e a câmera
├── Domain/Editing.ts                  o editor mínimo: publicar só sem problemas, e o prédio levado para cima da rua
└── Presentation/
    ├── Engine3D/Streets3D.tsx         as ruas numa malha só e as calçadas em outra
    ├── Engine3D/AvatarController.tsx  o corpo na escala, a colisão e a velocidade da mesma escala
    ├── Engine3D/ThirdPersonCamera.tsx a câmera da escala
    └── Engine3D/CampusCanvas.tsx      a cidade (React.lazy) e a medida dos draw calls
```

| Técnica | Por quê |
| :--- | :--- |
| **Um campo opcional** | `streets: { layout: "grid", width, x: [...], z: [...] }` ou `{ layout: "radial", width, center }`. Sem ele, a cidade é a de antes: nenhum documento publicado muda, não há migration e ninguém tem o progresso zerado. |
| **As ruas são área livre** | Nenhum prédio pode ficar sobre uma rua (`BUILDING_ON_STREET`, apontando o prédio). A conta é a distância exata entre o eixo da rua e o retângulo do prédio (0 se o eixo o cruza; senão, a menor entre as pontas do eixo e o retângulo e entre os cantos e o eixo), comparada com a meia largura. Encostar na calçada não conta, como entre dois prédios. |
| **As ruas não prendem o avatar** | O avatar anda pela rua e pelas quadras, e a colisão continua sendo só com os prédios: as ruas orientam o aluno até cada prédio, sem criar paredes invisíveis. |
| **A grade** | Até 5 ruas por eixo (`STREETS_TOO_MANY`), de 2 a 6 m de largura (`STREET_WIDTH_RANGE`), dentro do mapa (`STREET_OUT_OF_MAP`) e sem duas paralelas sobrepostas (`STREETS_OVERLAP`). As quadras são os retângulos entre as ruas, e cada prédio da cidade válida fica inteiro dentro de uma. |
| **O radial** | Cada rua vai do centro do prédio central (`RADIAL_CENTER_UNKNOWN` se ele não existe) até o centro de um prédio ao redor; as pontas ficam escondidas dentro dos dois. Um terceiro prédio no caminho é recusado. Não há quadras. |
| **Uma malha só** | O domínio devolve os vértices de todos os trechos (2 triângulos cada), e o 3D monta uma `BufferGeometry` para as ruas e outra, 0,6 m mais larga de cada lado e 1 cm mais baixa, para as calçadas. Com 6 ou com 10 ruas, são **2 draw calls**. |
| **A escala do avatar** | Um número só (`AVATAR_SCALE = 0,6`). O corpo é desenhado na escala; a caixa de colisão acompanha (0,5 ➔ 0,3 m de cada lado); a velocidade cai com a raiz da escala, como o passo de quem é menor (6 ➔ 4,6 m/s: o avatar não parece correr, e a travessia demora só 29% a mais); a câmera também encolhe pela raiz (7 ➔ 5,4 m atrás, 4,5 ➔ 3,5 m de altura), para o avatar continuar grande na tela e a rua à frente aparecer. O raio de interação dos prédios continua 3 m, porque eles não mudam de tamanho. |

### Draw calls (Chrome headless, 1100 × 900)

| Traçado | Escala 0,6 | Escala 1 | Das ruas |
| :--- | :--- | :--- | :--- |
| sem ruas | 28 | 28 | 0 |
| grade 3×3 | 38 | 38 | 2 |
| grade 5×5 | 46 | 47 | 2 |
| radial | 37 | 37 | 2 |

O total muda com o que a câmera enxerga (o three.js não desenha o que está fora da tela), por isso a escala pode mudar 1 draw call. A coluna "das ruas" é medida escondendo o traçado na mesma pose da câmera. O que cresce de um traçado para outro são os prédios (o corpo, o rótulo e a sombra de cada um), e o pior caso fica em **47 de 100**.

### Testes

**No Node** (`yarn test`, 45 testes):

- **o domínio das ruas** (`Streets.spec.ts`): a geometria do eixo e do retângulo, os 4 cenários do Gherkin (a grade com quadras, o prédio sobre a rua recusado na grade e no radial, o campus radial e a cidade de antes), os limites do traçado e a malha;
- **a escala** (`Scale.spec.ts`): na escala de antes, tudo igual; na nova, a colisão, a velocidade e a câmera; o avatar menor encosta 0,3 m antes da parede, e não 0,5;
- **a tela** (`App.spec.tsx`): as teclas 1 a 4, K e P, o painel dos draw calls, nada disparando enquanto se digita, e o inglês;
- **o joystick e a câmera** (`TouchJoystick.spec.ts`, `FollowCamera.spec.ts`), herdados da US29 e da US20.

**No Chrome headless** (`yarn e2e`, o build de verdade, com WebGL por software):

1. os 4 traçados: as ruas desenhadas (lidas do grafo do three.js), o corpo na escala 0,6 e na 1, os draw calls dentro do orçamento e as ruas custando 2 draw calls com 6 ou com 10 trechos;
2. na grade 5×5, o avatar anda pela rua até o Observatório; no radial, até a Reitoria;
3. P: a publicação recusada, apontando o prédio, e a cena igual;
4. K: o corpo desenhado volta à escala 1;
5. no celular emulado: o joystick, o radial pelo toque, sem teclas na tela e nada passando da largura;
6. nenhum erro na página e nenhuma requisição a outra origem.

## Como rodar

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e no Chrome headless
yarn dev      # demo em http://localhost:5173
```

## O que vai para o produto (US79, Etapa 2)

- o campo `streets` no documento da cidade (ADR-012, schema 1, sem migration), com as regras nos validadores TypeScript e PHP e os casos de conformidade;
- a escala única do avatar, dos colegas e dos NPCs, com a colisão, a velocidade e a câmera, na cidade e nas salas;
- as ruas e as calçadas em uma malha cada, dentro do orçamento da US56;
- no editor do mundo, o traçado da cidade e as ruas na planta, com o aviso do prédio sobre a rua;
- o curso da vitrine com uma cidade em grade e uma fase em radial.

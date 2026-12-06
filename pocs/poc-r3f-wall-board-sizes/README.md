# PoC: tamanho dos quadros na parede, placas de imagem e altura das paredes

## O que esta PoC mostra

Uma sala de um curso fictício, com **paredes de 18 m** e a porta perto do canto. Cada quadro da parede (o totem de vídeo e o quadro de texto; no produto, também a placa de imagem e as ferramentas de ensino) tem um **tamanho**:

| Tamanho | Partes da parede | Largura na parede de 18 m | Altura | Cabem numa parede |
| :--- | :--- | :--- | :--- | :--- |
| **pequeno** (o de antes) | 3 de 15 | 2,4 m | a de antes (quadro 1,2 m; totem 1,5 m) | 5 |
| **médio** | 5 de 15 | 4,8 m | 16:9 da largura (2,7 m) | 3 |
| **grande** | 15 de 15 | 16,8 m (a parede inteira) | 16:9 da largura (9,45 m) | 1 |

A sala de exemplo mostra as combinações:
- **a norte:** um totem de vídeo grande, a parede inteira;
- **a leste:** 3 quadros médios;
- **a oeste:** 1 médio, 2 quadros pequenos e a placa de imagem em pé (14 partes);
- **a sul, a da porta:** um totem sem o campo `size` (um documento de antes), um quadro pequeno e a placa de imagem deitada.

| No editor | O que acontece |
| :--- | :--- |
| trocar o **tamanho** de um quadro | a largura passa a ser a do tamanho, e o quadro vai para o primeiro lugar livre da parede |
| acrescentar um quadro numa **parede cheia** | recusado, dizendo as partes livres ("a parede leste só tem 0 de 15 partes livres") |
| o **grande na parede da porta** | recusado: cobre o vão |
| trocar o totem grande para **pequeno** | as paredes descem de 10,5 m para 3,7 m (a altura do médio mais alto) |
| **Começar uma sala nova** | 18 m e paredes de 3 m; a parede da porta continua recebendo 5 pequenos (a garantia da US75) |

### Complemento (2026-12-06): a placa de imagem, a altura das paredes e a câmera

Na validação da placa de imagem (US81), o Pablo pediu três coisas:

1. a imagem da placa nunca deforma, seja qual for a proporção do arquivo;
2. a altura da placa e a das paredes da sala são escolhidas pelo autor, para caber imagens de proporções diferentes;
3. a câmera do avatar se adapta à altura da parede, para mostrar a parede inteira.

| No editor | O que acontece |
| :--- | :--- |
| a **placa de imagem** (a oeste, com o pôster em pé de 600 × 900, e a sul, com a faixa deitada de 1024 × 256) | a imagem cabe no retângulo da placa com a proporção do arquivo (sobram faixas da moldura dos lados ou em cima e embaixo); sem altura escolhida, a moldura abraça a imagem |
| **Altura da placa** (de 0,3 a 11 m; vazio = a da imagem) | a placa fica com a altura escolhida, a partir de 0,6 m do chão, e a parede sobe até caber, como no médio e no grande; fora da faixa, `SIGN_HEIGHT_INVALID` |
| **Altura das paredes** (de 3 a 12 m; vazio = 3 m) | as paredes ficam com a altura escolhida; um objeto mais alto ainda sobe a parede (nada fica cortado); fora da faixa, `WALL_HEIGHT_INVALID`, apontando a sala |
| **Acrescentar placa de imagem** | uma placa pequena na parede e no tamanho escolhidos |
| paredes acima de 3 m | a câmera se afasta e se inclina até caberem, nos 60° da tela, os pés do avatar e o topo da parede da frente; presa perto da parede de trás (na entrada), ela desce por cima do ombro, e a cabeça do avatar continua na tela |

O curso, as mesas, os textos e as imagens são inventados.

## Como funciona

```text
src/
├── Content/room.json                 a sala de exemplo (os 3 tamanhos, a mistura e as 2 placas de imagem)
├── Content/images/                   as 2 imagens de exemplo (em pé e deitada), importadas pelo código (com hash)
├── Domain/FollowCamera.ts            TypeScript puro: roomFollow, roomCameraHeight e roomLook (a parede inteira na tela)
├── Domain/Room.ts                    TypeScript puro: a conta das partes, a largura e a altura de cada tamanho, a parede
├── Presentation/
│   ├── Engine3D/RoomItems3D.tsx      o quadro e o totem na altura do tamanho; a placa de imagem sem deformar (SignFace)
│   ├── Engine3D/ThirdPersonCamera.tsx a câmera da sala, pela altura da parede (Domain/FollowCamera.ts)
│   ├── Engine3D/RoomCanvas.tsx       a sala (React.lazy): as paredes na altura do mais alto e a verga sobre a porta
│   └── HUD/RoomEditor.tsx            o editor: o tamanho de cada quadro, o do quadro novo, as partes e a altura
└── tests/fixtures/us75-room.json     a sala da US75, sem o tamanho: o documento de antes
```

| Técnica | Por quê |
| :--- | :--- |
| **Um campo opcional** | `size: "small" \| "medium" \| "large"` em todo objeto de parede. Sem ele, vale o pequeno: os documentos publicados não mudam, não há migration e ninguém tem o progresso zerado. |
| **15 partes por parede** | Cada tamanho ocupa 3, 5 ou 15 partes, e a soma por parede não passa de 15 (`WALL_PARTS_FULL`, com as partes que sobravam). A conta é inteira, igual em qualquer linguagem: o validador PHP do produto faz a mesma. O limite de antes (5 por parede) sai da mesma conta: sem tamanho, cada um ocupa 3. |
| **A largura** | O tamanho ocupa N partes e tem N − 1 de largura; a parte que sobra é a folga entre os vizinhos. Na parede de 18 m, o pequeno tem **2,4 m, a largura do quadro de antes**, e a parede da porta continua recebendo 5. Com o tamanho no documento, a largura não pode passar dele (`WIDTH_OVER_SIZE`); sem o tamanho, a largura de antes vale como era. |
| **A porta** | Continua conferida pela geometria (`WALL_ITEM_ON_DOOR`), como na US75: o grande cobre o vão e é recusado na parede sul. As partes não descontam a porta, para não recusar as salas de antes que têm 5 quadros na parede da porta. |
| **A altura** | O médio e o grande ficam em **16:9 da largura** (o vídeo inteiro, sem tarja nem corte). A parede da sala sobe até o topo do quadro mais alto, com 40 cm de folga, em décimos de metro; sem médio nem grande, continua com 3 m. Sobre a porta, uma verga fecha a parede alta, e o vão continua com a altura de sempre (decisão do Pablo, 2026-12-06: a parede cresce, em vez de o vídeo grande ficar pequeno no meio de um painel). |
| **A imagem sem deformar** | `signFit(largura, altura, proporção)` é o *contain*: a imagem fica com a maior medida que cabe no retângulo, com a proporção do arquivo (lida da textura carregada). |
| **A altura escolhida** | Dois campos opcionais: `height` na placa de parede e `wallHeight` na sala. Sem eles, tudo fica como antes. A parede é o maior entre a altura escolhida e a que os objetos pedem: um objeto nunca sai cortado. |
| **A câmera da sala** | Com a parede de 3 m, a câmera de sempre (7 m atrás, 4,5 m de altura). Mais alta: a menor distância em que os pés do avatar e o topo da parede da frente (com o avatar a 1,5 m dela) cabem nos 60° da tela, com 4° de folga, com a câmera até 60% da altura da parede. O ponto para onde ela olha é recalculado a cada quadro, pela distância de verdade depois de presa nas paredes. Presa perto da parede de trás, ela desce até a cabeça do avatar e o topo da parede caberem juntos. |
| **O chão não tem tamanho** | Levar um quadro para o chão tira o campo; um documento com o tamanho no chão é recusado (`SIZE_ON_FLOOR`). |

### Testes

**No Node** (`yarn test`, 65 testes):

- **o domínio da US82** (`Sizes.spec.ts`):
  - a conta das partes;
  - a largura de cada tamanho, em duas salas;
  - os 3 médios e o 4º recusado;
  - a mistura de 14 partes e o pequeno que passa de 15;
  - o grande sozinho na parede, e o grande na parede da porta;
  - os 5 pequenos na parede da porta;
  - a largura acima do tamanho;
  - o documento de antes;
  - a altura de cada tamanho e a parede que sobe e desce;
  - a troca de tamanho;
  - o chão sem tamanho.
- **o complemento** (`Heights.spec.ts`): o `signFit` com a imagem em pé e a deitada; a altura da placa e a das paredes, com a faixa e os erros; a câmera em 3,7, 6, 10,5 e 12 m (os pés e o topo cabem), presa perto da parede de trás (por cima do ombro) e com a parede de 3 m (a de sempre).
- **o domínio da US75** (`Room.spec.ts`): rodando sobre a sala de antes (o fixture, sem o tamanho), com a parede cheia agora contada em partes.
- **a tela** (`RoomApp.spec.tsx`):
  - a troca de tamanho;
  - a parede cheia e o grande na porta recusados sem gravar;
  - a altura das paredes no editor e no texto da cena;
  - o documento de antes;
  - a sala nova;
  - o totem no chão abrindo o vídeo pelo E;
  - o inglês;
  - a altura das paredes (12 publica; 2 é recusado apontando a sala), a altura e a imagem da placa, e "Acrescentar placa de imagem".

**No Chrome headless** (`yarn e2e`), com o build de verdade:

- o 3D **medido no grafo do three.js**, não lido do editor:
  - a altura da parede norte;
  - a largura, a base e o topo do painel de cada quadro;
  - o grande, com 16,8 × 9,45 m, de 0,6 a 10,05 m, numa parede de 10,5 m.
- o avatar andando até o totem grande pelo teclado, e o E abrindo o vídeo;
- o grande trocado para pequeno: o totem com 2,4 m e as paredes em 3,7 m;
- a parede cheia e o grande na porta recusados sem mudar a cena;
- os 5 pequenos na parede da porta da sala nova, com as paredes de 3 m;
- as placas desenhadas com a proporção do arquivo (1,5 e 0,25), medida no plano da imagem;
- a parede da frente inteira na tela (o topo e o pé medidos em coordenadas da tela), na entrada, perto da parede de 10,5 m, com 3,7 m, com 12 m escolhidos e na sala nova;
- as paredes de 2 m recusadas e as de 12 m com a placa de 4 m publicadas;
- o celular de 390 px;
- nenhum erro e nenhuma requisição a outra origem além do player.

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e
yarn dev      # demo em http://localhost:5173
```

## Limites

- **A base é a PoC da US75** (`pocs/poc-r3f-floor-or-wall-totems`): a sala, o avatar, o chão ou a parede e a passagem livre são os dela.
- **O editor da demo é uma lista de campos.** No produto, é a planta vista de cima do editor do mundo, com o tamanho no painel do objeto.
- **No produto:**
  - o campo entra no documento do curso (schema 1) e nos dois validadores (TypeScript e PHP), com os mesmos casos de conformidade;
  - o tamanho vale para todo objeto de parede: a placa de imagem (US81), o quadro, o totem e as ferramentas do registro;
  - a vitrine do curso da plataforma (US84) mostra os 3 tamanhos e a mistura;
  - a altura da placa e a das paredes entram no documento do curso e nos dois validadores, e a câmera da sala do produto (e a vista orbital) usa a mesma regra.
- **A câmera presa perto da parede de trás** mostra a parede inteira e o avatar da cabeça para cima; os pés só aparecem quando ele se afasta da parede.

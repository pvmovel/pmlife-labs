# PoC: catálogo de modelos 3D CC0 (prédios e decoração da cidade)

## O que esta PoC mostra

A cidade fictícia da [PoC das texturas](../poc-r3f-city-terrain-textures) ganha **modelos 3D de verdade** no lugar das
caixas: lojas, torres, casas e blocos para os prédios, e árvores, arbustos, flores, bancos, postes e hidrantes espalhados
pelas quadras e calçadas. São 33 modelos **CC0** de quatro pacotes, preparados num formato só, desenhados **com
instância** (cada modelo é uma malha só, não importa quantas cópias) e dentro do orçamento de 100 draw calls.

| Na demo | O que acontece |
| :--- | :--- |
| **1 a 4** (ou os botões) | trocam a cena: só caixas (a cidade de antes), com modelos, 50 árvores e a cidade cheia (grade 5×5, 310 objetos) |
| **M** | troca o modelo do prédio no alcance (com a caixa no fim da lista) |
| **R** | gira o modelo do prédio no alcance (0°, 90°, 180° e 270°) |
| **O** | escolhe o objeto da decoração que o **T** põe |
| **T** | põe o objeto escolhido 1,5 m à frente do avatar (o objeto na rua, dentro de um prédio ou na partida é recusado) |
| **X** | tira o objeto da decoração mais perto (até 3 m) |
| **I** | liga e desliga a instância: sem ela, uma malha por cópia, só para comparar os draw calls |
| **F** | troca o encaixe do modelo na caixa do prédio: esticar (o padrão) ou manter a proporção |
| **Q** | troca o atlas das cores: 1024 px (computador) ou 512 px (celular) |
| **P** | tenta publicar um modelo fora do catálogo: **recusado**, apontando o campo (`MODEL_UNKNOWN em /buildings/0/model`), e nada muda |
| **0** | tira os modelos e a decoração: a cidade volta às caixas, como era antes da US68 |
| andar com **WASD** ou as setas | o avatar anda pela cidade, esbarra nas árvores e nos postes, e o aviso mostra o prédio no alcance com o modelo dele |

O painel abaixo da cena mostra os modelos usados, o modo de desenho, os triângulos por quadro, o peso baixado, os draw
calls e os **quadros por segundo medidos no aparelho**. A cidade e os nomes dos prédios são inventados.

## Os pacotes

| Pacote | Autor | O que entrou |
| :--- | :--- | :--- |
| [City Kit (Commercial) 2.1](https://kenney.nl/assets/city-kit-commercial) | Kenney | 6 prédios: lojas, comerciais e torres |
| [City Kit (Suburban) 2.0](https://kenney.nl/assets/city-kit-suburban) | Kenney | 4 casas e a floreira |
| [City Builder Bits 1.0](https://github.com/KayKit-Game-Assets/KayKit-City-Builder-Bits-1.0) | Kay Lousberg (KayKit) | 4 blocos, o banco, o poste, o semáforo, o hidrante e a caçamba |
| [Nature Kit 2.1](https://kenney.nl/assets/nature-kit) | Kenney | 13 objetos: árvores, palmeira, pinheiro, arbustos, flores, grama alta, pedra, vaso e toco |

Todos são **CC0 1.0** (domínio público, uso comercial liberado, crédito opcional). A origem de cada arquivo está em
[`src/Content/models/LICENSES.md`](src/Content/models/LICENSES.md), e o teste `ModelCatalog.spec.ts` falha se um arquivo
estiver fora dessa tabela ou com outra licença. **Ficaram de fora** os modelos do Quaternius (a licença do site proíbe
redistribuir os arquivos, e este repositório é público) e as ruas prontas dos pacotes (as ruas vêm do traçado da US79).

## Decisões

| Decisão | Por quê |
| :--- | :--- |
| **O modelo é opcional no documento** | `model` e `modelRotation` em cada prédio, e `props` (a decoração) na cidade. Sem eles, a cidade fica **igual à de antes**, com as caixas: nada no banco muda, e nenhuma versão publicada precisa ser reescrita. |
| **O modelo cabe na caixa do prédio** | O tamanho do prédio continua sendo o do documento, porque a colisão, o alcance do E e o traçado das ruas dependem dele. O modelo é esticado para caber (ou, com F, mantém a proporção pelo menor lado). Girado em 90° ou 270°, a largura e a profundidade trocam. |
| **A cor do prédio continua valendo** | O modelo é tingido de leve (35%) pela cor do prédio: o Ginásio roxo continua roxo, sem perder as cores do modelo. |
| **A decoração em metros da cidade** | Cada objeto tem a altura real no catálogo (a árvore com 3 m, o poste com 2,6 m, o banco com 0,3 m), na escala do avatar (1,23 m), e a escala opcional vai de 0,5 a 2. A rotação vai de 0° a 359°. |
| **A decoração tem colisão** | Os objetos sólidos (árvores, postes, bancos, hidrantes, pedras) têm um raio no catálogo e viram obstáculos no mesmo `Movement.step` dos prédios. Os arbustos, as flores e a grama alta não têm raio: o avatar passa por eles. |
| **As regras** | Modelo fora do catálogo (`MODEL_UNKNOWN`), prédio usado como decoração ou o contrário (`MODEL_WRONG_KIND`), rotação fora de 0/90/180/270 (`MODEL_ROTATION_INVALID`), mais de 400 objetos (`PROPS_TOO_MANY`), objeto fora do mapa, dentro de um prédio, no meio da rua ou na partida do avatar (`PROP_OUT_OF_MAP`, `PROP_INSIDE_BUILDING`, `PROP_ON_STREET`, `PROP_BLOCKS_START`) e escala ou rotação fora da faixa, sempre apontando o campo. A calçada pode receber decoração; o asfalto, não. |
| **Uma malha por modelo** | Todas as cópias de um modelo viram uma `InstancedMesh`, com a posição, o giro, a escala e a cor de cada cópia. As 50 árvores custam **2 draw calls** (a malha e a sombra); sem a instância, 92 a mais. |
| **Um material para tudo** | Cada modelo tem uma malha só e as coordenadas de textura apontam para **um atlas único** com as cores dos quatro pacotes: todos os modelos dividem o mesmo material e a mesma textura na GPU. |
| **Meshopt, não Draco** | Ver a medida abaixo. O Draco comprime mais, mas o PMLife já carrega o decodificador Meshopt (dos avatares da US65), e o Draco somaria cerca de 100 KB de decodificador WASM. |
| **Hash e cache** | Os GLB e o atlas são importados pelo código (`import.meta.glob` com `?url`): o build dá um hash a cada um, e um modelo novo nunca fica preso no cache do navegador nem da CDN. |
| **Só o que a cidade usa** | Cada modelo é baixado uma vez, quando a cidade o usa. Enquanto o modelo chega, o prédio aparece como a caixa de antes. |

### A preparação (`yarn models:prepare`)

O `scripts/prepare-models.mjs` lê os pacotes baixados e grava o catálogo:

1. junta as partes de cada modelo numa malha só, com a origem no centro do chão;
2. leva as coordenadas de textura de cada pacote para um quadrante do atlas. O Nature Kit não tem textura, só cores lisas, que
   viram células de 32 px; algumas foram trocadas por cores mais naturais, porque o verde-azulado original destoava das
   outras;
3. comprime com Meshopt (com quantização) e grava `models.generated.json` com o tamanho, os triângulos, a altura e o raio
   de cada modelo, e `models-bench.json` com o peso de cada formato.

### O peso (33 modelos)

| Formato | Arquivos | Com gzip |
| :--- | :--- | :--- |
| Original (GLB dos pacotes) | 1,93 MB | — |
| **Meshopt (escolhido)** | 397 KB | 206 KB |
| Draco | 138 KB | 117 KB |

O atlas pesa 107 KB em 1024 px e 20 KB em 512 px (4 MB e 1 MB na GPU). Cada GLB tem menos de 100 KB, e o catálogo inteiro,
menos de 1 MB (o teste confere).

### Os draw calls e o peso (Chrome headless)

| Cena | Draw calls | Modelos | Caixas | Baixado |
| :--- | :--- | :--- | :--- | :--- |
| só caixas | 38 | 0 | 8 | — |
| 50 árvores | 40 | 1 | 8 | 1 GLB |
| com modelos (8 prédios e 40 objetos) | 54 | 16 | 0 | 16 GLB, 225 KB |
| cidade cheia (grade 5×5, 310 cópias) | 86 | 29 | 0 | 33 GLB, 366 KB |
| com modelos, no celular (512 px) | 46 | 16 | 0 | 16 GLB |

A cidade cheia desenha cerca de **56 mil triângulos** por quadro e fica em 86 de 100 draw calls. O FPS do Chrome headless
(WebGL por software) não vale como medida: o número de cada aparelho aparece no painel da demo.

### Testes

**No Node** (`yarn test`, 87 testes):

- **o domínio dos modelos** (`Models.spec.ts`): o catálogo, os cenários do Gherkin ("cidade antiga continua igual" e
  "modelo repetido em um draw call"), o encaixe na caixa, as regras, a colisão e as edições;
- **o catálogo nos arquivos** (`ModelCatalog.spec.ts`): a trava de licenças e os limites de peso;
- **o desenho** (`Models3D.spec.tsx`): as 50 árvores numa `InstancedMesh` com 50 cópias, a cor de cada uma, a comparação
  sem instância e a caixa enquanto o modelo carrega;
- **a tela** (`App.spec.tsx`): as teclas, o painel, nada disparando enquanto se digita, e o inglês;
- **as ruas, a escala, o joystick e a câmera**, herdados das PoCs anteriores.

**No Chrome headless** (`yarn e2e`, o build de verdade, com WebGL por software):

1. a cena só com caixas desenha as 8 caixas e nenhum modelo (lido do grafo do three.js);
2. 50 árvores são uma malha instanciada só, 2 draw calls a mais; sem a instância (I), uma malha por árvore;
3. os prédios com modelo: nenhuma caixa sobra, o aviso do E aparece com o nome do modelo, M troca o modelo e P é recusado
   sem mudar a cena;
4. T põe uma árvore na frente do avatar, e ele para no tronco;
5. a cidade cheia cabe no orçamento, o painel mede o FPS e Q troca o atlas para 512 px;
6. no celular emulado, o atlas já abre em 512 px, sem teclas na tela e nada passando da largura;
7. todo GLB e o atlas baixados têm hash no nome, nenhum erro na página e nenhuma requisição a outra origem.

## Como rodar

```bash
yarn install --frozen-lockfile
yarn verify   # lint + tsc + testes + e2e no Chrome headless
yarn dev      # demo em http://localhost:5173
```

Para preparar os modelos de novo, baixe os quatro pacotes (links acima), descompacte cada um numa pasta e rode
`yarn models:prepare <pasta com os pacotes>`.

## O que vai para o produto (US68, Etapa 2)

- o catálogo de modelos, lido pelo TypeScript e pelo PHP, com o manifesto de licenças e a página de créditos;
- os campos opcionais `model`, `modelRotation` e `props` no documento da cidade, com as regras nos validadores
  TypeScript e PHP e os casos de conformidade; a cidade sem eles fica igual;
- os prédios e a decoração desenhados com instância e o atlas único, dentro do orçamento da US56, em 512 px no celular;
- a colisão com a decoração;
- no editor do mundo, a escolha do modelo e do giro de cada prédio e a lista da decoração;
- o curso da vitrine com cada modelo em alguma cidade.

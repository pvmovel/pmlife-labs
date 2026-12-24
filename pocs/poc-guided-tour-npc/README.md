# PoC: o tour guiado da vitrine

## O que esta PoC mostra

O visitante que chega à vitrine sem conta, sem ninguém para apresentar, precisa entender em poucos minutos o que a plataforma faz. Aqui uma guia (Lia, um retrato desenhado em SVG) leva o visitante de parada em parada por um mundo fictício com duas cidades: a sede da plataforma e a 1ª fase de um curso de inglês.

| No mundo | O que acontece |
| :--- | :--- |
| ao abrir a página | a janela de boas-vindas oferece **Fazer o tour** (com o foco nele) ou **Explorar sozinho** |
| **R**, **Fazer o tour** ou o endereço com **`?tour=1`** | a tela escurece, e o visitante chega à 1ª parada; o painel da guia aparece no canto |
| **N** ou **Próxima** | a próxima parada: diante do prédio, dentro da sala ou no começo de outra cidade |
| **B** ou **Anterior** | a parada anterior |
| **R** ou **Sair** | fecha o tour; o **R** de novo reabre na parada em que o visitante estava, mesmo depois de recarregar a página |
| a parada de um prédio | o prédio ganha o marcador amarelo que gira em cima dele |
| a parada de uma sala | o visitante entra direto na sala, e o objeto do recurso (o quadro ou o totem) acende |
| **Esc** dentro da sala | sai da sala, e o tour continua na mesma parada |
| depois da última parada | o fim do tour, com **Recomeçar** e **Encerrar** (o **N**) |
| com o tour aberto | o visitante continua andando e olhando em volta: o painel não é modal |
| digitando no bloco de notas | **R**, **N**, **B** e **E** não fazem nada |

O painel mostra o nome e o retrato da guia, **"Parada 3 de 6"**, o título e o texto da parada e os botões Anterior (B), Próxima (N) e Sair (R). O texto fica numa região `aria-live`: o leitor de tela lê cada parada quando o visitante chega nela. Não há voz do navegador. No celular, o painel desce para baixo da cena, os botões têm 44 px de altura, e o joystick anda e gira.

O mundo, a escola e a guia são inventados.

## Como funciona

```text
src/
├── Content/
│   ├── world.json          as duas cidades, os prédios (com e sem sala) e os textos nos dois idiomas
│   └── tour.json           o roteiro: as paradas, a guia e os textos nos dois idiomas
├── Domain/                 TypeScript puro
│   ├── World.ts            o mundo, a chegada diante do prédio, entrar e sair da sala e o validador do mundo
│   └── Tour.ts             o validador do roteiro, a máquina do tour, a chegada em cada parada e o onde parou
└── Presentation/
    ├── App.tsx             as teclas, o teleporte (a tela escurece, o avatar vai, a tela clareia) e o localStorage
    ├── Engine3D/           a cidade ou a sala (o mesmo Canvas), o prédio com o marcador e o objeto de parede
    └── HUD/                o painel da guia, o retrato e a janela de boas-vindas
```

| Técnica | Por quê |
| :--- | :--- |
| **O roteiro é um dado** | Cada parada diz a cidade, o prédio opcional, a sala opcional, o recurso que mostra e as chaves do título e do texto. A instituição muda o tour sem mexer no código, e o mesmo motor serve para qualquer curso. |
| **O roteiro é conferido contra o mundo** | O validador usa o padrão dos validadores do produto: o código e o caminho do campo. O roteiro vazio dá `TOUR_EMPTY`; o 31º passo, `TOO_MANY`; o id repetido, `ID_DUPLICATE`; a cidade ou o prédio que não existem, `CITY_UNKNOWN` e `BUILDING_UNKNOWN`; a sala pedida num prédio sem sala, `ROOM_MISSING` em `/stops/2/room`; o texto que falta num idioma, `TEXT_KEY_MISSING`. A página não abre com um roteiro quebrado. |
| **Uma máquina de estados pura** | Os estados são **fechado**, **viajando** (a parada), **na parada** e **fim**. Durante a viagem, o **N** e o **B** não fazem nada: o visitante nunca pula uma parada sem ver o texto. Do fim, o **B** volta à última e o **N** encerra. |
| **A chegada é a mesma do Portal** | Diante do prédio, o avatar chega no meio da fachada da porta, olhando para ela, e o validador do mundo recusa a chegada que cai dentro de outro prédio (`ARRIVAL_BLOCKED`). Na sala, ele entra direto, como pelo **E**. |
| **O teleporte não recria a cena** | A cidade e a sala são o mesmo Canvas: o lugar muda, e o avatar e a câmera vão para o ponto de chegada antes do próximo quadro. O contexto WebGL continua o mesmo. |
| **Onde parou** | O `localStorage` guarda a parada em que o visitante está. No fim do tour, a parada guardada é apagada, e o próximo tour começa do início. A boas-vindas oferece **Continuar o tour (parada 3)**. |
| **As teclas são do mundo, não do tour** | O **Esc** continua sendo da sala, e não do tour. As teclas nunca disparam enquanto se digita, com Ctrl, Cmd ou Alt, ou com a tecla segurada. Com a boas-vindas aberta, nenhuma delas vale. |

### Testes

**No Node** (`yarn test`):

- **o domínio:**
  - o mundo e o roteiro de exemplo abrem sem problemas;
  - o mundo recusado: o avatar dentro de um prédio, a chegada bloqueada, o texto que falta e o id repetido;
  - cada problema do roteiro, com o caminho;
  - a máquina: começar, retomar (com o índice fora da faixa), ir e voltar, as pontas, o fim, sair e a viagem que não pula paradas;
  - o que fica guardado e como se retoma;
  - a chegada diante do prédio, no começo da cidade e dentro da sala, e entrar e sair da sala;
- **a tela:**
  - o R abre o painel, que não é modal e tem a região `aria-live`;
  - o N e o B, com o teleporte, até a outra cidade;
  - a parada da sala e o Esc que sai da sala, e não do tour;
  - o R fecha e reabre onde parou, e o Recomeçar;
  - o fim do tour;
  - a boas-vindas, o `?tour=1` e as teclas enquanto se digita;
  - o E e o clique no prédio com sala;
  - o toque e o inglês.

**No Chrome headless** (`yarn e2e`), com o build de verdade:

- o tour inteiro só pelo teclado, do Enter na boas-vindas ao fim, com o lugar e o texto da região `aria-live` em cada parada;
- o N repetido durante a viagem não pula a parada;
- o Esc na sala;
- o R que fecha, a página recarregada e o R que reabre na parada 3;
- as teclas enquanto se digita;
- o clique em Próxima e em Anterior;
- num celular de 390 px: o `?tour=1`, o toque em Próxima, os botões de 44 px e nada passando da largura;
- nenhum erro e nenhuma requisição a outra origem.

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e
yarn dev      # demo em http://localhost:5173 (e http://localhost:5173/?tour=1)
```

## Limites e o que muda no produto

- **O mundo é de caixas.** As cidades e as salas são as mais simples possíveis. No produto, o tour usa as cidades, as salas e os objetos de verdade do curso da vitrine.
- **No produto:**
  - a chegada do visitante numa cidade passa a aceitar um prédio qualquer, e não só o dos Portais;
  - a entrada direta na sala usa a mesma entrada do **E**;
  - o roteiro vira um conteúdo da plataforma, e um teste confere cada parada contra o curso da vitrine (a parada que aponta para um prédio apagado falha no CI);
  - **R**, **N** e **B** entram na lista única de teclas, com o Help, e o teste do modo Avatar 100% teclado passa a cobrir o painel;
  - a janela de boas-vindas ganha **Fazer o tour**, e a página do Portal (a entrada para instituições e investidores) ganha o link com `?tour=1`.

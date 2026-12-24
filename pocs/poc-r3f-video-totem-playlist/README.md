# PoC: totem com vários vídeos

## O que esta PoC mostra

Uma sala 3D de uma escola de inglês fictícia com dois totens de vídeo. O da parede do fundo reúne **três vídeos**; o da direita tem **um vídeo só**, como os totens de antes.

| Na sala | O que acontece |
| :--- | :--- |
| andar (WASD, setas ou joystick) até um totem | a moldura acende, e o aviso mostra o título e, no totem de vários vídeos, **"3 vídeos"** e o botão **Escolher o vídeo** |
| o painel 3D do totem de vários vídeos | diz quantos vídeos ele tem, embaixo do título |
| **E**, o botão ou clicar/tocar no totem de **um vídeo** | o player abre direto, em tela cheia, como antes |
| **E**, o botão ou clicar/tocar no totem de **vários vídeos** | abre o **menu**: cada linha tem o número, o título e o endereço (a plataforma e o link) |
| no menu: **1** a **9** e **0** (o 10º) | escolhem na hora |
| no menu: **↑/↓**, **Enter**, o clique ou o toque | também escolhem |
| no vídeo escolhido no menu: **Esc** ou **Voltar aos vídeos** | volta ao menu, com o foco no vídeo que acabou de tocar |
| no menu: **Esc** | volta à sala, com o avatar no mesmo lugar |
| com o menu ou o vídeo abertos | a cena 3D **para de desenhar** |
| vídeo removido, ou a rede bloqueia a plataforma | o aviso, com o link da página do vídeo quando a plataforma tem |

Embaixo da cena fica o que o **autor do curso** faz no editor do mundo:

- montar a lista do totem: acrescentar, subir, descer e tirar vídeos;
- cada vídeo tem o título em português e em inglês e o link;
- o campo do link diz a plataforma que reconheceu (YouTube, Vimeo, Panda Video ou Bunny Stream);
- o link de outra plataforma fica marcado, e a publicação recusa tudo, sem gravar nada, apontando o item;
- com um vídeo só, o totem volta a ser o de sempre (vale o título do totem).

O 3º vídeo do totem do fundo não existe, para mostrar o aviso. Os dados da escola são inventados.

## Como funciona

```text
src/
├── Content/room.json               a sala: os totens (um com a lista, outro com um vídeo) e os textos nos dois idiomas
├── Domain/                         TypeScript puro
│   ├── Playlist.ts                 o formato da lista, os problemas com o caminho do campo, a ordem do menu, a tecla de cada vídeo
│   ├── VideoSource.ts              as quatro plataformas (do spike de provedores de vídeo), com o link mostrado no menu
│   ├── Playback.ts                 carregando, pronto ou o aviso, sem saber de plataforma
│   ├── Player.ts                   a sala, o menu ou o player (que lembra se veio do menu)
│   └── Room.ts                     as regras da parede, os textos e publicar a lista do editor
└── Presentation/
    ├── Engine3D/Totem3D.tsx        a moldura, a tela, o título e a quantidade de vídeos
    ├── HUD/VideoMenu.tsx           o menu numerado
    ├── HUD/VideoOverlay.tsx        o player de qualquer plataforma
    └── HUD/PlaylistEditor.tsx      a lista no editor
```

| Técnica | Por quê |
| :--- | :--- |
| **Um campo novo, exclusivo** | O totem guarda `videoId` (o formato da US38), `video` (US46) ou `videos` (a lista), nunca dois. O totem de um vídeo dos cursos publicados não muda e não precisa ser convertido. |
| **A lista nunca tem 1 item** | Com um vídeo, o editor grava `video`, e a sala abre o player direto. Assim só existe um jeito de guardar o totem de um vídeo, e o menu só aparece quando há escolha. |
| **De 2 a 10 vídeos** | O menu escolhe pelos números de 1 a 9 e pelo 0, como as listas pelo teclado dos Portais e do elevador. O 11º vídeo é recusado com o caminho do campo. |
| **Os códigos dos validadores do documento** | A lista vazia ou com 1 item dá `VIDEOS_TOO_FEW`; o 11º, `TOO_MANY`; o título que falta num idioma, `TEXT_KEY_MISSING`; o vídeo inválido, `VIDEO_INVALID`; a plataforma desconhecida, `VIDEO_PROVIDER_UNKNOWN` em `.../video/provider`; a lista junto com o vídeo, `VIDEO_BOTH`. Sempre com o caminho (por exemplo `/totems/0/videos/1/titleKey`). |
| **O título de cada vídeo é um texto do documento** | O título fica nos textos, nos dois idiomas, como os outros textos do curso. Assim o menu muda de idioma com a página, e o título em branco num idioma é recusado. |
| **Só a plataforma e os IDs** | O link colado passa pela estratégia de cada plataforma, que tira só os IDs. O menu mostra um link montado a partir deles, e o teste prova que esse link volta aos mesmos IDs nas quatro plataformas. |
| **Uma máquina de estados pura** | A sala, o menu e o player são três estados. O player lembra se veio do menu: o Esc volta para ele, e não para a sala. Um aviso do player que chega depois de voltar ao menu não muda nada. |
| **O mesmo player para as quatro plataformas** | Cada plataforma diz o endereço do player, a origem das mensagens, o que repetir enquanto carrega e como ler o "pronto" e o erro. A página só aceita mensagens da origem do player e do próprio iframe. |
| **A descrição para o leitor de tela** | A cena (`role="img"`) descreve cada totem; o de vários vídeos diz quantos são e os títulos. |

### Testes

**No Node** (`yarn test`):

- **o domínio:**
  - a lista com 2 e com 10 vídeos, e as quatro plataformas;
  - o totem de um vídeo nos dois formatos de antes;
  - as recusas, com o caminho: 0, 1 e 11 vídeos, o título que falta num idioma, o vídeo inválido, a plataforma desconhecida, o campo a mais e a lista junto com o vídeo;
  - a ordem do menu, a tecla de cada vídeo (o 0 é o 10º) e o link que volta aos mesmos IDs;
  - publicar pelo editor: a lista, a volta ao `video` com um só, o link recusado sem gravar nada e o título em branco;
  - a máquina de estados do menu e do player;
- **a tela, com os cenários do Gherkin:**
  - um vídeo: o player direto;
  - três vídeos: o menu com os títulos e os endereços, de 1 a 3;
  - o 2 abre o segundo vídeo, e o Esc volta ao menu, com o foco nele;
  - as setas, o Enter e o clique;
  - o aviso e o prazo, com o nome da plataforma;
  - a descrição falada, o toque e o inglês;
  - o editor: a plataforma reconhecida, a recusa do link, acrescentar, descer e tirar, o título em branco e o limite de 10.

**No Chrome headless** (`yarn e2e`), com o build de verdade e players falsos do YouTube e do Vimeo na mesma origem de cada um, que falam o mesmo protocolo (o teste não depende da rede):

- o teclado até o totem, o aviso com "3 vídeos" e o E abrindo o menu;
- a cena parada com o menu aberto;
- o 2 abrindo o vídeo do Vimeo em tela cheia;
- o Esc voltando ao menu e à sala;
- as setas e o Enter até o vídeo removido, com o aviso;
- o clique no totem;
- o editor recusando o link de outra plataforma e, com um vídeo só, o E abrindo o player direto;
- a rede bloqueada;
- no celular de 390 px: o joystick, o menu e o vídeo pelo toque, sem nada passar da largura;
- nenhum erro e nenhuma requisição a outra origem além dos players.

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e
yarn dev      # demo em http://localhost:5173
```

## Limites e o que muda no produto

- **O protocolo dos players reais** vem do spike de provedores de vídeo, que o mediu no Chrome com cada plataforma. O e2e daqui usa players falsos.
- **Panda Video e Bunny Stream** entram nas regras e no editor; a demo toca só YouTube e Vimeo, porque não há um vídeo público de exemplo nas outras duas.
- **No produto:**
  - o campo entra no registro de tipos de ferramenta, e as mesmas regras vão para os dois validadores do documento (TypeScript e PHP), com os casos de conformidade compartilhados;
  - a cobertura da vitrine deriva as variações do registro, então o campo novo passa a ser cobrado sozinho, e o curso da vitrine ganha um totem com vários vídeos, de mais de uma plataforma;
  - o editor do mundo reaproveita o campo do link de vídeo que já existe, um por item;
  - a sala passa o E pelo menu quando o totem tem mais de um vídeo, e o painel 3D ganha a quantidade.

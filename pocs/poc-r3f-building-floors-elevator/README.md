# PoC: prédios com andares e o elevador

## O que esta PoC mostra

Um prédio de um curso fictício, o **Centro de Dados**, com o térreo e mais 2 andares. Cada andar é uma sala, com as mesmas regras das salas de hoje. O **elevador** fica numa parede de cada andar, sempre no mesmo lugar:

| O aluno faz | O que acontece |
| :--- | :--- |
| chega perto do elevador e aperta **E** (ou toca nele, ou clica) | abre o menu dos andares, com o número de cada um ao lado (a mesma lista pelo teclado da plataforma) e o andar atual destacado; a cena para |
| aperta o número de um andar aberto (ou clica, ou toca) | a tela escurece e clareia, como na entrada do prédio, e o aluno aparece no andar escolhido, na frente do elevador |
| escolhe o andar que exige a missão "Montar as consultas" | o andar aparece com o cadeado; o menu diz o motivo, também ao leitor de tela, e o aluno continua onde está |
| aperta **Esc** ou **V** | sai do prédio, de qualquer andar; a porta para a rua só existe no térreo |
| entra na **Biblioteca** | o prédio de antes: um andar só, a mesma sala de hoje, sem elevador |
| tenta publicar o prédio com **11 andares** | recusado, apontando o prédio |

O curso, os prédios e os textos são inventados.

## Decisões do Pablo

- **Até 10 andares** (o térreo e mais 9): cabem numa página da lista (teclas 1 a 9 e 0). Só o andar atual é desenhado.
- **O elevador fica numa parede** e ocupa 1 dos 5 lugares dela.
- **O andar bloqueado por missão** mostra o cadeado e o motivo. Ele é derivado do progresso, e nada é gravado em dobro. O aluno entra sempre pelo térreo, e o térreo nunca é bloqueado.
- **O Esc (ou o V) sai do prédio de qualquer andar**, como hoje.
- **A fachada não cresce com os andares.** Os modelos 3D dos prédios já parecem ter vários andares, e prédios mais altos esconderiam o nome de outros prédios na câmera do avatar. Mais salas por andar, ligadas por portas, ficam para uma demanda própria.

## Como funciona

```text
src/
├── Content/buildings.json          os prédios de exemplo (o de 3 andares e o de antes) e a missão
├── Domain/Building.ts              TypeScript puro: os andares, as regras, o cadeado, a escolha e a chegada
├── Domain/Room.ts                  a sala do andar: a porta só no térreo, o elevador contado na parede
├── Domain/KeyboardList.ts          a lista pelo teclado (a mesma da plataforma)
└── Presentation/
    ├── App.tsx                     o menu do elevador, a troca de andar com o escurecer, a saída e a cidade
    ├── Engine3D/RoomCanvas.tsx     o andar em 3D (React.lazy): a sala troca dentro do mesmo Canvas
    ├── Engine3D/RoomItems3D.tsx    o elevador (a porta, o visor do andar e o botão), os quadros e as mesas
    └── HUD/KeyboardList.tsx        o listbox do WAI-ARIA, com a tecla de cada item
```

| Técnica | Por quê |
| :--- | :--- |
| **Um campo opcional** | O prédio ganha `floors`: cada andar com o título, a sala, o elevador (`wall` e `offset`) e o `requires` opcional. Sem `floors`, o prédio é a sala de hoje, e não há migration. |
| **As regras no domínio** | De 1 a 10 andares, com ids únicos. Com mais de um andar, todo andar tem elevador; com um só, o elevador sobra. Só o térreo tem porta. O térreo não exige missão, e a missão exigida precisa existir. O elevador conta como um dos 5 objetos da parede, sem ficar sobre a porta nem sobre um quadro. |
| **O cadeado derivado** | O estado de cada andar no menu vem do andar atual e das missões concluídas (`floorStatuses`): o atual em andamento (o destacado ao abrir), o bloqueado com o cadeado. Nada é gravado. |
| **A chegada** | O ponto fica 3 m à frente da porta do elevador, olhando para a sala. Com 1,5 m, como na porta do térreo, a câmera ficava presa entre o avatar e a parede e olhava de cima (achado nas capturas). |
| **O mesmo Canvas** | Trocar de andar troca a sala e põe o avatar e a câmera no ponto de chegada, sem recriar o WebGL. O detector de proximidade recomeça a cada chegada: sem isso, o aviso do elevador não voltava (achado do e2e). |

### Testes

**No Node** (`yarn test`, 31 testes):

- **o domínio:**
  - as regras de publicação (11 andares, elevador faltando ou sobrando, porta, térreo bloqueado, missão inexistente, ids);
  - o elevador como 1 dos 5 lugares da parede;
  - o menu (o atual, o bloqueado, o mesmo andar) e a chegada livre de mesas;
  - o prédio de antes.
- **a tela:**
  - os cenários do Gherkin pelo teclado, pelo toque e pelo clique;
  - o Esc saindo do 1º andar e a Biblioteca sem elevador;
  - o inglês.

**No Chrome headless** (`yarn e2e`), com o build de verdade:

- os objetos lidos do **grafo do three.js** (`window.__items`);
- o avatar andando até o elevador pelo teclado, o E, o menu, a cena parada;
- o andar bloqueado com o motivo; com a missão, o 2º andar, o escurecer e a chegada na frente do elevador;
- o mouse no aviso e no térreo; o Esc saindo; a Biblioteca sem elevador; os 11 andares recusados;
- o celular de 390 px: o toque no elevador e no andar;
- 13 draw calls por andar (o orçamento do celular é 100);
- nenhum erro e nenhuma requisição a outra origem.

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e
yarn dev      # demo em http://localhost:5173
```

## Limites

- **A cidade da demo é uma lista.** No produto, o aluno sai para a cidade 3D, na frente da porta do prédio.
- **O botão "Missão concluída" simula o progresso.** No produto, o cadeado vem das missões do aluno.
- **No produto:**
  - o campo entra no documento do curso (schema 1), nos dois validadores (TypeScript e PHP), com os casos de conformidade;
  - o editor do mundo ganha os andares e o elevador;
  - o colega aparece só para quem está no mesmo andar;
  - o curso da vitrine ganha um prédio com andares.

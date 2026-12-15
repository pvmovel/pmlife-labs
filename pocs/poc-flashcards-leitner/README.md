# PoC: flashcards pelo método Leitner

## O que esta PoC mostra

Um baralho fictício de **20 cartões de Git e terminal**, em português e em inglês, revisado pelo **método Leitner**:

| Caixa | O cartão volta em | O que leva até ela |
| :--- | :--- | :--- |
| Novos | (entra na sessão, até 10 por dia) | o cartão nunca visto |
| **1** | 1 dia | o erro, de qualquer caixa (e o novo que erra) |
| **2** | 2 dias | o acerto do novo ou da caixa 1 |
| **3** | 4 dias | o acerto na caixa 2 |
| **4** | 8 dias | o acerto na caixa 3 |
| **5** | 16 dias ("dominado") | o acerto na caixa 4 ou na 5 |

- A **sessão de hoje** junta os cartões vencidos (da caixa mais baixa e do mais atrasado primeiro) e os novos, até **10 novos por dia**. O limite conta os que já entraram hoje.
- O **calendário simulado** ("Avançar 1 dia") mostra os cartões voltando, e os **próximos dias** mostram quantos vencem em cada um.
- A revisão é **100% pelo teclado**:

| Tecla | O que faz |
| :--- | :--- |
| **Enter** no "Revisar agora" | abre a revisão, com o foco no cartão |
| **Espaço** | vira o cartão e mostra o verso (anunciado ao leitor de tela) |
| **→** | acertei (só depois de virar) |
| **←** | errei (só depois de virar) |
| **Esc** | fecha; o que foi respondido fica gravado |

- O mouse e o toque fazem o mesmo pelos botões **Virar**, **Acertei** e **Errei**. No toque, as teclas não aparecem.
- É **prática**: a revisão não dá XP.
- O progresso fica no `localStorage` do navegador. "Recomeçar a demo" zera tudo.

## Como funciona

```text
src/
├── Content/
│   ├── decks/git-terminal.json   o baralho: 20 cartões, frente e verso em pt-BR e en-US
│   └── Locales/                  os textos da tela
├── Domain/                       TypeScript puro
│   ├── Calendar.ts               o dia do aluno ("AAAA-MM-DD", a data local) e a conta de dias
│   ├── Leitner.ts                a SchedulerPort e o agendador Leitner (5 caixas, intervalos trocáveis)
│   ├── Session.ts                a sessão do dia, o limite de novos, as caixas, a previsão e a leitura do progresso
│   ├── Merge.ts                  a junção do progresso de dois aparelhos
│   └── Deck.ts                   o baralho como documento e o validador (código e caminho de cada problema)
└── Presentation/
    ├── HUD/ReviewModal.tsx       a janela da revisão (Espaço, ← e →)
    ├── HUD/Modal.tsx             a janela acessível: foco preso, Esc e o foco de volta
    ├── storage.ts                o progresso no localStorage, lido pelo domínio
    └── App.tsx                   o calendário, a sessão, as caixas e os próximos dias
```

| Técnica | Por quê |
| :--- | :--- |
| **O Leitner atrás de uma porta** | A sessão, a junção e a tela falam com a `SchedulerPort` (`review`, `isDue`, `isMastered`). O FSRS (`ts-fsrs`, MIT) entra no lugar sem mexer nelas (Open/Closed). |
| **Duas respostas só** | Acertei e errei. Os botões fácil, médio e difícil são do SM-2 e do FSRS, e não do Leitner. |
| **O dia é a data local** | O cartão de "amanhã" vence à meia-noite de quem estuda, em qualquer fuso. A conta é feita em UTC sobre a data, sem hora, e o horário de verão não come nem soma um dia. |
| **Uma linha por cartão** | O estado de cada cartão (caixa, vencimento, dia da primeira revisão, instante da última, revisões e erros) é o que o aparelho guarda e o que sincroniza. No produto, vira uma tabela no banco da instituição, com uma linha por aluno e cartão. |
| **A revisão mais recente vence** | O mesmo aluno revisa no celular e no computador, às vezes sem rede. A junção guarda, em cada cartão, a revisão com o instante maior (e uma ordem fixa no empate). É comutativa, associativa e idempotente: os aparelhos e o servidor chegam ao mesmo estado em qualquer ordem, com respostas perdidas ou repetidas. |
| **Não refazer o histórico** | Duas revisões do mesmo cartão em aparelhos diferentes partem do mesmo estado. Refazer as duas em ordem subiria o cartão duas caixas por um acerto de cada lado. A mais recente é a melhor leitura do que o aluno sabe agora, e cabe num `INSERT … ON DUPLICATE KEY UPDATE` com a mesma comparação no MySQL 5.7. |
| **O que vem do aparelho não é confiável** | O progresso lido passa pelo `readProgress`: a linha fora do formato é descartada (o cartão volta a ser novo), e o resto fica. |
| **A resposta só depois de virar** | A seta apertada sem querer na frente do cartão não conta. O Espaço num botão continua sendo o clique do botão. |
| **O foco nunca se perde** | Ao fechar, o foco volta ao "Revisar agora". Sem nada para hoje, o botão fica desabilitado, e o foco vai para "Avançar 1 dia". |

### Testes

**No Node** (`yarn test`):

- **o calendário:** a virada de mês, de ano e o 29 de fevereiro; a data local; o dia que não existe;
- **o Leitner, com os cenários do Gherkin da US60:**
  - o acerto na caixa 2 leva à 3, de volta na data da caixa 3;
  - o erro na caixa 4 volta à caixa 1;
  - os intervalos de cada caixa, o cartão novo, a caixa 5, o vencimento e os intervalos trocáveis;
- **a sessão:** a ordem dos vencidos, o limite de novos (contando os de hoje), o cartão que saiu do baralho e um dia inteiro de estudo;
- **as caixas e a previsão**, e o progresso com lixo;
- **a junção:**
  - comutativa, associativa e idempotente, em 200 trios aleatórios;
  - **300 histórias com 3 aparelhos** (revisões sem rede, envios com a resposta perdida, sincronizações repetidas e relógios empatados), que chegam todas ao mesmo estado: em cada cartão, a revisão mais recente;
- **o baralho:** o da demo é válido; o problema com o código e o caminho; o vazio, o grande demais, o texto longo (em caracteres) e o que não é baralho;
- **a tela:**
  - só pelo teclado, do primeiro cartão ao resumo;
  - a seta antes de virar;
  - o mouse e o Espaço no "Fechar";
  - o calendário;
  - o progresso guardado e lido de volta;
  - o armazenamento com lixo;
  - o inglês.

**No Chrome headless** (`yarn e2e`), com o build de verdade e teclas reais:

- o Tab e o Enter até a revisão;
- o Espaço, as setas e a sessão inteira;
- o Esc, com o foco em "Avançar 1 dia";
- o dia seguinte, com os errados de volta e os novos seguintes;
- a recarga, que mantém o dia e as caixas;
- no celular de 390 px (toque): Virar e Acertei, as teclas escondidas e nada passando da largura;
- nenhum erro e nenhuma requisição a outra origem.

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e no Chrome headless
yarn dev      # demo em http://localhost:5173
```

## Achado

Ao terminar a sessão, a janela fechava e devolvia o foco ao "Revisar agora". Mas, sem nada para hoje, esse botão fica desabilitado, e o foco caía no corpo da página: quem usa só o teclado precisava voltar a tabular do começo. O teste da tela pegou o defeito, e agora o foco vai para a próxima ação útil, o "Avançar 1 dia". No produto, vale para qualquer janela aberta por um botão que pode se desabilitar enquanto ela está aberta.

## Limites

- **Sem servidor:** a PoC prova a regra, a junção e a tela. No produto (Etapa 2), o progresso vai para o SQLite WASM do aparelho e para uma tabela no banco da instituição, sincronizado pela conta (ADR-008), com a mesma comparação no PHP.
- **O relógio do aparelho:** a junção confia no instante da revisão. No produto, o servidor pode limitar o instante ao horário dele, para um relógio adiantado não vencer todas as revisões seguintes.
- **O cartão errado não volta na mesma sessão:** volta amanhã, pela caixa 1. Repetir na hora é uma escolha a fazer no produto.
- **Leitor de tela:** a região viva do verso, os `aria-keyshortcuts` e o foco seguem o WAI-ARIA, e os testes conferem cada um. A conferência com um leitor de tela de verdade fica para a homolog do produto.

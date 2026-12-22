# PoC: o Portal do projeto e os planos

## O que esta PoC mostra

A **página de entrada** de quem chega pelo LinkedIn, seja investidor ou instituição: em poucos minutos a pessoa entende o produto, para quem ele serve, quanto custa e como contratar. A página tem:

- o **pitch**, o **que já funciona** (em cartões), os **públicos** (faculdades, cursinhos e empresas) e **como é por dentro** (aqui com ilustrações em SVG, porque o labs não leva telas do produto);
- os **planos com valores de referência**:

| Plano | Mensalidade | Revshare sobre as vendas | Alunos ativos no mês |
| :--- | :--- | :--- | :--- |
| Free | R$ 0 | 12% a 15% | até 50 |
| Growth | R$ 299 | 5% a 8% | até 500 |
| Pro | de R$ 899 a R$ 2.499 | sem revshare | até 5.000 |
| Corporativo | sob consulta | sob consulta | sob contrato |

- a **tabela comparativa**, em que o recurso que ainda não está no ar aparece como **planejado** (a página nunca promete como pronto o que só está no backlog);
- o **simulador**: a instituição informa as vendas do mês e os alunos ativos, e a página mostra o custo de cada plano, marca o que passa da cota e destaca o **mais barato que cabe**;
- a **prévia do link no LinkedIn** (Open Graph e cartão grande), com a imagem de 1200 × 627;
- **pt-BR e en-US**, e tudo **pelo teclado**:

| Tecla | O que faz |
| :--- | :--- |
| **Tab** (o primeiro) | mostra o "Pular para o conteúdo"; o **Enter** leva o foco ao conteúdo |
| **Tab** | passa pelos botões, pela tabela (que rola pelas setas) e pelos campos do simulador |
| **↑** e **↓** num campo do simulador | somam ou tiram um passo (R$ 1.000 nas vendas, 10 alunos) e recalculam na hora |
| **Enter** num campo | calcula |

Os textos, os valores e os links são marcadores ou valores de referência: a PoC não leva o domínio do produto nem contatos reais.

## Como funciona

```text
src/
├── Content/
│   ├── plans.json                  o catálogo dos planos e dos recursos (documento validado)
│   ├── links.json                  os destinos dos botões (marcadores no labs)
│   └── Locales/                    os textos em pt-BR e en-US
├── Domain/                         TypeScript puro
│   ├── Money.ts                    centavos inteiros, pontos-base e o arredondamento meio-par
│   ├── PlanCatalog.ts              o validador do catálogo: o código e o caminho de cada problema
│   └── PlanSimulator.ts            a leitura do que se digita, o custo de cada plano e a recomendação
├── Presentation/                   React: a página, os planos, o simulador e o i18n tipado
└── tests/
conformance/plan-cost-cases.json    os casos do simulador, os mesmos para o PHP da cobrança depois
scripts/og-image.mjs                gera a imagem da prévia (yarn og)
```

| Técnica | Por quê |
| :--- | :--- |
| **Dinheiro em centavos inteiros** | R$ 0,10 + R$ 0,20 em ponto flutuante dá 0,30000000000000004. Todo valor é um inteiro em centavos, com teto de R$ 10 milhões, e o produto pelo percentual nunca passa do limite exato do `Number`. A formatação (`Intl`) fica na tela. |
| **Percentual em pontos-base** | 12% é `1200`. O revshare de 12% a 15% é uma faixa, e o custo também: o simulador mostra o mínimo e o máximo. |
| **Arredondamento meio-par** | O meio centavo vai para o par mais próximo (0,5 ➔ 0, 1,5 ➔ 2). Somando muitas cobranças, o erro não puxa sempre para cima. |
| **O catálogo é um documento validado** | Os planos chegam de um JSON, como a sede e o curso no produto. O validador devolve todos os problemas de uma vez, cada um com um código estável e o caminho até o campo (`MONEY_INVALID /plans/1/pricing/monthlyFeeCents/min`). Um catálogo inválido não sobe com preço errado. |
| **A recomendação pelo pior caso** | Vence o plano que cabe na cota com o menor custo máximo, porque é ele que a instituição precisa caber no orçamento. No empate, o menor mínimo; depois, a ordem do catálogo. Nenhum plano com preço cabe? O caminho é o Corporativo. |
| **Casos de conformidade em JSON** | Os casos do arredondamento, do custo de cada plano, da cota e da leitura do que se digita ficam fora do código. A cobrança no PHP (no produto) roda os mesmos casos, como já acontece com as regras de progressão e de turmas. |
| **Entrada ruim não quebra a tela** | O que se digita é lido pelo domínio, e o problema volta com o campo e o código (`NOT_INTEGER`, `NEGATIVE`, `TOO_LARGE`). A tela mostra a mensagem no idioma, liga o erro ao campo (`aria-describedby`) e marca o campo como inválido. |
| **Prévia do link sem JavaScript** | O robô do LinkedIn não roda JavaScript, então as meta tags ficam no HTML. O Vite troca o caminho da imagem pelo arquivo com hash (cache imutável, nenhuma prévia velha). |
| **i18n tipado** | A chave do texto é conferida na compilação; o teste garante as mesmas chaves nos dois idiomas e um nome para cada plano e recurso do catálogo. |

### Testes

**No Node** (`yarn test`):

- **o dinheiro:** os casos de conformidade do percentual, o meio centavo indo para o par, e o que não é centavo nem pontos-base;
- **o catálogo:** o publicado é válido; cada código de problema com o caminho certo (versão, moeda, listas vazias, id inválido e repetido, dinheiro com fração ou negativo, percentual acima de 100%, faixa invertida, tipo de preço, cota e recurso que não existe);
- **o simulador:** os 7 cenários de conformidade (sem vendas, a cota no limite exato, R$ 10 mil, R$ 100 mil, um aluno acima da cota, só o Pro cabe, nenhum cabe), a leitura do que se digita, o empate e uma propriedade: **vender mais nunca deixa um plano mais barato**, em 300 pares aleatórios com semente fixa;
- **o conteúdo:** as mesmas chaves em pt e en, o nome de cada plano e recurso, e os botões só com marcadores;
- **a tela:** o link de pular, um `h1` só e os títulos sem saltos; o aviso de referência e o "planejado"; o simulador ao abrir, com o Enter, com a seta e com entrada inválida; o caminho do Corporativo; e a troca de idioma, do `lang` e do título da aba.

**No Chrome headless** (`yarn e2e`), com o build de verdade e teclas reais:

- a prévia: o `og:title`, o `og:description`, a imagem com hash no nome abrindo como PNG e o cartão grande;
- só pelo teclado: o primeiro Tab no "Pular para o conteúdo", o Enter levando ao conteúdo, o Tab até o simulador, os campos preenchidos, o Enter calculando (R$ 100 mil e 400 alunos ➔ Pro), o resultado num `aria-live` e a seta para cima recalculando;
- a troca de idioma;
- no celular de 390 px: nada passando da largura, e a tabela rolando dentro da própria caixa;
- nenhum erro e nenhuma requisição a outra origem.

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e no Chrome headless
yarn dev      # demo em http://localhost:5173
yarn og       # regera a imagem da prévia
```

## Achados

- **O teto do dinheiro precisa estar na tela também.** A propriedade aleatória gerou vendas acima de R$ 10 milhões, e o domínio recusou a conta, como devia. O simulador lê o que se digita pelo mesmo teto e responde `TOO_LARGE` antes de calcular: o limite do domínio nunca vira erro na tela.
- **A prévia do LinkedIn precisa de endereço absoluto.** O Vite põe o hash no nome da imagem, mas escreve um caminho relativo ao site; o LinkedIn só aceita a URL completa. No produto, o site de arquitetura (Astro) escreve a URL absoluta pelo próprio `site`, e o deploy confere a meta tag.

- **O link relativo conta as pastas do deploy.** A demo fica em `<labs>/pocs/<poc>/dist/`, e o "Entrar na demo" com `../../` parava em `<labs>/pocs/`, uma pasta sem índice: a hospedagem respondia 403. Agora são `../../../`, e um teste resolve cada link a partir do endereço da demo no ar e confere que ele chega à raiz do labs.

## Limites

- **Valores de referência:** os preços, os percentuais e as cotas são os da página de planos que vai ao ar, ainda sem cobrança. A venda, o revshare pelo split do gateway e a contagem de alunos ativos são demandas planejadas.
- **Ilustrações no lugar das telas:** no produto entram as capturas reais do campus.
- **Sem servidor:** a página é estática. No produto ela é uma página do site de arquitetura, com endereço curto (`/portal` e `/plans`).

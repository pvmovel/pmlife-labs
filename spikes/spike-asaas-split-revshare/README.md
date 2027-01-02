# Spike: planos B2B, revshare por faixas pelo split e cota de alunos ativos

## Problema

A venda avulsa ([`spike-asaas-sandbox-split-webhook`](../spike-asaas-sandbox-split-webhook), US89) e as assinaturas ([`spike-asaas-subscriptions`](../spike-asaas-subscriptions), US101) mandam à plataforma um percentual **fixo** de cada venda, pelo split do Asaas. Para a plataforma ser um SaaS, esse número precisa vir do **plano** de cada instituição:

- **os planos:** Free, Growth, Pro e Corporativo, com a mensalidade de referência e o revshare regressivo por faixas (quem fatura mais paga um percentual menor);
- **a cota de alunos ativos no mês:** o alerta em 80% e a trava só das matrículas novas, depois de uma folga de 10%. A trava nunca tira quem já estuda;
- **o contrato sob medida:** o master da plataforma negocia a mensalidade, o revshare e a cota de uma instituição, com a vigência e a auditoria.

Restrições:
- **Custo zero:** a hospedagem compartilhada já paga (PHP 8.2 e MySQL 5.7). A contagem dos alunos ativos tem que caber numa consulta só, sem CTE nem window function.
- **As regras iguais:** as mesmas no TypeScript e no PHP, com os casos compartilhados.
- **Nenhuma cobrança nova:** a plataforma continua sem receber nem repassar o dinheiro da venda. Ela só recebe a parte dela pelo split (ADR-043).

## Decisões

Do Pablo, 2027-01-02:

| Tema | Decisão | Por quê |
| :--- | :--- | :--- |
| A mensalidade | **Só a fatura de referência.** O master vê quanto cada instituição pagaria no mês (a mensalidade mais o revshare), sem cobrança. | A fase é de portfólio, com custo zero. |
| A faixa do revshare | **O faturamento confirmado do mês anterior** fixa o percentual do mês inteiro. | É previsível para a instituição: o percentual não muda no meio do mês. |
| O aluno ativo | **Quem fez progresso ou entrou no campus no mês civil, com matrícula ativa.** A equipe e as contas anonimizadas não contam. | Conta quem usa a plataforma, não quem só tem cadastro. |
| As instituições de antes | **Um contrato sob medida igual ao de hoje:** 10% e sem cota. | Nada muda para elas até o master trocar. |

### As faixas (valores de referência)
Ficam no [`catalog.json`](catalog.json), dentro dos percentuais que a página de planos do PMLife publica (US96):

| Plano | Faturamento do mês anterior | Revshare | Mensalidade de referência | Alunos ativos |
| :--- | :--- | :--- | :--- | :--- |
| Free | até R$ 5.000,00 | 15% | R$ 0,00 | 50 |
| Free | de R$ 5.000,01 a R$ 20.000,00 | 13,5% | | |
| Free | acima de R$ 20.000,00 | 12% | | |
| Growth | até R$ 20.000,00 | 8% | R$ 299,00 | 500 |
| Growth | de R$ 20.000,01 a R$ 100.000,00 | 6,5% | | |
| Growth | acima de R$ 100.000,00 | 5% | | |
| Pro | todas | 0% | R$ 899,00 (a mínima da faixa publicada) | 5.000 |
| Corporativo | só com o contrato sob medida | o do contrato | a do contrato | a do contrato |

## Solução

```text
catalog.json                          os planos, as faixas e o contrato das instituições de antes
src/revshare.ts                       as regras em TypeScript: a faixa, as condições do dia, o split, a cota e a fatura
src/revshare.test.ts                  os casos de cases/ no Node 24 (que roda TypeScript sem dependência)
cases/                                os 75 casos que os dois lados rodam
php/Revshare/Rules.php                as mesmas regras em PHP
php/Revshare/MauCounter.php           a contagem dos alunos ativos no banco da instituição e a matrícula com a trava
php/Revshare/Demo.php                 a demo na sessão, a auditoria e a venda de teste no sandbox
php/bootstrap.php                     o carregamento das classes (e o cliente do Asaas da venda avulsa)
public/index.html                     a tela do master, em pt e en, só pelo teclado
public/api.php                        a API da demo
scripts/verify.php                    as regras, a API, a contagem no MySQL e as cobranças no sandbox
migrations/mysql/                     o mínimo do banco da instituição que a contagem lê, todas as tabelas com tenant_id
```

O cliente do Asaas (`AsaasGateway`) e o gateway falso são os da venda avulsa, lidos da pasta dela (o `dependsOn` do `labs.json`).

### As condições do dia (`terms`)
1. **O contrato sob medida em vigor vale sobre o plano.** A vigência vai do início ao fim, inclusive; sem fim, vale para sempre. O contrato tem um revshare único, sem faixas.
2. **Sem contrato em vigor, vale o plano:** a faixa é a primeira cujo teto o faturamento do mês anterior não passa (o teto é inclusive).
3. **O Corporativo sem contrato em vigor não vende** (`CONTRACT_REQUIRED`).

### O split
- **Em centavos inteiros:** a parte do PMLife arredonda para baixo, a favor da instituição.
- **O piso:** com revshare, a parte do PMLife nunca é zero (R$ 0,01).
- **No Asaas,** o percentual vai no `percentualValue`, com duas casas: 13,5% vira `"13.50"`. Sem revshare (o Pro), a cobrança vai sem split nenhum.

### A cota de alunos ativos
| Alunos ativos (cota 50) | Estado | A matrícula nova |
| :--- | :--- | :--- |
| até 39 (menos de 80%) | `ok` | entra |
| de 40 a 50 (80% a 100%) | `alert`: a instituição é avisada | entra |
| de 51 a 54 (na folga de 10%) | `grace` | entra |
| 55 ou mais (o limite da folga) | `locked` | é recusada (`MAU_QUOTA_REACHED`) |

- **Quem já estuda nunca é barrado:** a trava pega só a matrícula de quem não tem matrícula ativa.
- **O limite da folga arredonda para baixo:** a cota 7 trava em 7 (7 × 1,1 = 7,7).
- **Sem cota** (o contrato das instituições de antes), nunca há alerta nem trava.

### A contagem no banco da instituição
Uma consulta só: a união do progresso e das entradas no mês (o `UNION` tira a repetição), ligada à pessoa e a uma matrícula ativa. Cada pessoa conta uma vez.

- **Fora da conta:**
  - a equipe e as contas anonimizadas;
  - as matrículas encerradas ou pendentes;
  - os dias fora do mês civil (UTC).
- **A entrada no campus** fica numa linha por pessoa e por dia (o `INSERT IGNORE`), então a tabela não cresce a cada visita.
- **A matrícula com a trava** conta e grava na mesma transação, com a linha da pessoa travada.

### A fatura de referência
A mensalidade (a do plano ou a do contrato) mais o revshare de cada venda confirmada no mês. Nesta fase, nada é cobrado da instituição.

### A demo
- **A Escola Aurora (fictícia):** o visitante é o master da plataforma. Ele troca o plano, cria o contrato sob medida, aplica o contrato das instituições de antes e encerra o contrato. Cada mudança vai para a auditoria.
- **O mês:** o visitante move o faturamento do mês anterior e os alunos ativos, e vê a faixa, o estado da cota e a fatura mudarem.
- **A matrícula:** com a cota travada, o aluno novo é recusado, e quem já estuda entra em outro curso.
- **A venda de teste:**
  - no sandbox, ela cria uma cobrança de verdade (sem dinheiro real), com o split no percentual da faixa, e mostra o split que o Asaas devolveu;
  - sem o sandbox no servidor, a venda só é calculada.
  - O limite é de 3 vendas no sandbox por sessão e de 100 por dia no servidor.
- **A configuração:** a chave do sandbox é a da venda avulsa, do arquivo de ambiente do labs, fora do webroot. Nenhuma linha nova.
- **Tudo na sessão:** nenhuma tabela nova no banco do labs.

## O que o verify prova
- **As regras:** os 75 casos, iguais ao TypeScript, e mais algumas propriedades:
  - a faixa muda só um centavo acima do teto;
  - as faixas ficam dentro do que a página de planos publica, da mais alta para a mais baixa;
  - a soma das partes do split é sempre a venda;
  - a trava nunca pega quem já estuda.
- **A venda de teste com o gateway falso:** o mesmo código da demo, com 15%, 12% e 0%.
- **A API da demo pelo `php -S`:**
  - a faixa e a trava;
  - o contrato recusado e o aceito, com a auditoria;
  - a fatura, o encerramento e o Corporativo sem contrato;
  - os 400, 405, 409 e 422.
- **A contagem no MySQL 5.7 e 8.4:**
  - dois bancos de instituição, cada pessoa contada uma vez, e tudo o que fica fora da conta;
  - o tenant perdido em outro banco não conta;
  - a trava da matrícula;
  - o tempo da contagem com 5.000 alunos, 60.000 progressos e 30.000 entradas.
- **No CI, com o segredo do repositório,** as cobranças de verdade no sandbox:
  - a mesma venda em dois meses, com 15% e com 12%;
  - o split que o Asaas devolveu, conferido com a faixa;
  - a cobrança do Pro, sem split;
  - a troca do split numa assinatura que já existe: de 15% para 12%, sem split e de volta, sem cancelar a assinatura e sem mudar a cobrança já gerada.
- A saída do verify vai para a página pública do item: ela nunca mostra a chave nem um identificador do Asaas.

## Achados para a Etapa 2
- **O percentual deixa de ser do ambiente:** hoje é a linha `ASAAS_REVSHARE_BP` do arquivo de ambiente. Passa a vir das condições do dia de cada instituição, calculadas a cada cobrança nova (a venda avulsa e cada ciclo da assinatura).
- **A assinatura já contratada** guarda o split no Asaas. Quando a faixa ou o plano muda, o Cron troca o split dela (`PUT /v3/subscriptions/{id}`), e a troca vale para as próximas cobranças geradas. A lista vazia desliga o split.
- **O faturamento do mês anterior** é a soma das cobranças confirmadas da instituição no mês civil anterior, que o banco dela já guarda (US89 e US101).
- **A contagem cabe na hora:** o tempo medido no CI decide se ela roda em cada matrícula nova ou se o Cron guarda o número do dia. A trava só precisa da contagem na matrícula nova; o alerta pode vir do Cron.
- **A corrida de duas matrículas novas ao mesmo tempo** no limite passa no máximo uma a mais: a folga de 10% absorve isso, sem travar a tabela inteira.
- **A página de planos do PMLife** (US96) ainda mostra a venda como planejada; a Etapa 2 atualiza o catálogo `plans.json` e a página.

## Como rodar

```bash
node --no-warnings --test src/revshare.test.ts   # as regras em TypeScript (Node 24, sem dependência)
php scripts/verify.php                            # as mesmas regras em PHP, o gateway falso e a API da demo

# com o MySQL 5.7 (o da hospedagem), como no CI
docker run -d --rm --name revshare-mysql -e MYSQL_ROOT_PASSWORD=rootpw -p 127.0.0.1:13306:3306 mysql:5.7
export REVSHARE_MYSQL_TARGETS=127.0.0.1:13306 SPIKE_MYSQL_ROOT_PASS=rootpw
# as cobranças de verdade no sandbox: a chave de uma conta sandbox de empresa (CNPJ) do Asaas
read -rs ASAAS_SANDBOX_API_KEY && export ASAAS_SANDBOX_API_KEY
yarn verify
docker stop revshare-mysql
```

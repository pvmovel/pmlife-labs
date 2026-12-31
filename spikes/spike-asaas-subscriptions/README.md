# Spike: pacotes, formações e assinaturas com o Asaas sandbox

## Problema

A venda avulsa ([`spike-asaas-sandbox-split-webhook`](../spike-asaas-sandbox-split-webhook), US89) cobra uma vez. Para ter receita recorrente, a instituição precisa vender de outras formas:

- **as modalidades:** a disciplina avulsa, um pacote com as disciplinas que ela escolhe e a formação completa (o programa);
- **as periodicidades:** mensal, trimestral, semestral, anual, planos de 2 e 3 anos e vitalício.

A assinatura traz problemas que a venda avulsa não tinha:
- o gateway gera uma cobrança por ciclo, e cada uma chega pelo webhook, às vezes repetida ou fora de ordem;
- o aluno pode pagar atrasado, cancelar ou parar de pagar;
- os planos de 2 e 3 anos precisam parar sozinhos;
- o acesso tem que acompanhar tudo isso:
  - sem cair no primeiro dia de atraso;
  - sem ganhar dias de graça quando o aluno paga atrasado;
  - sem apagar o que o aluno já estudou.

Restrições:
- **Custo zero:** a hospedagem compartilhada já paga (PHP 8.2 e MySQL 5.7), sem fila nem Cron de cobrança. Quem gera as cobranças é o gateway.
- **As regras iguais:** as mesmas no TypeScript e no PHP, com os casos compartilhados.

## Decisões

Do Pablo, 2026-12-31:

| Tema | Decisão | Por quê |
| :--- | :--- | :--- |
| O cancelamento | **O acesso vai até o fim do período pago.** A assinatura não renova mais. | O aluno já pagou o período. |
| O atraso | **7 dias de tolerância** depois do fim do período pago. Depois deles, o acesso é suspenso; se o aluno pagar, ele volta sozinho. | O boleto leva dias para compensar. |
| Os planos de 2 e 3 anos | **A cobrança anual com fim:** a assinatura anual do Asaas com o limite de 2 ou 3 cobranças (`maxPayments`). | O gateway para sozinho, sem Cron. |
| O preço | **Um preço por periodicidade.** A tela mostra a economia frente ao mensal. | A instituição decide o desconto de cada plano. |

As outras regras vêm da US89 e do ADR-043:
- **O dinheiro:**
  - os preços em centavos inteiros, com o cheio, o atual e o piso em cada plano;
  - o split em toda cobrança;
  - a chave da instituição cifrada (sodium).
- **O comprador:** o responsável paga pelo menor, sem o CPF do menor.
- **O fim do acesso mantém o progresso e os certificados** (decisão 7). Só o chargeback revoga o certificado (US98).

## Solução

```text
src/subscriptions.ts               as regras em TypeScript: a oferta, os planos, as datas, a cobrança e o acesso no dia
src/subscriptions.test.ts          os casos de cases/ no Node 24 (que roda TypeScript sem dependência)
cases/                             os 79 casos que os dois lados rodam
php/Subs/SubsRules.php             as mesmas regras em PHP
php/Subs/Ports.php                 o PaymentGateway (com a assinatura), o GatewayError e a SubsStore
php/Subs/AsaasGateway.php          o Asaas sandbox: o da US89 mais a assinatura, as cobranças dela e o cancelamento
php/Subs/FakeGateway.php           o mesmo sem rede, que gera a próxima cobrança e deixa os eventos do webhook
php/Subs/SubsService.php           a assinatura, o webhook, o cancelamento, o estorno, a reconciliação e o acesso no dia
php/Subs/PdoStore.php              os contratos e as cobranças no MySQL (o banco da instituição, com tenant_id)
php/Subs/FileStore.php             a demo num arquivo fora do webroot, com flock
php/Subs/KeyCipher.php             a chave da instituição cifrada (sodium secretbox), a mesma da US89
php/Subs/Demo.php                  a loja fictícia, os compradores sorteados, o relógio da demo e a configuração
public/index.html                  a loja, o relógio e as disciplinas, só pelo teclado
public/api.php                     a API da demo
public/webhook.php                 o webhook do Asaas
scripts/verify.php                 as regras, o roteiro no arquivo e no MySQL, os endpoints e a assinatura no sandbox
migrations/mysql/                  as tabelas, todas com tenant_id
```

### A oferta
- **A modalidade:** `course` (1 disciplina), `package` (2 ou mais, sem repetir) ou `program` (a formação, com o id do programa e as disciplinas dele).
- **Os planos:** de 1 a 7, no máximo um por periodicidade. Cada plano tem o cheio, o atual e o piso do valor **de cada cobrança**.
- **A periodicidade vira o ciclo do Asaas:**

| Periodicidade | No Asaas | Cada cobrança cobre | Cobranças |
| :--- | :--- | :--- | :--- |
| Mensal | `MONTHLY` | 1 mês | até o cancelamento |
| Trimestral | `QUARTERLY` | 3 meses | até o cancelamento |
| Semestral | `SEMIANNUALLY` | 6 meses | até o cancelamento |
| Anual | `YEARLY` | 12 meses | até o cancelamento |
| 2 anos | `YEARLY` com `maxPayments: 2` | 12 meses | 2 |
| 3 anos | `YEARLY` com `maxPayments: 3` | 12 meses | 3 |
| Vitalício | a cobrança única (a da US89) | para sempre | 1 |

- **A economia:** compara com o mensal da mesma oferta. Um exemplo: o anual de R$ 499,00 contra 12 mensais de R$ 59,90 dá 30%. Sem o mensal, não há economia; o plano mais caro que os mensais somados mostra 0%.

### O acesso sai das cobranças, no dia
O acesso não fica guardado. A cada leitura, ele é calculado das cobranças do contrato (`accessState`):

1. **Cada cobrança paga cobre os meses do ciclo a partir do vencimento dela.**
   - O período fica preso ao vencimento: quem paga atrasado não ganha os dias do atraso.
   - As datas prendem o dia ao fim do mês: 31/01 + 1 mês = 28/02.
2. **O "pago até"** é o maior fim entre as cobranças pagas.
   - O cálculo olha todas as cobranças de novo, então o evento repetido ou fora de ordem nunca estende o acesso duas vezes.
   - O estorno e o chargeback tiram a cobrança da conta.
3. **A situação no dia:**

| Situação | Quando | Acesso |
| :--- | :--- | :--- |
| `pending` | nenhuma cobrança paga ainda | não |
| `active` | dentro do período pago | sim |
| `cancelling` | cancelada, mas dentro do período pago | sim, até o fim dele |
| `grace` | o período acabou e a renovação não foi paga, até 7 dias depois | sim |
| `suspended` | passou da tolerância (paga depois, volta sozinha) | não |
| `ended` | acabou sem renovação: cancelada, ou os planos de 2 e 3 anos completos | não |
| `refunded` | a única cobrança paga foi estornada | não |
| `revoked` | o chargeback | não, e o certificado é revogado |

- **O fim do acesso:** a cancelada e a de 2 ou 3 anos completa acabam no último dia do período, sem tolerância.
- **O que fica:** em todas as situações, o progresso fica. O certificado fica em todas menos no chargeback.

### A assinatura
1. **O contrato nasce antes do gateway.** O id dele vai como `externalReference` na assinatura e nas cobranças, então o webhook acha o contrato mesmo se chegar antes da resposta.
2. **O limite** (3 por sessão, 100 por dia) é conferido com a store travada.
3. **O gateway:**
   - o cliente, e depois a assinatura com o ciclo, o 1º vencimento hoje, o `maxPayments` dos planos de 2 e 3 anos e o split;
   - o vitalício vira a cobrança única, com o vencimento em 3 dias.
4. **As cobranças da assinatura** são lidas do gateway e guardadas, com o link da fatura de cada uma.

### O webhook
- **O token:** o mesmo esquema da US89 (o HMAC pelas regras do Asaas), com outro contexto. Os dois webhooks da mesma conta do sandbox têm tokens diferentes, e cada um responde `unknown_payment` às cobranças do outro.
- **Os eventos:**
  - os da cobrança, como na US89; a cobrança da assinatura traz o id dela em `payment.subscription`;
  - os do fim da assinatura (`SUBSCRIPTION_DELETED` e `SUBSCRIPTION_INACTIVATED`): a assinatura cancelada no painel do Asaas também para de renovar.
- **A cobrança nova** que o gateway gera entra pelo próprio webhook. Ela é achada:
  - pelo id dela;
  - pelo id da assinatura;
  - ou pela referência (o id do contrato).
- **Uma vez só:** o id do evento é gravado na mesma transação do efeito. O id da cobrança é a chave primária, então a mesma cobrança que chega pelo webhook e pela consulta entra uma vez só.

### O cancelamento e o estorno
- **O cancelamento pelo aluno (a Secretaria, no produto):**
  - o Asaas apaga a assinatura e as cobranças em aberto;
  - o contrato passa a `cancelled`;
  - o acesso vai até o fim do período pago;
  - o vitalício não tem renovação para cancelar (`NOT_CANCELLABLE`).
- **O estorno:** a última cobrança paga. O pedido aceito já a tira da conta, porque o estorno por Pix leva um tempo (achado da US89).

### A demo
- **A loja da Escola Aurora:** as 3 modalidades e as 7 periodicidades.
- **O relógio da demo:** avança o "hoje" da tela em 8 dias, 1 mês, 3 meses ou 1 ano.
  - Com ele, o visitante vê a tolerância, a suspensão e o fim do acesso sem esperar um mês.
  - O Asaas continua no dia de verdade: as cobranças seguintes aparecem quando ele as gera.
- **As disciplinas do aluno:** cada uma com o acesso, o progresso e o certificado fictícios, que ficam quando o acesso acaba.
- **A configuração:** as chaves vêm do arquivo de ambiente do labs, fora do webroot, as mesmas da US89.
  - A URL do webhook é a da US89 com a pasta do spike trocada, ou uma própria (`ASAAS_SUBS_WEBHOOK_URL`). Nunca vem do cabeçalho `Host`.
  - Sem as chaves, a API e o webhook respondem 503 `ASAAS_UNAVAILABLE`.

## O que o verify prova
- **As regras:** os 79 casos, iguais ao TypeScript; a tolerância de exatamente 7 dias em qualquer mês; a loja da demo com as 3 modalidades e as 7 periodicidades.
- **O roteiro com o gateway falso, na store de arquivo (nos papéis do produto e nos do sandbox) e no MySQL 5.7 e 8.4:**
  - a formação mensal: o pagamento, a tolerância, a suspensão, a 2ª cobrança gerada pelo gateway, o pagamento atrasado que devolve o acesso sem ganhar dias, o cancelamento e o fim no último dia do período;
  - o plano de 2 anos, pelo responsável do menor: o gateway para depois de 2 cobranças, e o acesso acaba no fim do 2º ano;
  - o pacote trimestral: o limite da sessão e o estorno;
  - o vitalício: o acesso para sempre, sem cancelamento, e o chargeback que revoga o certificado e guarda o progresso;
  - o cancelamento pelo painel do Asaas e a cobrança que chega antes do id da assinatura;
  - o webhook repetido, o token errado (401), o evento de outra loja (200) e o evento sem id (400);
  - a store sem nenhum CPF inteiro nem chave em claro.
- **Os endpoints da demo pelo `php -S`:**
  - a loja, a assinatura, o webhook e o relógio (a tolerância e a suspensão), e as disciplinas com o progresso guardado;
  - o cancelamento, a reconciliação, o limite, os 400, 404, 405, 409 e 429;
  - nenhuma resposta com o CPF inteiro, uma chave ou o id da assinatura;
  - a URL do webhook derivada do arquivo de ambiente da US89.
- **No CI, com o segredo do repositório,** a assinatura de verdade no sandbox:
  - a conta e o cadastro do webhook com os eventos da assinatura;
  - a assinatura mensal com o split na 1ª cobrança, a confirmação e a reconciliação;
  - o cancelamento, com o acesso até o fim do período pago;
  - o plano de 2 anos com o `maxPayments` e o vitalício.
  - As assinaturas de teste são apagadas no fim.
- A saída do verify vai para a página pública do item: ela nunca mostra a chave nem um identificador do Asaas.

## Achados para a Etapa 2
- **O acesso calculado, e não guardado,** tira o Cron do caminho: a assinatura que venceu à meia-noite já aparece na tolerância ou suspensa na próxima leitura. No produto, a matrícula da turma (a US89) passa a perguntar ao contrato se há acesso no dia.
- **O relógio é só da tela.** No produto, o "hoje" é o dia de verdade. As regras recebem a data, e os testes passam a data que quiserem.
- **Os dois webhooks na mesma conta:** o Asaas manda todo evento a todos os webhooks da conta. O que não é da loja responde 200 sem efeito, e o token de cada um é diferente. No produto há um webhook só, que trata a venda avulsa e a assinatura.
- **O pacote e a formação liberam várias disciplinas com um contrato só.** O acesso de cada disciplina é a soma dos contratos que a cobrem: quem tem o pacote e a formação não perde a disciplina quando um dos dois acaba.

## Como rodar

```bash
node --no-warnings --test src/subscriptions.test.ts   # as regras em TypeScript (Node 24, sem dependência)
php scripts/verify.php                                 # as mesmas regras em PHP, o gateway falso, a demo e o webhook

# com o MySQL 5.7 (o da hospedagem), como no CI
docker run -d --rm --name subs-mysql -e MYSQL_ROOT_PASSWORD=rootpw -p 127.0.0.1:13306:3306 mysql:5.7
export SUBS_MYSQL_TARGETS=127.0.0.1:13306 SPIKE_MYSQL_ROOT_PASS=rootpw
# a assinatura de verdade no sandbox: a chave de uma conta sandbox de empresa (CNPJ) do Asaas
read -rs ASAAS_SANDBOX_API_KEY && export ASAAS_SANDBOX_API_KEY
yarn verify
docker stop subs-mysql
```

# Spike: venda avulsa com o Asaas sandbox, o split e o webhook

## Problema

Uma plataforma de ensino que é alugada por escolas e cursos precisa deixar cada instituição vender os cursos dela.

- **O dinheiro da venda é da instituição:**
  - ela recebe na própria conta do gateway;
  - a plataforma recebe só a parte dela (o revshare do plano), sem receber o dinheiro da venda e sem repassar nada;
  - não há custo fixo: só a tarifa por transação do gateway.
- **A matrícula só sai com o pagamento confirmado.** O aviso chega por webhook, e o webhook:
  - pode chegar repetido (o gateway tenta de novo quando não recebe o 200);
  - pode chegar fora de ordem;
  - pode vir de quem não é o gateway.
- **O cartão não pode passar pela plataforma:** sem ele, a plataforma fica fora do escopo da PCI.

Restrições:
- **Custo zero:** a hospedagem compartilhada já paga (PHP 8.2 e MySQL 5.7), sem fila nem servidor próprio.
- **As regras iguais:** as mesmas no TypeScript e no PHP, com os casos compartilhados.

## Decisões

Do Pablo, 2026-12-30:

| Tema | Decisão | Por quê |
| :--- | :--- | :--- |
| O cartão | **Na fatura do Asaas.** A cobrança vai com `billingType: UNDEFINED`, e o comprador escolhe Pix, boleto ou cartão na página do Asaas. | O cartão nunca passa pelo servidor da plataforma: sem PCI e sem risco de vazar cartão. |
| A demo | **Fala com o sandbox de verdade,** com limites: 3 compras por sessão e 100 por dia. | O visitante vê o Pix, o boleto e o webhook reais, sem dinheiro de verdade. |
| A conta da instituição | **Uma subconta da conta da plataforma, criada pela API.** | A instituição não precisa abrir conta à mão. A plataforma recebe o split na carteira dela. |
| Os papéis no sandbox | **Trocados:** a conta principal emite como a escola, e a subconta recebe o split como a plataforma. | O Asaas só libera o split de uma subconta depois de analisar os documentos dela, e o sandbox não analisa sozinho. |

A subconta pela API exige que a conta-mãe seja de empresa (CNPJ). Por isso, a conta sandbox da plataforma é PJ.

As outras regras vêm da especificação comercial (ADR-043, decisões 5 a 7) e da issue:
- **Os preços:** em centavos inteiros, com o cheio, o atual e o piso. Nenhuma promoção desce abaixo do piso.
- **A chave da instituição:** cifrada com o sodium, com a chave mestra no arquivo de ambiente.
- **O comprador:** o nome e o CPF só na compra. Para o aluno menor, quem paga é o responsável (a regra da idade é a da US100).

## Solução

```text
src/sales.ts                       as regras em TypeScript: a oferta, o dinheiro, o split, o comprador e a máquina do pagamento
src/sales.test.ts                  os casos de cases/ no Node 24 (que roda TypeScript sem dependência)
cases/                             os 44 casos que os dois lados rodam
php/Sales/SalesRules.php           as mesmas regras em PHP
php/Sales/Ports.php                o PaymentGateway, o GatewayError e a SalesStore
php/Sales/AsaasGateway.php         o Asaas sandbox (curl, ou o cliente HTTP do PHP sem a extensão)
php/Sales/FakeGateway.php          o mesmo sem rede, que deixa os eventos no formato do webhook do Asaas
php/Sales/SalesService.php         a subconta, a compra, o webhook, a reconciliação e o estorno
php/Sales/PdoStore.php             a venda no MySQL (o banco da instituição, com tenant_id)
php/Sales/FileStore.php            a venda da demo num arquivo fora do webroot, com flock
php/Sales/KeyCipher.php            a chave da instituição cifrada (sodium secretbox)
php/Sales/Demo.php                 a loja fictícia, os compradores sorteados e a configuração
public/index.html                  a loja, só pelo teclado
public/api.php                     a API da demo
public/webhook.php                 o webhook do Asaas
scripts/verify.php                 as regras, o roteiro no arquivo e no MySQL, os endpoints e o ciclo no sandbox
migrations/mysql/                  as tabelas da venda, todas com tenant_id
```

### Quem é quem no gateway
- **No produto (ADR-043):**
  - a conta da plataforma é a principal; a de cada instituição é uma subconta dela, criada pela API;
  - a instituição emite a cobrança com a chave dela, guardada cifrada (a `KeyCipher`, sodium), e o dinheiro cai na carteira dela;
  - a plataforma recebe a parte dela pelo split, na carteira da conta principal;
  - o webhook da subconta aponta para a plataforma.
- **No sandbox desta demo, os papéis trocam** (`SalesService`, `$sandboxRoles`; decisão do Pablo, 2026-12-30):
  - o Asaas recusa o split emitido por uma subconta cujos documentos não foram analisados, e o sandbox não analisa sozinho;
  - então a conta principal faz o papel da escola: emite a cobrança, e o webhook fica nela;
  - a subconta criada pela API na primeira compra faz o papel da plataforma e recebe o split;
  - o fluxo provado é o mesmo: quem emite é a escola, e o split vai para a carteira da plataforma. O verify roda os dois papéis com o gateway falso.
- **O split:** a parte da plataforma vai na cobrança como percentual (`percentualValue`), que o Asaas aplica sobre o valor líquido, depois da tarifa. A tela mostra uma estimativa sobre o bruto, e a reconciliação guarda o valor real.

### A compra
1. **A compra nasce `pending` antes da cobrança.** O id dela vai na cobrança (`externalReference`), então o webhook acha a compra mesmo se chegar antes da resposta.
2. **O limite** (3 por sessão, 100 por dia) é conferido com a store travada: duas abas ao mesmo tempo não passam do limite.
3. **O comprador:**
   - o adulto paga com o CPF dele;
   - para o menor, paga o responsável. O CPF do menor é recusado (`MINOR_CPF_NOT_ALLOWED`), pelo princípio da necessidade da LGPD (art. 6º, III);
   - a plataforma guarda só o CPF mascarado (`***.982.247-**`). O inteiro vai só ao gateway.
4. **A cobrança:** o cliente e a cobrança no Asaas, com o vencimento em 3 dias. A tela mostra o link da fatura.

### O webhook
- **O token:** o Asaas manda no cabeçalho `asaas-access-token` o token cadastrado com o webhook.
  - Ele sai da chave da plataforma por um HMAC (64 caracteres), sem segredo novo.
  - A conferência é com `hash_equals`. Sem o token certo, 401, e o corpo nem é lido.
- **Uma vez só:**
  - o id do evento é gravado na mesma transação do efeito;
  - no MySQL, o id é a chave primária: o mesmo evento em duas conexões ao mesmo tempo grava uma vez só;
  - o repetido responde 200 (`duplicate`), para o Asaas não pausar a fila de envio.
- **Para frente, nunca para trás:** a máquina de estados tem uma ordem.
  - Fica assim: criado < vencido < pago < estorno em andamento < (estornado, chargeback, cancelado).
  - O evento atrasado não volta a compra atrás, e os estados finais não mudam mais.
- **O efeito:**
  - só o `paid` dá acesso, até a data da oferta (ou para sempre);
  - o estorno tira o acesso;
  - o chargeback também tira, e marca a revogação do certificado da US98.
- **A cobrança de outra loja:** o evento de uma cobrança que não é desta demo responde 200 (`unknown_payment`), sem efeito.
- **A reconciliação:** "Conferir no Asaas" lê a cobrança e aplica o status como o evento equivalente, com um id próprio. Serve para quando o webhook atrasa, e para o CI, que não tem URL pública.

### A demo
- A loja fica na hospedagem do labs.
- As chaves e a URL do webhook vêm do arquivo de ambiente do labs, fora do webroot:
  - `ASAAS_SANDBOX_API_KEY`;
  - `ASAAS_KEY_CIPHER`;
  - `ASAAS_WEBHOOK_URL`.
- A URL do webhook nunca sai do cabeçalho `Host`. Um Host forjado na primeira compra mandaria o token para outro site.
- As compras ficam num arquivo fora do webroot (pasta 700, arquivo 600), porque o webhook chega sem a sessão do visitante.
- A sessão guarda só a chave dela e os dois compradores fictícios, sorteados com CPF válido.
- Sem as três chaves no servidor, a API e o webhook respondem 503 `ASAAS_UNAVAILABLE`.

## O que o verify prova
- **As regras:** os 44 casos, iguais ao TypeScript, e o vai e volta entre centavos e o valor da API.
- **O roteiro, com o gateway falso na store de arquivo e no MySQL 5.7 e 8.4:**
  - a subconta nasce uma vez só, e a chave fica cifrada, nos papéis do produto e nos do sandbox;
  - o limite, e o responsável que paga pelo menor;
  - o webhook confirmado libera, o repetido não aplica nada e o token errado recebe 401;
  - o atrasado não volta a compra atrás;
  - o estorno e o chargeback;
  - a store sem nenhum CPF inteiro.
- **Os endpoints da demo pelo `php -S`:** a loja, a compra, o webhook com e sem o token, o limite, os 400, 404 e 405, e nenhuma resposta com CPF inteiro ou chave.
- **No CI, com o segredo do repositório,** o ciclo de verdade no sandbox:
  - a conta principal e a subconta, nos papéis do sandbox;
  - a cobrança com o split;
  - a confirmação do sandbox e a reconciliação, com o valor líquido;
  - o estorno.
- A saída do verify vai para a página pública do item: ela nunca mostra a chave nem um identificador do Asaas.

## Achados para a Etapa 2
- **O split precisa ser ligado na conta principal:** em Integrações ➔ Segurança ➔ "Habilitar Split", com um código de confirmação. Sem isso, toda cobrança com split é recusada (`invalid_action`). No produto, é um passo do cadastro da conta da plataforma.
- **Só cartão e Pix são estornáveis pela API:** a cobrança em aberto (`UNDEFINED`) confirmada no sandbox não aceita estorno. Por isso o "Simular o pagamento" troca a forma para Pix antes de confirmar, como se o comprador tivesse pago com Pix. O boleto tem um caminho de estorno próprio.
- **Receber por Pix exige uma chave Pix na conta que emite.** O spike tenta criar uma chave aleatória (EVP) na conta principal se ela não tiver nenhuma ativa (autorizado pelo Pablo, 2026-12-30). No sandbox, a API das chaves Pix respondeu 403 (a chave de API sem a permissão, ou o Pix pela API não habilitado). Então o pagamento simulado tenta o Pix e, se o sandbox recusar, confirma a cobrança em aberto: paga, mas sem estorno pela API. O verify diz qual dos dois aconteceu. No produto, a chave Pix é um passo do cadastro da instituição.
- **O estorno por Pix não é imediato.** Logo depois da confirmação, o sandbox pode responder "tente novamente em alguns instantes" (o verify tenta de novo). Depois do pedido aceito, a cobrança continua "recebida" no Asaas até o estorno terminar. Por isso o pedido aceito já põe a compra em "estorno em andamento", sem acesso, e o webhook (ou a reconciliação) a leva a "estornada". A reconciliação nunca devolve o acesso, porque o estado não volta atrás. No CI de 2026-12-30, o ciclo inteiro passou no sandbox: a cobrança com split, o Pix simulado, a matrícula e o estorno aceito.
- **O token do webhook tem regras desde março de 2026:** de 32 a 255 caracteres, sem espaço, sem sequência numérica (123, 987) e sem 4 caracteres iguais seguidos. O HMAC em hexadecimal falharia nisso com frequência. Agora o token é o HMAC em letras e números, trocado por um contador até passar nas regras.
- **O webhook não aceita o evento `PAYMENT_RECEIVED_IN_CASH`** ("O evento é inválido"). Foi isso que parou a 1ª compra no ar, porque a demo cadastra o webhook nessa hora. O recebimento em dinheiro chega como `PAYMENT_RECEIVED`. O nome continua só na reconciliação, para o status `RECEIVED_IN_CASH`. O CI cadastra um webhook igual ao da demo, desligado, e o apaga, para provar que o Asaas aceita o cadastro inteiro (o token e os eventos).
- **O Cloudflare troca as respostas 502 e 504 pela página dele.** Por isso a API da demo responde 424 quando o Asaas recusa um pedido, com o nome da chamada e a descrição do Asaas, e a tela mostra o motivo.
- **A subconta só faz split depois da análise dos documentos dela** ("é necessário o envio de seus documentos"). Sem os documentos, ela já emite a cobrança sem split. No produto, a instituição envia os documentos (pelo `onboardingUrl` da subconta) antes de vender, e o admin mostra a situação (`GET /v3/myAccount/status`).
- **A conta-mãe precisa ser de empresa:** a subconta pela API exige CNPJ. No produto, a conta da plataforma é a da empresa.
- **A chave da subconta só vem na criação** e não pode ser lida depois. Se ela se perder, a saída é criar uma chave nova pela API de chaves da subconta. A Etapa 2 precisa de um fluxo de "nova chave".
- **Nos papéis do sandbox, a subconta é reaproveitada.** O CI não guarda nada entre as execuções, e cada uma criava uma subconta nova. Agora ela lista as subcontas (`GET /v3/accounts`) e só cria uma se não houver nenhuma. Os papéis do sandbox podem reaproveitar a subconta porque ela só recebe o split: a chave dela não é usada, e a lista não traz a chave. No produto, a subconta nasce uma vez por instituição, e a chave dela fica guardada desde a criação.
- **O split percentual incide sobre o líquido:** a parte exata só se sabe depois da confirmação. O relatório da instituição deve mostrar o valor que o Asaas devolve, não a estimativa.

## Como rodar

```bash
node --no-warnings --test src/sales.test.ts   # as regras em TypeScript (Node 24, sem dependência)
php scripts/verify.php                         # as mesmas regras em PHP, o gateway falso, a demo e o webhook

# com o MySQL 5.7 (o da hospedagem), como no CI
docker run -d --rm --name sales-mysql -e MYSQL_ROOT_PASSWORD=rootpw -p 127.0.0.1:13306:3306 mysql:5.7
export SALES_MYSQL_TARGETS=127.0.0.1:13306 SPIKE_MYSQL_ROOT_PASS=rootpw
# o ciclo de verdade no sandbox: a chave de uma conta sandbox de empresa (CNPJ) do Asaas
read -rs ASAAS_SANDBOX_API_KEY && export ASAAS_SANDBOX_API_KEY
yarn verify
docker stop sales-mysql
```

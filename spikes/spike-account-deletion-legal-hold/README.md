# Spike: o responsável pelo aluno menor, a exclusão da conta e a guarda legal (LGPD)

## Problema

Uma plataforma de ensino que vende cursos a escolas, faculdades e cursos livres precisa de três coisas para cumprir a LGPD e vender a menores.

- **O responsável pelo aluno menor:**
  - Quem atende menores tem de saber a idade e registrar o responsável.
  - Quem não atende não pode pedir dado a mais (o princípio da necessidade, LGPD, art. 6º, III).
- **A exclusão da conta:**
  - O aluno pede, e o nome dele some.
  - Esse nome está no banco da plataforma e no de cada instituição. São bancos separados, sem FK entre eles (ADR-017).
  - O processo pode cair no meio.
- **A guarda legal:** alguns documentos não podem perder o nome.
  - O diploma e o histórico das instituições do MEC ficam para sempre (Portaria MEC 315/2018).
  - Os documentos fiscais ficam por 5 anos (CTN, art. 173).
  - A LGPD permite guardar para cumprir a lei (art. 16, I).
  - O curso livre não está sujeito ao MEC: a instituição decide.

Restrições:
- **Custo zero:** a hospedagem compartilhada já paga (PHP 8.2 e MySQL 5.7), sem fila nem serviço externo.
- **As regras iguais:** as mesmas no TypeScript e no PHP, com os casos compartilhados.

## Decisões (do Pablo, 2026-12-27)

| Tema | Decisão | Por quê |
| :--- | :--- | :--- |
| O prazo da exclusão | **7 dias de carência.** Entrar de novo nesse prazo cancela. Depois, o Cron apaga. | Protege contra o pedido por engano e o de quem invadiu a conta. |
| O certificado de quem saiu | **Continua verificável com o nome até a guarda vencer.** Depois, é anonimizado. | A verificação é o propósito do documento, e a lei manda guardar (LGPD, art. 16, I). |
| O chat de quem saiu | **O texto vira "mensagem removida"**, assinada por "Anônimo #XXXXX". | A mensagem pode ter dado pessoal; a conversa dos outros continua fazendo sentido. |
| O CPF do responsável | **Cifrado com o sodium do PHP** (a chave no arquivo de ambiente). O admin o vê mascarado: `***.982.247-**`. | Um vazamento do banco sem o arquivo de ambiente não expõe o CPF, e não custa nada. |

As outras regras vêm da especificação comercial (a decisão 8) e da issue:
- **A maioridade:** o consentimento do responsável abaixo de 18 anos.
- **Onde ficam os dados:** a data de nascimento e o responsável ficam no banco da instituição, que é a controladora.

## Solução

```text
src/privacy.ts                      as regras em TypeScript (a idade, o CPF, o cadastro, a carência, o login, a guarda)
src/privacy.test.ts                 os casos de cases/ no Node 24 (que roda TypeScript sem dependência)
cases/                              os 43 casos que os dois lados rodam
php/LegalHold/PrivacyRules.php      as mesmas regras em PHP
php/LegalHold/PrivacyService.php    os casos de uso: o cadastro, o responsável, a guarda, o pedido, o login e os dois Crons
php/LegalHold/Ports.php             os contratos dos dois bancos (Platform e Tenant)
php/LegalHold/PdoPlatform.php       o banco da plataforma no MySQL
php/LegalHold/PdoTenant.php         o banco de cada instituição no MySQL
php/LegalHold/MemoryStores.php      os mesmos contratos na sessão (a demo, sem banco)
php/LegalHold/CpfCipher.php         o CPF cifrado (sodium secretbox)
php/LegalHold/Mysql.php             os bancos de teste (um da plataforma, um por instituição)
php/LegalHold/Demo.php              as instituições e as contas fictícias da demo
public/api.php                      a API da demo
public/index.html                   a demo, só pelo teclado
scripts/verify.php                  as regras, a cifra, o roteiro nos bancos da sessão e no MySQL, e os endpoints
scripts/cron-worker.php             um Cron, para o verify rodar dois ao mesmo tempo
migrations/mysql-platform/          as tabelas da plataforma: contas, sessões, vínculos, os pedidos e o diário
migrations/mysql-tenant/            as tabelas da instituição, todas com tenant_id
```

### O responsável pelo aluno menor
- **A chave `serves_minors` da instituição** decide o que o cadastro pede:
  - **ligada:** a data de nascimento é obrigatória; abaixo de 18 anos, o cadastro pede o responsável (o nome, o CPF com os dígitos verificadores conferidos e o aceite);
  - **desligada:** a data e o responsável são recusados (`BIRTHDATE_NOT_ALLOWED`, `GUARDIAN_NOT_ALLOWED`). Ficam os dados mínimos de hoje.
- **Sem o aceite,** a conta do menor nasce `pending_guardian`: entra, mas não se matricula. O aceite pode vir depois.
- **O CPF no banco:** só cifrado, com o nonce. O admin o vê mascarado, e nenhuma resposta da API leva o CPF em claro nem o cifrado.

### A exclusão da conta
1. **O pedido:** o aluno pede, com a senha. O pedido fica `pending` por 7 dias.
2. **A carência:** entrar de novo nesse prazo cancela (`cancelled`), e o pedido pode ser feito de novo depois. Depois do prazo, o login não cancela mais (`ACCOUNT_DELETING`).
3. **O Cron diário pega o pedido vencido** com um UPDATE condicional (`pending` e vencido, ou `running` parado há mais de 10 min). Dois Crons ao mesmo tempo nunca pegam a mesma conta.
   - O código do "Anônimo #XXXXX" é sorteado nessa hora e não sai do id: não dá para voltar à pessoa.
   - A retomada usa o mesmo código (`COALESCE`).
4. **Primeiro, a plataforma:**
   - o e-mail vira `deleted-<id>@anon.invalid` e fica livre para uma conta nova;
   - a senha e as sessões saem, e o nome vira o "Anônimo".
5. **Depois, cada instituição,** numa transação do banco dela:
   - o nome vira o mesmo "Anônimo", e o avatar e a data de nascimento saem;
   - o responsável sai;
   - o chat perde o texto, e os arquivos saem;
   - o progresso fica, sem o nome (as estatísticas da instituição);
   - cada documento é anonimizado na hora ou fica em guarda.
6. **O diário** (`spike_lh_deletion_steps`) anota cada instituição tratada, e a retomada pula o que está nele.
   - Se o processo cair depois do COMMIT e antes do diário, tratar de novo não muda nada: só os documentos ainda sem decisão são vistos.

### A guarda legal

| Tipo | Padrão | O mínimo da lei | Conta a partir de |
| :--- | :--- | :--- | :--- |
| Diploma e histórico (`academic_record`) | permanente no MEC; 5 anos fora dele | permanente no MEC (Portaria 315/2018); 0 fora dele | a emissão |
| Certificado de curso livre (`free_course_certificate`) | 5 anos | 0 (não está sujeito ao MEC) | a emissão |
| Fiscal (`fiscal`, os pagamentos da US89) | 5 anos | 5 anos | o 1º de janeiro do ano seguinte (CTN, art. 173, I) |

- **Quem muda a política:** só o master da instituição. O prazo abaixo do mínimo da lei é recusado (`RETENTION_BELOW_LEGAL_MINIMUM`).
- **O documento em guarda** fica com o nome, e a verificação pública continua valendo. Ele guarda o código do "Anônimo" e a data do fim da guarda.
- **O Cron da guarda** troca o nome quando o prazo vence. O permanente nunca vence.
- **O chat e os arquivos** não entram na política: saem sempre na exclusão.

### Os termos de uso e a política de privacidade
- A versão nova é a `2027-01`, com três seções: os menores, a exclusão e o que a lei manda guardar.
- O rascunho está na demo, em "O rascunho dos termos".
- Quem aceitou a versão anterior aceita a nova no próximo login (`termsOutdated`).

### Os cenários da história

| Cenário | O que acontece |
| :--- | :--- |
| A instituição atende menores | Pede a data de nascimento. A Bia, de 15 anos, fica pendente até o responsável aceitar; aí a conta fica ativa, e o admin vê o CPF mascarado. |
| A instituição não atende menores | A data de nascimento é recusada. |
| O aluno pede a exclusão e desiste | Entra de novo nos 7 dias, e o pedido é cancelado. |
| A exclusão atravessa os bancos | O mesmo "Anônimo #XXXXX" na plataforma e nas duas instituições; o e-mail fica livre; o chat perde o texto, e a resposta do colega fica. |
| O Cron cai no meio | O diário diz o que foi feito; 10 min depois, outro Cron retoma só o que falta. |
| O diploma do MEC | Fica com o nome para sempre. O recibo de 7 anos atrás vira "Anônimo" na hora; o de 2 anos atrás, quando a guarda vence. |

## Como testar

```bash
node --no-warnings --test src/privacy.test.ts   # as regras em TypeScript (Node 24, sem dependência)
php scripts/verify.php                            # as mesmas regras em PHP, a cifra, o roteiro na sessão e os endpoints

# com o MySQL 5.7 (o da hospedagem), como no CI; o root faz o papel do cPanel (cria os bancos)
docker run -d --rm --name lh-mysql -e MYSQL_ROOT_PASSWORD=rootpw -p 127.0.0.1:13306:3306 mysql:5.7
export LEGAL_HOLD_MYSQL_TARGETS=127.0.0.1:13306 SPIKE_MYSQL_ROOT_PASS=rootpw
yarn verify
docker stop lh-mysql
```

No CI, o verify roda no MySQL 8.4 e no 5.7 (`LEGAL_HOLD_MYSQL_TARGETS`). Ele apaga e recria os bancos `spike_lh_platform`, `spike_lh_tenant_1` e `spike_lh_tenant_2`: use um MySQL de teste.

## A demo no labs

- **A demo guarda os dois "bancos" na sessão do visitante** (o `MemoryPlatform` e o `MemoryTenant`), com as mesmas respostas dos adaptadores do MySQL: o verify roda o mesmo roteiro nos dois.
  - Por isso a demo não precisa de tabelas no banco do labs nem da chave do CPF no arquivo de ambiente. Ela sorteia uma chave por sessão.
- **O relógio é da demo:** avance-o para ver a carência e a guarda vencerem.
- Os nomes, os e-mails e os CPFs são fictícios (os CPFs são os de exemplo, com os dígitos verificadores certos).

## Para a Etapa 2 (no `pmlife`)
- **As migrations:**
  - na plataforma: `account_deletions` e `account_deletion_steps`;
  - na instituição:
    - `people` ganha `birthdate` e `status`;
    - `guardians` e `retention_policies` são novas;
    - `certificates` ganha `anon_code`, `hold_until`, `hold_permanent` e `anonymized_at`;
    - o mesmo vale para os pagamentos da US89.
- **A chave do CPF** vai para o arquivo de ambiente da HostGator, fora do webroot.
- **Os dois Crons** entram no Cron diário que já roda as migrations das instituições.
- **A mudança de prazo** não recalcula o fim da guarda dos documentos que já estão em guarda. Ele é calculado na exclusão. Conferir se é o que a instituição espera.
- **O comprovante do aceite do responsável** sai junto com a conta do menor. Se a instituição precisar provar o consentimento depois da exclusão (LGPD, art. 8º, § 2º), ele vira mais um tipo da guarda.

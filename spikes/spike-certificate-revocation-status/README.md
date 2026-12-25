# Spike: revogação do certificado, com a verificação pública dizendo a verdade

## Problema

Numa plataforma de ensino, o aluno que conclui um curso recebe um certificado verificável: uma página pública por código e o mesmo certificado no padrão Open Badges 2.0 (o spike `spike-badges-verifiable-certificates`). Esse certificado vale para sempre. Então ele mente quando o pagamento do curso é estornado, quando se descobre uma fraude acadêmica ou quando foi emitido por engano.

Restrições:
- **O motivo é dado pessoal (LGPD):** quem confere o certificado precisa saber que ele não vale mais, mas não por quê.
- **Nunca por inadimplência:** a Lei 9.870/1999 (art. 6º) proíbe reter documento escolar por falta de pagamento. O estorno do pagamento é outra coisa: o curso nunca foi pago.
- **Só quem responde pela instituição** revoga. O autor do conteúdo e o tutor não revogam.
- **Dois admins ao mesmo tempo** não gravam duas vezes nem trocam o motivo um do outro.
- **Custo zero:** a hospedagem compartilhada já paga (PHP 8.2 e MySQL 5.7), sem fila nem serviço externo.

## Decisões (do Pablo, 2026-12-25)

| Tema | Decisão | Por quê |
| :--- | :--- | :--- |
| Onde | Uma seção **Certificados** no admin: a lista dos emitidos, a busca pelo código ou pelo nome, o filtro por curso, e os botões Revogar e Desfazer. | O admin não tinha nenhuma tela de certificados. |
| Motivos | **Três fixos:** `chargeback` (estorno), `academic_fraud` (fraude acadêmica) e `issuance_error` (erro de emissão). Mais uma **nota opcional** de até 280 caracteres, que fica só na auditoria. | Uma lista fechada impede o motivo proibido e mantém o texto livre fora das telas. |
| Quem | O master da instituição (`tenant_admin`) e o master da plataforma **com a instituição em foco**. | Revogar é um ato da instituição, que responde por ele. |
| Desfazer | Pode, com a confirmação. A linha volta a válida, e a auditoria guarda as duas ações. | O erro de quem revogou também se corrige. |
| A página pública | "✗ Certificado revogado em dd/mm/aaaa", **sem o motivo**, sem o "imprimir". Responde 200 (o certificado existe); o código que não existe continua 404. | O 410 confundiria os leitores de badges, e o código desconhecido não pode parecer um revogado. |
| Open Badges 2.0 | A Assertion leva `"revoked": true` e `"revocationReason": "Revogado pela instituição emissora."`, um **texto fixo**. | O padrão prevê os dois campos; o motivo interno nunca sai. |
| O aluno | Na Secretaria, o certificado continua listado com "Revogado em <data>", sem o motivo e **sem o link de compartilhar**. | O aluno sabe a situação do documento dele, mas não divulga um certificado que não vale. |

## Solução

```text
src/revocation.ts                       as regras em TypeScript: quem pode, os motivos, a nota, os estados e as vistas
src/revocation.test.ts                  os casos de cases/ no Node 24 (que roda TypeScript sem dependência)
cases/                                  os 21 casos que os dois lados rodam
php/Revocation/RevocationRules.php      as mesmas regras em PHP
php/Revocation/CertificateStore.php     a tabela: emitir, listar (busca e filtro), revogar e desfazer (com a auditoria)
php/Revocation/OpenBadges.php           a Assertion, a BadgeClass e o Profile, com o revoked
php/Revocation/CertificateCode.php      o código de 20 caracteres (como no spike das medalhas)
php/Revocation/Demo.php                 a escola fictícia, os papéis e os certificados de exemplo da demo
public/admin.php                        a API da seção Certificados (a lista, revogar, desfazer e a auditoria)
public/verify.php                       a página pública de verificação
public/ob.php                           o Open Badges 2.0
public/index.html                       a demo
scripts/verify.php                      as regras, o banco e os endpoints de verdade
migrations/mysql/                       as tabelas spike_revocable_certificates e spike_revocation_audit
```

- **No banco:** a revogação são duas colunas na própria linha do certificado, `revoked_at DATETIME NULL` (em UTC) e `revoked_reason VARCHAR(20) NULL`. A página pública e o Open Badges leem a linha a cada pedido, então mudam na hora, sem cache.
- **A corrida:** revogar é um `UPDATE ... WHERE revoked_at IS NULL`, e desfazer, um `UPDATE ... WHERE revoked_at IS NOT NULL`. Se o UPDATE não mudou uma linha, outro admin chegou antes: nada é gravado, e a auditoria não ganha linha a mais. O UPDATE e a linha da auditoria vão na mesma transação.
- **A auditoria** guarda a ação, o motivo, a nota (sem os espaços das pontas), quem fez e quando. Só o admin a vê.
- **A ordem dos problemas:** `FORBIDDEN`, depois o estado (`ALREADY_REVOKED` ou `NOT_REVOKED`), depois o motivo (`REASON_INVALID`) e a nota (`NOTE_INVALID`, `NOTE_TOO_LONG`, contada em caracteres e não em bytes).
- **Outra instituição:** o certificado de outra instituição responde 404, como se não existisse.

### Os cenários da história

| Cenário | O que acontece |
| :--- | :--- |
| Revogar por fraude | O master escolhe o motivo e confirma. O admin vê o motivo e a nota; o aluno vê "revogado em <data>", sem o motivo e sem o link. |
| A verificação diz a verdade na hora | Logo depois, a página pública diz "revogado em <data>" e o Open Badges responde `revoked: true`, sem o motivo. Desfeita a revogação, os dois voltam a "verificado". |
| Nunca por inadimplência | O motivo `nonpayment` não está na lista, e a API o recusa com `REASON_INVALID`. |
| Só quem responde pela instituição | O autor e o tutor recebem 403. O master de outra instituição nem acha o certificado (404). |

## Como testar

```bash
node --no-warnings --test src/revocation.test.ts   # as regras em TypeScript (Node 24)
php scripts/verify.php                                # as mesmas regras em PHP, sem banco

# com o MySQL 5.7 (o da hospedagem) e o 8.4 (o do CI)
docker run -d --rm --name spike-mysql -e MYSQL_ROOT_PASSWORD=rootpw -e MYSQL_DATABASE=spike \
  -e MYSQL_USER=spike -e MYSQL_PASSWORD=spikepw -p 127.0.0.1:13306:3306 mysql:5.7
export SPIKE_MYSQL_HOST=127.0.0.1 SPIKE_MYSQL_PORT=13306 SPIKE_MYSQL_DB=spike \
  SPIKE_MYSQL_USER=spike SPIKE_MYSQL_PASS=spikepw
yarn verify   # PHP 8.2 com pdo_mysql e curl
docker stop spike-mysql
```

A demo, pelo teclado: Tab chega a cada botão, Enter abre a janela de revogar (o foco começa no Cancelar), as setas escolhem o motivo e Esc fecha.

## Resultado

- **23 testes no TypeScript** (os 21 casos, mais a inadimplência fora da lista e as vistas sem o motivo).
- **No PHP:** 24 verificações sem banco (os 21 casos, a lista dos motivos e o Open Badges válido e revogado). Com o MySQL, mais 9 da revogação no banco e 19 dos endpoints de verdade.
- **Nenhuma dependência nova:** o PHP e o MySQL da hospedagem; o Node 24 do CI roda o TypeScript sem compilar.

## Limites e próximos passos

- **No produto (US98, etapa 2):**
  - a migration da instituição acrescenta `revoked_at` e `revoked_reason` à tabela `certificates`;
  - a API do admin revoga e desfaz com o CSRF, a reautenticação e a auditoria que o admin já tem;
  - a seção Certificados entra no admin, e a página de verificação, o Open Badges e a Secretaria do aluno leem a revogação.
- **A demo não tem login:** o papel é escolhido numa lista, só para mostrar a recusa. No produto, o papel vem da sessão.
- **Sem aviso ao aluno:** a revogação não manda e-mail. Se for preciso, é outra história.
- **Leitores de badges com cópia guardada:** quem baixou o JSON antes só vê a revogação quando confere de novo. Isso é do Open Badges "hosted", que sempre confere na URL.

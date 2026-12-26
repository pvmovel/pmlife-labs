# PoC: o painel de engajamento da instituição

## O que esta PoC mostra

A instituição quer saber se os alunos usam a plataforma e avançam, e onde eles param, para agir com quem está parado e mostrar o resultado. O painel responde com o que o servidor **já guarda**: as missões concluídas, as tentativas de quiz, os flashcards revisados e as mensagens do chat, cada um com a data, mais as matrículas e as turmas. Nada novo rastreia o aluno: nem tempo de tela, nem cliques.

| No painel | De onde vem |
| :--- | :--- |
| **Matriculados** e pendentes | as matrículas do curso, sem a equipe e sem quem saiu da instituição |
| **Ativos em 7 e em 30 dias** | a última ação do aluno no curso, em qualquer uma das quatro fontes |
| **Conclusão por fase** | as fases concluídas em sequência (todas as missões da fase e das anteriores) |
| **Onde param** | a fase em que mais alunos pararam (a maior queda, em alunos, em relação à fase anterior) e, dentro dela, a missão que mais falta |
| **Por turma** | quantos alunos de cada turma concluíram cada fase |
| **A lista por aluno** | o nome, a fase atual e a última ação, de quem está parado há mais tempo para o mais recente |
| **Exportar CSV** | só os números do curso ou da turma: nem nome, nem e-mail |

| Papel (na demo, "Ver como") | O que recebe do servidor |
| :--- | :--- |
| Master da instituição | todos os cursos, com a lista por aluno |
| Tutor do curso | o curso dele, com a lista por aluno |
| Autora do curso | o curso dela, só com os números (a lista nem sai do servidor) |
| Aluno | a recusa (403) |

A instituição, os cursos e os alunos são fictícios, e os dados são gerados de novo a cada dia.

## Como funciona

```text
cases/                      os 19 casos das regras (os mesmos para o TypeScript e o PHP)
migrations/mysql/           as tabelas da demo, com as colunas e os índices das tabelas do produto
php/
├── Engagement.php          as regras, iguais às do TypeScript
├── Sources.php             as duas fontes: o MySQL (as consultas do produto) e a memória
├── Synthetic.php           os dados fictícios, determinísticos, com uma queda proposital em cada curso
└── Demo.php                o banco do labs ou a memória, o seed diário e a resposta por papel
public/api/engagement.php   GET ?role=&course=&cohort=: o painel já filtrado pelo papel
src/
├── Content/                os cursos e os textos (pt-BR e en-US)
├── Domain/                 TypeScript puro: as regras (Engagement.ts) e a porta
├── Infrastructure/         o adapter HTTP, que confere a resposta
└── Presentation/           a tela em React e o CSV
```

| Técnica | Por quê |
| :--- | :--- |
| **A parada em alunos, não em percentual** | Na primeira versão, a fase com a maior queda relativa vencia: a última fase, a que poucos chegam, virava a parada quando um aluno de três não terminava. Contar quantos alunos param em cada fase aponta onde a turma realmente trava, e o percentual aparece junto. |
| **Uma subconsulta por fonte, a partir da matrícula** | A última ação sai de quatro tabelas. Partindo das matrículas do curso, cada subconsulta usa o índice que já existe e começa no aluno (`user_id` ou `sender_id`). Nenhum índice novo, nenhuma CTE nem window function (o MySQL da hospedagem é o 5.7). |
| **O servidor filtra** | O autor nunca recebe a lista por aluno; a tela só mostra o que chegou. O adapter também recusa a lista com qualquer campo além do nome, da fase e da data, e a lista na resposta de quem só vê os números. |
| **A página não roda DDL** | No labs, o usuário das páginas só lê e grava linhas. As tabelas vêm da migration, aplicada pelo admin do banco antes do deploy; a página só apaga e grava os dados fictícios, uma vez por dia (umas 900 linhas). Sem as tabelas, a API responde 503. |
| **CSV sem fórmula** | Separado por ponto e vírgula (como o Excel em português abre), com o BOM para os acentos. O texto que começa com `=`, `+`, `-` ou `@` ganha o apóstrofo, contra a injeção de fórmula. |
| **As mesmas regras nos dois lados** | O painel é calculado no servidor; o TypeScript tem as mesmas regras para a tela e para o produto. Os 19 casos rodam nos dois. |

### Testes

- **`yarn test` (Vitest):** os 19 casos; a tela (a parada destacada pelo texto, o autor sem a lista, o aluno recusado, o filtro por turma, o CSV sem nome e o L que não troca o idioma na busca); e o adapter (o pedido, os erros e as respostas fora do formato).
- **`php scripts/verify.php`:**
  - sem banco: os 19 casos, os dados sintéticos (a queda proposital, a ação fora das missões contando como ativo, a equipe e quem saiu de fora) e a resposta de cada papel;
  - com o MySQL (`ENGAGE_MYSQL_*`; no CI, o **5.7** da hospedagem): a migration idempotente, as consultas dando o mesmo painel que a memória em cada curso e turma, o `EXPLAIN` pelos índices, **2.000 alunos num curso de 30 missões em menos de 300 ms** e o endpoint de verdade (`php -S`).
- **`yarn e2e` (Chrome headless, com a API de verdade):** o teclado (as setas no papel, o seletor da turma, a busca, o L e o Enter no CSV), o clique, o toque e um celular de 390 px.

## Como rodar

```bash
yarn install --frozen-lockfile
yarn verify          # lint + tsc + Vitest + verify.php (sem banco) + e2e
php -S 127.0.0.1:8080 -t public & yarn dev   # a demo em http://localhost:5173, com os dados na memória

# com o MySQL 5.7, como no CI
docker run -d --rm --name engage-mysql -e MYSQL_ROOT_PASSWORD=rootpw -e MYSQL_DATABASE=engage \
  -e MYSQL_USER=engage -e MYSQL_PASSWORD=engagepw -p 127.0.0.1:13306:3306 mysql:5.7
export ENGAGE_MYSQL_HOST=127.0.0.1 ENGAGE_MYSQL_PORT=13306 ENGAGE_MYSQL_DB=engage ENGAGE_MYSQL_USER=engage ENGAGE_MYSQL_PASS=engagepw
php scripts/verify.php
docker stop engage-mysql
```

Roadmap: US80 do PMLife.

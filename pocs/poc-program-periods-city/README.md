# PoC: o programa, com os períodos, as disciplinas e a cidade gerada do documento

## O que esta PoC mostra

O curso de hoje vira a **disciplina**, que continua sendo vendida sozinha. O **programa** é um documento novo: a graduação, a formação técnica, a trilha ou o edital, com as disciplinas organizadas em períodos.

| No documento do programa | O que quer dizer |
| :--- | :--- |
| **As disciplinas** | os cursos que já existem, cada um com a carga horária (e, se o autor quiser, a de cada fase, que tem de somar a da disciplina) |
| **Os períodos** | o 1º, o 2º, o 3º…: cada um com as disciplinas obrigatórias, as optativas e quantas optativas o aluno precisa concluir |
| **Os pré-requisitos** | a disciplina ➔ as que o aluno conclui antes; sempre de um período anterior, nunca em círculo |
| **A regra de matrícula** | livre, por aprovação ou por código, a mesma das matrículas de hoje |

| Para o aluno | Como funciona |
| :--- | :--- |
| **A cidade do programa** | sai do documento: um bairro por período, um prédio por disciplina (a optativa menor e mais clara, a altura pela carga horária). O autor não desenha nada |
| **A matrícula no programa** | libera todas as disciplinas dele. Sem ela, o servidor recusa as missões |
| **O pré-requisito** | o prédio mostra o cadeado e o motivo, e o **servidor** recusa a missão, com a lista do que falta |
| **As optativas** | valem as concluídas, até o mínimo do período, sem escolha prévia |
| **O aproveitamento** | a disciplina feita antes, como curso livre, conta para o programa |
| **Os certificados** | cada disciplina tem o dela; o do programa sai quando o aluno conclui as obrigatórias e o mínimo de optativas, com as horas e a lista das disciplinas, **uma vez só** |

A escola, o programa e os alunos são fictícios. Na demo pública, tudo fica na sessão do navegador.

## Como funciona

```text
cases/                      os 26 casos (o validador e a situação do aluno), os mesmos para o TypeScript e o PHP
migrations/mysql/           as tabelas da matrícula, das missões e dos certificados (MySQL 5.7)
php/
├── Program.php             o validador, as horas mínimas e a situação do aluno, iguais aos do TypeScript
├── ProgramService.php      a matrícula, a missão recusada, os certificados; o MySQL e a sessão (a demo pública)
└── Demo.php                o conteúdo da escola, os dois alunos do "Ver como", o banco do CI e a migration
public/api/program.php      GET ?as=bia|caio: a situação; POST {action: enroll|mission|reset}
src/
├── Content/                o programa da escola, as missões e os textos (pt-BR e en-US)
├── Domain/                 TypeScript puro: o programa (Program.ts), a cidade (City.ts) e a porta
├── Infrastructure/         o adapter HTTP, que confere a resposta
└── Presentation/           a tela em React e a cena 3D (React Three Fiber, carregada sob demanda)
```

| Técnica | Por quê |
| :--- | :--- |
| **O documento, não tabelas** | O programa é mais um tipo de documento, com as versões e os rascunhos que o curso já tem. Mudar um período é publicar uma versão nova, sem migration. |
| **O pré-requisito sempre de um período anterior** | Assim, o aluno nunca fica travado dentro do mesmo período, e a cidade lê na ordem dos bairros. O círculo é apontado em cada ligação, para o autor ver onde está. |
| **A trava no servidor** | A tela mostra o cadeado com as mesmas regras, mas quem decide é o servidor: a missão da disciplina travada volta 403, com o que falta. |
| **O certificado pela chave única** | O aluno, o tipo (disciplina ou programa) e o assunto formam uma chave única. Dois pedidos ao mesmo tempo gravam um só, e os dois leem o mesmo código de verificação. |
| **A cidade calculada** | O layout é uma função pura do documento. Um período a mais vira um bairro a mais, e a cena 3D e o mapa em lista leem o mesmo layout. |
| **O mapa em lista** | A cidade inteira também é uma lista de botões por bairro, com o tabindex itinerante: as setas andam pelos prédios, o leitor de tela lê o estado e o motivo, e a cena 3D acompanha a seleção. |

### Testes

- **`yarn test` (Vitest):** os 26 casos; a cidade (um bairro por período, os prédios dentro do bairro e sem sobreposição, a optativa menor, a navegação pelas setas); o adapter (o pedido, os erros e as respostas fora do formato); e a tela (o teclado no mapa, a recusa do servidor, o certificado, a matrícula da Bia e o certificado do programa).
- **`php scripts/verify.php`:**
  - sem banco: os 26 casos; o caminho inteiro do aluno na sessão (as três regras de matrícula, a missão recusada, os certificados sem duplicar) e o endpoint de verdade (`php -S`), com o cookie da sessão;
  - com o MySQL (`PROGRAM_MYSQL_*`; no CI, o **5.7** da hospedagem): a migration idempotente, o mesmo caminho no banco, o certificado único com dois pedidos em duas conexões e o `EXPLAIN` pela chave que começa no aluno.
- **`yarn e2e` (Chrome headless, com a API de verdade):** a cena 3D no WebGL, o teclado (as setas, o E, a recusa, o Esc e a Lógica concluída), o clique (a matrícula da Bia e o idioma), o toque e um celular de 390 px.

## Como rodar

```bash
yarn install --frozen-lockfile
yarn verify          # lint + tsc + Vitest + verify.php (sem banco) + e2e
php -S 127.0.0.1:8080 -t public & yarn dev   # a demo em http://localhost:5173

# com o MySQL 5.7, como no CI
docker run -d --rm --name program-mysql -e MYSQL_ROOT_PASSWORD=rootpw -e MYSQL_DATABASE=engage \
  -e MYSQL_USER=engage -e MYSQL_PASSWORD=engagepw -p 127.0.0.1:13306:3306 mysql:5.7
export PROGRAM_MYSQL_HOST=127.0.0.1 PROGRAM_MYSQL_PORT=13306 PROGRAM_MYSQL_DB=engage PROGRAM_MYSQL_USER=engage PROGRAM_MYSQL_PASS=engagepw
php scripts/verify.php
docker stop program-mysql
```

Roadmap: US73 do PMLife.

# PoC: o simulado avançado, com o tempo no servidor e os sinais de integridade

## O que esta PoC mostra

O simulado é a prova como na prova real, por cima do quiz que a plataforma já corrige no servidor:

| Na prova | Como funciona |
| :--- | :--- |
| **Uma questão por tela** | o mapa de questões numa lista de botões, com o estado de cada uma lido pelo leitor de tela (respondida, sem resposta, fechada, marcada como dúvida, atual) |
| **O tempo total e o tempo da questão** | contados no servidor; o aparelho só mostra. Quando o tempo da questão acaba, vale a resposta marcada até ali, a questão fecha e a tela avança. Quando o tempo total acaba, a prova é enviada sozinha com as respostas guardadas |
| **A pausa** | opcional, com o limite de pausas e de minutos parados; o relógio da prova e o da questão congelam |
| **Voltar e mudar a resposta** | cada um pode ser desligado no simulado: sem a volta, sair de uma questão a fecha |
| **A marcação de dúvida e o riscador** | a dúvida fica no servidor (vale na troca de aparelho); o riscador fica na tela |
| **O modo prova ou o modo estudo** | no modo prova, nada antes do envio, e depois a nota e a justificativa, sem a resposta certa; no modo estudo, o certo ou errado, a resposta certa e a justificativa logo depois de cada questão, que trava |
| **As salas para revisar** | cada questão pode apontar a fase e o prédio que ensinam o assunto; as erradas viram a lista de salas, sem repetir, e "Ir para" leva à sala |
| **A cópia do enunciado** | o bloqueio é opcional e vem desligado; na demo, só o relâmpago bloqueia |

### Os sinais de integridade

O professor vê, por tentativa, os sinais em texto: "saiu da aba 3 vezes", "trocou de aparelho 1 vezes", "1 respostas depois do tempo", "1 IPs diferentes a mais". São **indícios para conversar com o aluno, não prova de fraude**: nenhum muda a nota nem bloqueia a prova, e a tela não dá veredito.

| Sinal | De onde vem |
| :--- | :--- |
| Saídas da aba | o `visibilitychange`, contado na tela e mandado junto com o próximo pedido |
| Trocas de aparelho | a sessão única: o aparelho novo assume a prova, e o antigo mostra "A prova continua em outro aparelho", com "Continuar aqui" |
| Respostas depois do tempo | a resposta que chega depois do prazo é recusada (`QUESTION_TIME_UP` ou `EXAM_TIME_UP`), e vale a última guardada |
| IPs diferentes | só o hash do IP, até 5 por tentativa; o IP em si nunca é guardado |

## Como funciona

```text
cases/                      os 32 casos das regras (os mesmos para o TypeScript e o PHP)
migrations/mysql/           as tabelas da tentativa e das respostas (MySQL 5.7)
php/
├── Exam.php                as regras, iguais às do TypeScript
├── ExamService.php         abrir, agir (com a nova tentativa em caso de conflito), a visão sem o gabarito e a lista do professor
├── Stores.php              o MySQL (o UPDATE condicional pela versão) e a sessão do navegador (a demo pública)
├── Demo.php                o banco de questões, os hashes, o banco do CI e os três alunos fictícios do professor
└── exams.json              as questões com o gabarito: só no servidor (403 na web)
public/api/exam.php         GET: os simulados e a lista do professor; POST: start, view, takeover, goTo, answer, mark, pause, resume, submit, reset
src/
├── Content/                a cidade (as salas) e os textos (pt-BR e en-US)
├── Domain/                 TypeScript puro: as regras (Exam.ts) e a porta
├── Infrastructure/         o adapter HTTP, que recusa o gabarito no modo prova
└── Presentation/           a tela em React: a prova, o resultado, a cidade e o professor
```

| Técnica | Por quê |
| :--- | :--- |
| **O tempo é do servidor** | A tentativa guarda o início, o tempo de pausa e quando a questão atual abriu. Cada pedido primeiro "normaliza" a tentativa no relógio do servidor: retoma a pausa longa demais, fecha a questão sem tempo e avança, e envia a prova sem tempo. O aparelho só desconta os segundos entre dois pedidos para mostrar, e quando um relógio chega a zero pede a visão nova. |
| **2 segundos de folga** | A resposta clicada no último segundo pode chegar um pouco depois. O servidor confere o prazo 2 segundos antes de agora; depois disso, a resposta é recusada e conta como atrasada. |
| **A versão na tentativa** | Cada gravação é um `UPDATE ... WHERE id = ? AND version = ?`. Se outro pedido gravou antes (a segunda aba, o envio automático), o `UPDATE` não pega linha nenhuma, e o servidor relê e refaz, até 3 vezes. Assim a troca de aparelho conta uma vez e o envio automático acontece uma vez só. |
| **O gabarito não sai do servidor** | A visão leva as questões embaralhadas pela semente, sem a resposta certa nem a justificativa; no modo estudo, só as das questões já respondidas. O adapter da tela também recusa a resposta com o gabarito no modo prova. |
| **A demo pública não usa banco** | No labs, a demo guarda as tentativas na sessão do navegador (as últimas 20); o banco de verdade, o MySQL 5.7, é provado no CI. |
| **As mesmas regras nos dois lados** | As regras rodam no servidor; o TypeScript tem as mesmas para a tela e para os testes. Os 32 casos rodam nos dois. |

### Testes

- **`yarn test` (Vitest):** os 32 casos; a tela com um servidor falso que usa as mesmas regras (o teclado, o tempo da questão que avança e é anunciado, o aviso de outro aparelho, a saída da aba guardada até a prova voltar, o modo estudo, a confirmação do envio, as salas, o professor e o idioma); e o adapter (o pedido, as recusas e o gabarito recusado no modo prova).
- **`php scripts/verify.php`:**
  - sem banco: os 32 casos e o serviço com a sessão e um relógio falso (a ordem pela semente, a troca de aparelho, o envio automático, as salas e o modo estudo);
  - com o MySQL (`EXAM_MYSQL_*`; no CI, o **5.7** da hospedagem): a migration idempotente, a tentativa que volta igual do banco, o IP só em hash, a corrida de dois pedidos (a troca contada uma vez e o envio automático uma vez só), o `EXPLAIN` pelos índices e **a resposta gravada em 2 ms na mediana com 200 alunos no banco** (o limite do teste é 100 ms);
  - o endpoint de verdade (`php -S`): o GET, o POST sem o gabarito e com `no-store`.
- **`yarn e2e` (Chrome headless, com a API de verdade):** a prova só pelo teclado (o Tab e o Espaço, o N, o F, o X e o P), nenhuma resposta da API com o gabarito antes do envio, a segunda aba que assume, os sinais na tela do professor, o tempo do relâmpago que acaba, o modo estudo pelo clique, o toque e um celular de 390 px.

## Como rodar

```bash
yarn install --frozen-lockfile
yarn verify          # lint + tsc + Vitest + verify.php (sem banco) + e2e
php -S 127.0.0.1:8080 -t public & yarn dev   # a demo em http://localhost:5173

# com o MySQL 5.7, como no CI
docker run -d --rm --name exam-mysql -e MYSQL_ROOT_PASSWORD=rootpw -e MYSQL_DATABASE=engage \
  -e MYSQL_USER=engage -e MYSQL_PASSWORD=engagepw -p 127.0.0.1:13306:3306 mysql:5.7
export EXAM_MYSQL_HOST=127.0.0.1 EXAM_MYSQL_PORT=13306 EXAM_MYSQL_DB=engage EXAM_MYSQL_USER=engage EXAM_MYSQL_PASS=engagepw
php scripts/verify.php
docker stop exam-mysql
```

Roadmap: US99 do PMLife.

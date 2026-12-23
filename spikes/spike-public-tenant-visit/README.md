# Spike: a visita pública à sede de outra instituição (US119)

## A pergunta

A sede do PMLife ganha um prédio com as instituições clientes que aceitaram aparecer. O visitante escolhe uma e visita o campus 3D dela com o próprio avatar, sem conta e sem matrícula.

Até aqui, a regra do PMLife é que **a instituição vem só da sessão**: nenhum endpoint lê os documentos de outra instituição. A visita abre a primeira exceção, então o spike responde, antes do produto:

- dá para ler **só o que está publicado** por uma instituição que não é a da sessão, sem tocar no banco de quem não é pública?
- a resposta **não revela** se uma instituição existe quando ela não é pública?
- nada de **dado pessoal** (pessoas, progresso, rascunhos) sai pela visita?
- quanto custa, numa hospedagem compartilhada com **25 conexões MySQL** e sem Redis?

Tudo em PHP 8.2 sem framework e MySQL, com um banco por instituição (como na US47). As instituições são inventadas (Aurora, Boreal, Celeste, Delta, Eco e mais 195 escolas numeradas).

## A resposta

| Peça | Como ficou |
| :--- | :--- |
| A marcação | A coluna `public_listed TINYINT(1) NOT NULL DEFAULT 0` no cadastro das instituições, com um `ALTER` simples (nada do MySQL 8). Só o master da própria instituição ou o master da plataforma mudam a opção, e cada mudança vai para a auditoria (`institution.public_listed`, com quem mudou, o papel e o valor). Marcar de novo o que já está marcado não grava nada. |
| A lista | Só `{slug, name}` das instituições públicas, **ativas e com o banco ligado**, por nome. Nem o id, nem contagens, nem o estado. |
| O resolver da visita | O único caminho até o banco de outra instituição. Ele lê o cadastro, confere a marcação e só então devolve o banco. A que não existe, a não pública, a desativada e a sem banco dão o mesmo `null`. |
| O que a visita lê | Só os documentos publicados, na última versão: a sede (ou a padrão da plataforma, se a instituição nunca publicou a dela), os cursos próprios e os vinculados, na versão adotada e com a camada da instituição, como os alunos dela veem. Nenhuma consulta lê os rascunhos, as pessoas, as turmas ou o progresso. |
| O 404 | `{"status":"error","error":{"code":"NOT_FOUND"}}`, **igual byte a byte** para a instituição que não existe, a não pública, a desativada, a sem banco, o slug forjado, o curso de outra instituição, o curso só em rascunho e a rota desconhecida. Vai com `Cache-Control: no-store`. |
| O cache | Cada resposta de sucesso vai com `ETag` e `Cache-Control: public, max-age=60`. O `If-None-Match` igual recebe `304` sem corpo. A instituição desmarcada sai da lista em até 1 minuto. |
| O limite | Um teto de pedidos por minuto por IP (o teste usa 5; a sugestão para a Etapa 2 é 120), na própria tabela do banco da plataforma (`INSERT … ON DUPLICATE KEY UPDATE`, que o 5.7 tem). O IP **nunca é gravado**: o balde é o SHA-256 do IP com o sal do ambiente. A primeira batida de cada janela apaga as janelas velhas do mesmo balde, então a tabela não cresce sem Cron. |

## As provas (`php scripts/verify.php`)

São 26 verificações, todas verdes no MySQL 8.4 (o do CI do labs):
- **a lista:** só a Aurora e a Celeste; a Boreal (não pública), a Delta (desativada) e a Eco (sem banco) ficam de fora;
- **a leitura:** a sede da Aurora vem na versão 2 (a última publicada), e a Celeste, que nunca publicou, mostra a sede padrão. O curso vinculado vem na v1 adotada, mesmo com a v2 na plataforma, e com o título da camada da Aurora. O curso só em rascunho não aparece;
- **o 404 igual:** seis casos em três rotas, todos byte a byte iguais. **Nenhum SQL desses pedidos cita o banco de uma instituição**: a anotação da conexão (`CountingPdo`) prova que só o cadastro da plataforma é lido. Os quatro 404 de quem tem cadastro mandam **os mesmos 3 SQL** (o limite e uma leitura do cadastro), então o trabalho e o tempo são iguais;
- **nenhum dado pessoal:** a busca em todas as respostas não acha nenhum dos 12 e-mails e 12 nomes das tabelas de pessoas (nem um `@`), nem o progresso, os rascunhos ou os documentos da Boreal e da Delta;
- **a marcação:** o aluno e o master de outra instituição recebem 403, sem nada na auditoria. O master da Boreal marca, e ela entra na lista e passa a ser visitada no pedido seguinte. Desmarcada pelo master da plataforma, sai da lista e volta ao 404, e a auditoria guarda quem mudou;
- **o cache:** o `304` sem corpo com o mesmo ETag, e o `200` com o ETag novo depois de uma versão nova;
- **o limite:** o 6º pedido do mesmo IP (com o limite de 5 no teste) recebe `429` com `Retry-After: 60`. Outro IP passa, a janela seguinte libera, e nenhum IP aparece na tabela.

## As medidas

MySQL 8.4 local, uma conexão, média de 200 pedidos do PHP direto ao banco (sem o Apache):

| Pedido | Média | p95 | Resposta |
| :--- | :--- | :--- | :--- |
| lista (50 instituições, 2 públicas) | 13,2 ms | 28,1 ms | 0,1 KB |
| sede da Aurora | 11,3 ms | 20,7 ms | 0,2 KB |
| cursos da Aurora | 10,8 ms | 16,6 ms | 0,4 KB |
| curso grande (6 fases, 48 salas) | 10,1 ms | 13,7 ms | 67,7 KB (14,8 KB em gzip) |
| o mesmo curso com If-None-Match | 10,0 ms | 16,1 ms | 0 (304) |
| 404: não existe | 7,5 ms | 10,9 ms | 0,1 KB |
| 404: não pública | 8,9 ms | 15,3 ms | 0,1 KB |
| lista (200 instituições, 17 públicas) | 9,5 ms | 28,2 ms | 0,7 KB |
| **só o limite por IP** (o INSERT e a leitura) | **9,8 ms** | 19,1 ms | — |

**Achados:**
- **O limite por IP é quase todo o custo.** Ele grava uma linha (um commit) a cada pedido, enquanto as leituras levam cerca de 1 ms. Na hospedagem, isso é uma escrita por visita. Recomendo manter o limite, porque a lista e o 404 são públicos e um robô poderia varrer os slugs, mas **medir na homolog** antes de decidir se ele conta todos os pedidos ou só os que passam do cache do navegador.
- **O 304 economiza o documento inteiro:** 67,7 KB do curso a cada visita repetida dentro do mesmo ETag. O curso da vitrine do PMLife tem 64 KB de JSON (17 KB em gzip).
- **A lista cresce bem:** com 200 instituições no cadastro, a consulta usa o índice novo (`public_listed, active, db_state`) e leva o mesmo tempo.
- **Uma conexão por pedido:** o resolver e os documentos usam a conexão do pedido, com as tabelas qualificadas (`spv_t001`.`course_documents`), como na US47. A visita não abre uma segunda conexão, e a cota de 25 conexões continua a mesma.
- **O 5.7:** o spike não usa nada do MySQL 8 (sem CTE, sem window functions, sem `CHECK`). O CI do labs roda o 8.4; a prova no 5.7 é o CI do PMLife, que roda o `mysql:5.7` na Etapa 2.

## O que a visita mostra (as regras para a Etapa 2)

- **O prédio das instituições:** só aparece na sede do PMLife quando a lista tem alguém. As instituições aparecem num menu numerado, pelos números e pelas setas, como os Portais.
- **A visita:** a sede, as cidades e as salas publicadas da instituição, com o aviso de quem é o campus. A tecla **V** volta à sede do PMLife. O aluno com conta visita do mesmo jeito, sem sair da conta.
- **A biblioteca continua fechada** (decisão do Pablo): a placa de imagem mostra só a moldura com o texto alternativo, e o quiz, o PDF, os flashcards e o exercício de código dizem "Entre na instituição para usar".
- **Sem presença, chat, mural ou progresso no servidor:** a visita é como a do visitante sem conta.

## Rodar

Veja o campo `run` do `labs.json`. O script apaga e recria os bancos `spv_*` do servidor informado: use um MySQL de teste.

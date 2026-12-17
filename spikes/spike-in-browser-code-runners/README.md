# Spike: editor de código no navegador (US72)

## A pergunta

O aluno dos cursos técnicos precisa praticar: escrever código e ver o resultado. Dá para fazer isso **dentro do campus**, sem instalar nada, **sem mandar o código do aluno a servidor nenhum** e **a custo zero**? Para responder, o spike mede três coisas:
- o peso de cada linguagem e o tempo da primeira execução;
- se um laço infinito trava a página;
- o que o deploy por FTPS precisa subir.

Serviços como o OneCompiler (proprietário, sem termos para o embed, envia o código a terceiros) e o Judge0 (cerca de 50 execuções por dia grátis, com chave, ou Docker/VPS) foram recusados antes do spike.

## A resposta: tudo roda no aparelho

| Linguagem | Onde roda | Peso (gzip) | Quando baixa |
| :--- | :--- | :--- | :--- |
| **JavaScript** | num **worker** dentro de um **iframe `sandbox="allow-scripts"`** (origem opaca) | nada a mais | — |
| **SQL** | no **SQLite WASM** (o mesmo do progresso do aluno), num worker, com um **banco novo em memória** a cada execução | 457 KB (worker 63 KB + wasm 394 KB) | na 1ª execução de SQL |
| **Python** | no **Pyodide 314.0.8** (MPL-2.0), num worker, hospedado no próprio site em `assets/pyodide-<versão>/` | **6,1 MB** (12,9 MB sem compressão) | só depois que o aluno **confirma** |

O editor é o **CodeMirror 6** (MIT), sem o `basicSetup`, só com o necessário. A tela e o editor ficam num chunk que só vem quando um exercício é aberto, e o realce de cada linguagem fica num chunk à parte:

| Parte | Peso (gzip) |
| :--- | :--- |
| Bundle inicial (React, a sala e o painel) | 72 KB |
| Editor e tela do exercício (sob demanda) | 108 KB |
| Realce do JavaScript / do Python / do SQL | 33 KB / 18 KB / 6 KB |

### Tempos medidos no Chrome headless (o e2e imprime a cada execução)

| | 1ª execução (com o carregamento) | Execuções seguintes |
| :--- | :--- | :--- |
| JavaScript | instantânea (só o iframe) | instantânea |
| SQL | 230 a 530 ms | 20 a 40 ms |
| Python | 3,6 a 5,7 s | 20 a 40 ms |

Depois de recarregar a página, o Python não baixa de novo (o navegador guarda os arquivos), mas leva de 3 a 5 s para compilar o WASM e iniciar. Por isso, o runner fica vivo enquanto a página está aberta. Nos aparelhos da US56, o tempo do Python no celular é o número que você lê no quadro "O que já foi baixado" da demo.

## As duas provas do Gherkin

```gherkin
Cenário: SQL roda no aparelho
  Dado um exercício de SQL com uma tabela de exemplo
  Quando o aluno rodar um SELECT
  Então o resultado deve aparecer sem pedido ao servidor
```
O e2e registra **todo pedido que chega ao servidor**, até os que saem dos workers e que a página não enxerga:
- na 1ª execução, só chegam `GET /assets/sql.worker-<hash>.js` e `GET /assets/sqlite3-<hash>.wasm`, que são arquivos estáticos, com hash;
- na 2ª execução, não chega nenhum pedido;
- o código do aluno nunca sai do navegador.

```gherkin
Cenário: Laço infinito não trava o campus
  Dado um código JavaScript com laço infinito
  Quando o aluno rodar
  Então a execução deve parar no limite de tempo
```
O `while (true) {}` para em 3 s. Enquanto ele roda, o e2e conta os quadros que a página desenha: **cerca de 90 em 1,5 s**, o que mostra que a página não travou. A mesma prova vale para a CTE recursiva infinita do SQL (3 s) e para o `while True: pass` do Python (5 s).

## Como funciona

- **O limite de tempo para até laço infinito, porque o código nunca roda na thread da página:**
  - **JavaScript:** um iframe novo a cada execução, com `sandbox="allow-scripts"` e sem `allow-same-origin`. Dentro dele, um worker criado por `blob:` roda o código. Quando o tempo acaba, o iframe sai da página e leva o worker junto.
  - **SQL e Python:** o worker recebe `terminate()`, e a próxima execução carrega o runner de novo (`WorkerSession`).
  - **Por que não o `SharedArrayBuffer` do Pyodide:** ele interromperia o Python sem recarregar, mas exige COOP/COEP, e isso quebraria os embeds do YouTube e dos outros players.
- **O código do aluno fica isolado:** no JavaScript, `self.origin` é `"null"`, e não há `document` nem `localStorage` (o e2e confere). No SQL, o banco é sempre novo e em memória, criado pelo `setup` do exercício, e o banco local do aluno nunca é tocado. No Python, os globais são novos a cada execução, e o `input()` levanta erro.
- **A saída tem teto** (64 KB de texto e 1000 linhas de SQL): um `console.log` num laço não enche a memória.
- **A conferência é tolerante ao que não importa:**
  - fim de linha do Windows, espaço no fim das linhas e linhas em branco no fim;
  - no SQL, as maiúsculas nos nomes das colunas e `1` × `1.0`;
  - a ordem das linhas só conta se o autor pedir (`ordered`).

  É **treino, sem XP**: a conferência roda no navegador e dá para burlar. Quem dá XP é o quiz da missão.
- **Decisões do Pablo (2026-12-17):**
  - a **solução** do autor (campo opcional) aparece **depois de 3 execuções erradas**, e também para quem já acertou;
  - o **Python avisa o tamanho e pede confirmação** no primeiro download do aparelho (a confirmação vale por versão do Pyodide);
  - o **código do aluno fica só no aparelho**, e "Recomeçar" volta ao código inicial.
- **O Pyodide fica fora do bundle.** Um plugin do Vite copia os 5 arquivos para `assets/pyodide-<versão>/`, e o worker importa o `pyodide.mjs` dessa pasta. A pasta fica sob `assets/`, onde o cache é imutável, e o nome muda a cada versão, seguindo a regra de cache do pmlife. O tamanho do aviso é calculado no build.
- **Tudo pelo teclado:**

| Tecla | O que faz |
| :--- | :--- |
| **Ctrl+Enter** | roda |
| **Tab** | indenta (dentro do editor) |
| **Esc** e depois **Tab** | saem do editor (o "tab focus mode" do CodeMirror) |
| **Esc** fora do editor | fecha a janela; o foco volta ao botão que a abriu |

No toque, o editor abre o teclado do celular e os botões fazem o resto.

```text
src/
├── Domain/          o exercício, a conferência da saída, as tentativas e o rascunho (TypeScript puro)
├── Application/     a porta CodeRunnerPort (uma estratégia por linguagem) e o caso de uso RunExercise
├── Infrastructure/
│   ├── WorkerSession.ts       carregar uma vez, rodar com limite, terminate() no estouro
│   ├── js/                    o iframe sandbox e o código do worker
│   ├── sql/                   o worker do SQLite e a coleta do resultado (o último comando com linhas)
│   └── python/                o worker do Pyodide e o traceback sem as linhas internas
├── Content/         os 3 exercícios fictícios e os textos (pt-BR e en-US)
└── Presentation/    a sala, o Modal, o editor (CodeMirror), a tela do exercício e os runners (composition root em di/)
scripts/e2e.mjs      a prova no Chrome headless
```

## Achados

1. **O rascunho se perdia ao fechar a janela rápido:**
   - **O defeito:** a gravação esperava 250 ms, e quem digitava e fechava logo perdia a última versão. O e2e achou o caso, porque a página seguinte abria com o código de antes, que era uma consulta infinita.
   - **A correção:** fechar a janela grava na hora.
2. **No editor, o Esc é do CodeMirror:** o Modal não fecha com o Esc dentro do editor, que serve para liberar o Tab. Fora do editor, o Esc fecha como sempre.
3. **O foco precisa da marca `data-autofocus` no editor:** na segunda abertura, com o chunk já em cache, o Modal tomava o foco do editor.
4. **O Pyodide 314 tem os nomes novos `pyodide.asm.mjs` e `PyodideAPI`.** Os 5 arquivos somam 12,9 MB e só sobem no FTPS quando a versão muda, porque o nome da pasta muda junto.

## O que fica para a Etapa 2 (no pmlife)

- **O tipo `code` no registro de ferramentas** (`tool-types.json`, US57):
  - os campos linguagem, código inicial, `setup`, saída esperada, `ordered`, `solution` e limite;
  - no chão ou na parede (US75);
  - os dois validadores (TS e PHP), os casos de conformidade e o editor do mundo.
- **A vitrine:** um exercício de cada linguagem e todas as variações, no mesmo PR.
- **O rascunho no SQLite local**, com uma migration local, só no aparelho.
- **O deploy:**
  - o `AddType application/wasm` no `.htaccess`, que o pmlife já tem desde o SQLite;
  - o smoke da pasta `assets/pyodide-<versão>/`.
- **A documentação:** ADR, backlog, PROGRESS_LOG, ESTRUTURA.md e o site público (pt e en).

## Rodar

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + 25 testes + e2e no Chrome headless
yarn dev      # demo em http://localhost:5173
```

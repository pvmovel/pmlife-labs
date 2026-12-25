# PoC: os nomes da instituição para o curso e a fase

## O que esta PoC mostra

Uma plataforma que atende a universidade, o preparatório de concursos e a empresa não pode chamar tudo de "curso" e "fase". Aqui cada instituição dá os seus nomes aos dois níveis, e os textos do aluno concordam em gênero e número.

| Modelo (tecla) | Curso | Fase | Um texto do aluno |
| :--- | :--- | :--- | :--- |
| **1** Padrão | curso | fase | Portal dos cursos · Fase concluída |
| **2** Universidade | disciplina | aula | Portal das disciplinas · Aula concluída |
| **3** Preparatório | matéria | bloco | Portal das matérias · Bloco concluído |
| **4** Corporativo | treinamento | módulo | Portal dos treinamentos · Módulo concluído |

| Na página | O que acontece |
| :--- | :--- |
| **1** a **4**, ou os botões | começa de um modelo: o editor recebe os nomes dele, e a amostra muda |
| **L**, ou o botão do idioma | troca a página e a amostra entre o português e o inglês |
| um nome mudado no editor | a amostra muda ao vivo, com a concordância do gênero escolhido |
| um nome apagado num idioma | o campo fica marcado, a lista mostra o código e o caminho, e a amostra fica com os últimos nomes válidos |
| os quatro nomes de um nível em branco | o nível volta ao nome padrão, sem problema |
| digitando num campo | os números e o **L** não trocam nada |

A amostra traz os 33 textos do aluno no produto que dizem curso ou fase: as metas, a ajuda, os Portais, as matrículas, as salas, a turma e a Secretaria. As instituições são inventadas.

## Como funciona

```text
cases/                      os 11 casos do validador (os mesmos para o TypeScript e o PHP)
src/
├── Content/
│   ├── Locales/            os textos da página e da amostra, com os marcadores, e os nomes padrão
│   └── models/             a sede padrão (sem o campo) e as três sedes de exemplo
├── Domain/                 TypeScript puro
│   ├── Labels.ts           o formato, o validador, os nomes resolvidos com o padrão e a troca dos marcadores
│   └── TenantLabelsPort.ts a porta: os nomes de um idioma
└── Presentation/
    ├── labels/             o adapter da porta (o documento da sede), o provider com o hook e o rascunho do editor
    ├── i18n/messages.ts    a busca do texto pela chave, com os nomes e os parâmetros
    ├── App.tsx             as teclas, o modelo, o idioma e os últimos nomes válidos
    ├── Preview.tsx         a amostra das telas do aluno
    └── Editor.tsx          o editor dos nomes, com os problemas ao vivo
```

| Técnica | Por quê |
| :--- | :--- |
| **Os nomes ficam no documento da sede** | O campo opcional `labels` tem, para cada nível, as chaves do singular e do plural nos textos do documento (em português e inglês, como todo texto) e o gênero em português. Sem o campo, ou sem um nível, valem os nomes padrão. |
| **O validador aponta o campo** | Os códigos e os caminhos seguem os validadores do produto: `LABEL_ROLE_UNKNOWN` para o nível que não pode ser renomeado (a área entra com o Programa), `FIELD_REQUIRED`, `FIELD_TYPE`, `FIELD_NOT_ALLOWED`, `LABEL_GENDER_INVALID`, `TEXT_KEY_MISSING` para o nome que falta num idioma e `LABEL_TOO_LONG` para o nome com mais de 24 caracteres, que não caberia nos títulos e nos botões. |
| **Marcadores que concordam** | `{@course}` e `{@courses}` dão o singular e o plural; `{@Course}` põe a primeira letra maiúscula; `{@course:do\|da}` escolhe a forma pelo gênero do nome. "Portal d{@courses:os\|as} {@courses}" dá "Portal dos cursos" ou "Portal das disciplinas". Em inglês, o texto evita o "a" antes do nome, porque "a" ou "an" depende do som. |
| **Quem pede o texto não muda** | As telas continuam pedindo a chave do texto. Um provider troca os marcadores pelos nomes que a porta devolve para o idioma ativo; no produto, ele fica por cima dos textos da sede que o campus já recebe. |
| **O padrão não muda nada** | Com os nomes padrão, os textos saem iguais aos de hoje no produto. Só cinco foram reescritos, porque o marcador não cabia na frase: três em inglês (o "a" antes do nome) e a frase das trilhas, nos dois idiomas, que misturava os gêneros. |
| **Os últimos nomes válidos** | Enquanto o rascunho tem problemas, a amostra fica com os últimos nomes sem problema, e um aviso diz isso. O produto nunca publica uma sede com problema. |

### Testes

**No Node** (`yarn test`):

- **o domínio:**
  - os 11 casos do validador, cobrindo todos os códigos;
  - os nomes resolvidos: os da sede, o padrão no nível que ela não define e o padrão quando falta um nome;
  - a troca dos marcadores: o singular, o plural, a maiúscula, o gênero, a forma vazia e o marcador desconhecido ou malformado, que fica como está;
- **a amostra:**
  - os 33 textos, nos 4 modelos e nos 2 idiomas: todo marcador bem formado, nenhum sobrando e, fora do padrão, nenhum "curso" ou "fase" escapando;
  - a concordância de cada modelo (o feminino da universidade, os gêneros misturados do preparatório e o masculino do corporativo);
  - o modelo padrão contra os textos de hoje do produto, palavra por palavra;
- **a tela:**
  - os números, o L e o clique;
  - o editor ao vivo, com o foco que continua no campo;
  - o problema no campo e na lista, e a amostra com os últimos nomes válidos;
  - os quatro nomes em branco;
  - "Começar de um modelo";
  - as teclas enquanto se digita.

**No Chrome headless** (`yarn e2e`), com o build de verdade:

- os quatro modelos e o idioma só pelo teclado;
- os nomes digitados no editor, com os números e o **L** que não valem no campo;
- o nome apagado, com o código, o caminho e a amostra parada nos últimos nomes válidos;
- "Começar de um modelo" pelo seletor e pelo Enter;
- o clique nos botões;
- num celular de 390 px: o toque, os botões de 44 px e nada passando da largura;
- nenhum erro e nenhuma requisição a outra origem.

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e
yarn dev      # demo em http://localhost:5173
```

## Limites e o que muda no produto

- **Só o curso e a fase.** São os dois níveis que existem hoje abaixo da sede. A área, o período e a disciplina entram com o Programa, e cada um ganha o seu marcador.
- **No produto:**
  - o documento da sede ganha o campo `labels`, validado no TypeScript e no PHP com os mesmos casos;
  - os textos do aluno que dizem curso ou fase ganham os marcadores, e um teste confere que todo marcador é conhecido;
  - o provider dos nomes fica por cima dos textos da sede, então as telas não mudam;
  - o editor da sede ganha os campos dos nomes e "Começar de um modelo", com as três sedes de exemplo;
  - o admin e o editor continuam dizendo "curso" e "fase".

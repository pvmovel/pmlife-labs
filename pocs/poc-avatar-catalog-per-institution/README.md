# PoC: personagens liberados pela instituição (US91)

## O que esta PoC mostra

A seção **"Avatares"** do admin da instituição. O catálogo da plataforma tem 44 personagens de 4 pacotes (os mesmos da [PoC da US65](../poc-r3f-lowpoly-avatar-selection)). Aqui o administrador escolhe quais os alunos dele podem usar:

| O administrador faz | O que acontece |
| :--- | :--- |
| abre a seção sem nunca ter salvo | todos os 44 liberados, com o padrão da plataforma (Female B) |
| marca ou desmarca um personagem | ele entra ou sai da lista; a caixa do pacote fica "meio marcada" |
| marca ou desmarca a caixa do pacote | todos os personagens do pacote entram ou saem de uma vez |
| tenta tirar o personagem padrão | a caixa dele fica travada: primeiro escolhe outro padrão |
| escolhe o padrão | só entre os liberados (o rádio dos outros fica desligado) |
| salva uma lista que tira alunos do personagem deles | a tela conta quem perde e pede confirmação |
| confirma | esses alunos aparecem com o padrão, **com as mesmas cores**, e recebem um aviso ao entrar até escolherem outro |

A turma da demo é fictícia: 6 alunos com escolhas salvas, inclusive uma que nunca escolheu e uma escolha quebrada (essas duas não recebem aviso, porque não havia personagem para perder).

## Decisões do Pablo

- **A seleção é por personagem**, com o atalho de marcar e desmarcar o pacote inteiro.
- **O master da instituição escolhe o padrão** entre os liberados. Sem escolha, vale o padrão da plataforma.
- **O aluno desliberado** passa para o padrão, com as mesmas cores, e recebe um aviso ao entrar até escolher outro.
- **A lista não pode ficar vazia**, e o padrão precisa estar entre os liberados.
- **O visitante e a vitrine** ficam com todos os personagens. Os NPCs não entram na lista.

## Como funciona

```text
src/
├── Domain/
│   ├── AvatarLook.ts           o catálogo e a escolha (como na US65); quem cai fora vai para o padrão DA INSTITUIÇÃO
│   └── InstitutionAvatars.ts   a lista: as regras, o atalho do pacote, quem perde o personagem e o aviso
├── Content/                    a turma fictícia e os textos (pt-BR e en-US)
└── Presentation/
    ├── avatarCatalog.ts        o catálogo e os arquivos com hash, lidos da pasta da US65
    ├── AvatarSection.tsx       a grade por pacote: caixas, rádio do padrão, Salvar
    ├── ConfirmDialog.tsx       a confirmação (o foco abre no Voltar; Esc volta)
    ├── Students.tsx            a turma simulada e o aviso de cada aluno
    ├── settingsStore.ts        o "servidor": confere as regras e grava no localStorage
    └── thumbnails/
        ├── ThumbnailRenderer.ts   o renderizador único (chunk sob demanda)
        └── useThumbnails.ts       uma miniatura por vez, com os números
```

### O que se grava

Uma linha por instituição: a lista dos personagens liberados (por id, `pacote:personagem`) e o padrão. **Sem a linha, vale o catálogo inteiro**: a instituição que nunca abriu a seção não muda nada. O pacote nunca é gravado, só os personagens. Assim um pacote que ganhar personagens novos no catálogo não libera nada sozinho.

As regras são as mesmas na tela e no servidor (`settingsProblems`):

| Código | Quando |
| :--- | :--- |
| `LIST_EMPTY` | a lista vazia |
| `MODEL_UNKNOWN` | um personagem (ou o padrão) que não existe no catálogo |
| `DEFAULT_NOT_ENABLED` | o padrão fora da lista |

A tela não chega a esses estados (o padrão não sai da lista, e o rádio só aceita os liberados). Mesmo assim, o servidor confere de novo. Os botões "O que o servidor recusa" mandam esses pedidos e mostram a recusa.

O aluno que tenta salvar um personagem fora da lista recebe `MODEL_NOT_ENABLED` (`lookProblems`). O que a cena desenha (`resolveLook`) nunca falha:
- o personagem tirado vira o padrão da instituição, com as mesmas cores;
- a escolha quebrada vira o padrão, sem cores.

### As miniaturas: um renderizador só

44 cenas 3D na mesma página estourariam o limite de contextos WebGL do navegador (o Chrome derruba o mais antigo depois de uns 16) e a memória do celular. Aqui há **um `WebGLRenderer`, num canvas fora da página**. Para cada personagem, ele:

1. carrega o GLB (Meshopt) e a paleta de 256 px do pacote (a de 512 não muda nada num quadrado de 128 px);
2. põe o personagem na pose de parado, de frente e um pouco de lado, todos com a mesma altura;
3. desenha e guarda a imagem em WebP (`toBlob`, com URL `blob:`);
4. descarta malhas, materiais e **a textura dos ossos**.

O three.js cria a textura dos ossos uma vez por esqueleto, no primeiro render, e ela não sai com a malha. O e2e achou esse vazamento: antes da correção, ficavam 54 texturas na GPU; depois, 10, só as paletas, que os personagens do mesmo pacote reaproveitam.

O three.js fica num chunk carregado só para as miniaturas: a grade e as regras abrem antes, com as iniciais no lugar da imagem.

### Os números (Chrome headless, WebGL por software)

| Medida | Valor |
| :--- | :--- |
| Bundle inicial (gzip) | 80,8 KB |
| Chunk do renderizador: three.js, GLTFLoader e Meshopt (gzip) | 158,8 KB |
| Contextos WebGL na página | 1 |
| As 44 miniaturas | 8,5 s; a primeira em 0,8 s (com o chunk); mediana de 174 ms por personagem |
| Baixado para desenhar | 4,1 MB (44 GLB + paletas), com hash e `immutable`: na segunda visita vem do cache |
| As 44 imagens prontas (WebP, 128 px) | 130,5 KB |
| Na GPU no fim | 0 malhas, 10 texturas (as paletas) |
| Memória JS da página | ~20 MB |

O WebGL por software é bem mais lento que uma GPU de verdade: num computador comum, as 44 saem em poucos segundos.

### Recomendação para o produto

As 44 imagens prontas pesam **130 KB**, contra os **4,1 MB** que o navegador baixa para desenhá-las. Por isso, o produto deve gerar as miniaturas **uma vez, no build**:
- o mesmo renderizador roda no Chrome headless do CI;
- cada imagem sai com hash no nome;
- o admin baixa só as imagens, e o aluno pode ganhar as mesmas imagens na janela "Meu avatar".

O renderizador no navegador, provado aqui, fica como reserva: um personagem novo sem miniatura ainda aparece desenhado na hora.

### Testes

**Vitest** (19 testes):
- as regras da lista: vazia, desconhecido, padrão fora, ordem e repetidos;
- o atalho do pacote, que nunca tira o padrão;
- o desliberado com as mesmas cores;
- a contagem de quem perde o personagem;
- o aviso, que só aparece para quem perdeu um personagem que existe;
- o catálogo da US65 com os arquivos com hash;
- a tela pelo teclado: o Espaço no pacote, as setas no padrão, o Enter que salva, a confirmação (o foco no Voltar, o Tab preso, o Esc que volta sem gravar), as recusas do servidor, o descartar e o apagar, e o inglês.

**No Chrome headless** (`yarn e2e`), com o build de verdade:
- as 44 miniaturas, de um contexto WebGL só, nenhuma em branco e todas diferentes;
- a GPU sem malhas no fim;
- o Tab até a caixa do pacote, o Espaço, o Enter, a confirmação e o aviso da aluna desliberada;
- as setas no padrão e a lista que volta ao recarregar;
- as recusas do servidor;
- o celular de 390 px: o toque e nada passando da largura;
- os arquivos com hash, nenhum erro e nenhum pedido para fora;
- os tamanhos dos scripts.

```bash
yarn install --frozen-lockfile
yarn verify   # fronteiras + tsc + testes + e2e
yarn dev      # demo em http://localhost:5173
```

## Limites

- **O "servidor" é o localStorage.** No produto:
  - a lista fica numa tabela da instituição (migration idempotente, MySQL 5.7);
  - a rota do admin tem CSRF e grava na auditoria, para o master da instituição e para o master da plataforma com a instituição em foco;
  - o `POST` do avatar do aluno recusa o personagem fora da lista.
- **A turma é fixa.** No produto, o Salvar pergunta ao servidor quantos alunos usam um personagem que sai da lista.
- **O aviso aparece na tabela.** No produto, ele aparece no campus, na entrada, até o aluno salvar outro personagem.
- **No produto, a janela "Meu avatar" e os colegas na praça** usam a lista e o padrão da instituição.

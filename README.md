# PMLife Labs 🧪 (Engine 3D & Frontend Showcase)

[![CI](https://github.com/pvmovel/pmlife-labs/actions/workflows/ci.yml/badge.svg)](https://github.com/pvmovel/pmlife-labs/actions/workflows/ci.yml) [![Deploy Labs](https://github.com/pvmovel/pmlife-labs/actions/workflows/deploy-labs.yml/badge.svg)](https://github.com/pvmovel/pmlife-labs/actions/workflows/deploy-labs.yml)

Repositório público de Pesquisa e Desenvolvimento (P&D) da plataforma PMLife: PoCs demonstráveis, spikes técnicos e benchmarks.

Cada item tem um `README.md` explicando o problema, a solução e como testar.

## 🗂️ Onde cada coisa fica

| Pasta | Para quê | Público | Prefixo |
| :--- | :--- | :--- | :--- |
| `pocs/` | **Prova de conceito** de uma rotina ou funcionalidade, algo **demonstrável** a cliente ou investidor (ex.: navegação 3D, diálogo com NPC, progressão de níveis) | negócio | `poc-` |
| `spikes/` | **Investigação técnica** com tempo limitado: testar uma tecnologia nova, comparar alternativas (lib A × lib B), validar uma técnica de arquitetura, segurança ou infra | engenharia | `spike-` |
| `benchmarks/` | **Medição** de desempenho, reproduzível e com números | engenharia | — |

Regra prática: se a pergunta é **"dá para o produto fazer isso?"**, é PoC. Se é **"qual tecnologia ou técnica usar, e ela funciona aqui?"**, é spike.

> Este repositório é **público**. PoCs usam dados fictícios e demonstram a rotina, não o produto: nada de currículo das trilhas, system prompts, base de conhecimento ou textos do ERP. Demonstração com conteúdo real é feita no homolog do produto.

## 🎯 PoCs

| PoC | Tema |
| :--- | :--- |
| [`pocs/poc-domain-driven-gamification-ts`](pocs/poc-domain-driven-gamification-ts) | Motor de gamificação para qualquer trilha: níveis derivados do XP por escada configurável, salto de vários níveis, missões idempotentes e reidratação |
| [`pocs/poc-r3f-data-driven-city`](pocs/poc-r3f-data-driven-city) | Motor 3D orientado a dados: uma cidade por trilha a partir de um JSON, validada no domínio, com sombras, fonte local e carregamento progressivo |
| [`pocs/poc-r3f-third-person-avatar`](pocs/poc-r3f-third-person-avatar) | Avatar em 3ª pessoa com WASD/setas, colisão com prédios e limites do mapa, câmera que persegue e alternância para a visão orbital |
| [`pocs/poc-r3f-proximity-interaction-hud`](pocs/poc-r3f-proximity-interaction-hud) | Aviso ao chegar perto de um prédio, atalhos I/E/H seguros na digitação, modais acessíveis e guia do aluno em Markdown sanitizado |
| [`pocs/poc-r3f-orbital-building-picking`](pocs/poc-r3f-orbital-building-picking) | Modo orbital: clicar ou tocar num prédio o seleciona, com Entrar e Informações por botão ou tecla; arrastar a câmera não seleciona |
| [`pocs/poc-r3f-touch-avatar-joystick`](pocs/poc-r3f-touch-avatar-joystick) | Joystick de toque para o avatar no celular: arrastar anda e gira, soltar para; um dedo só, zona morta e avatar parado com uma janela aberta |
| [`pocs/poc-admin-multitenant-panel`](pocs/poc-admin-multitenant-panel) | Painel de administração multi-instituição: cada papel (master da plataforma, master da instituição, autor, tutor) vê e faz só o que lhe cabe; tabelas com busca e paginação, formulário validado, confirmação, auditoria, tema escuro, celular e pt/en, sem biblioteca de componentes |
| [`pocs/poc-admin-campus-interior-editor`](pocs/poc-admin-campus-interior-editor) | Editor da cidade e dos interiores no admin: planta vista de cima com arrastar e teclado, estações e objetos de parede, a validação do domínio na hora, rascunho e publicação, isolamento entre instituições e pré-visualização 3D sob demanda |
| [`pocs/poc-admin-course-builder`](pocs/poc-admin-course-builder) | Criar um curso do zero pelo admin: o "Novo curso" a partir de um modelo mínimo válido, as abas do curso (título, atributos e escada de níveis), das fases (ordem, pré-requisitos e prédios) e das missões, os problemas na hora levando ao campo, rascunho, publicação e visão do aluno; só os masters criam |
| [`pocs/poc-r3f-building-interior-scene`](pocs/poc-r3f-building-interior-scene) | Sala 3D do prédio: interiores orientados a dados, missões como estações, entrada com escurecer e volta diante da porta, com o mesmo avatar e joystick |
| [`pocs/poc-r3f-wall-totem-youtube`](pocs/poc-r3f-wall-totem-youtube) | Totem de vídeo do YouTube na parede da sala 3D: E, toque ou clique abre o vídeo em tela cheia com a cena parada; o player youtube-nocookie avisa pronto ou erro por postMessage; o link colado vira só o ID, validado no domínio |
| [`pocs/poc-r3f-ai-npc-dialog`](pocs/poc-r3f-ai-npc-dialog) | NPCs 3D com conversa: aviso "E para conversar", memória curta de 3 trocas e lista branca de personas no servidor (`INVALID_PERSONA`) |
| [`pocs/poc-hud-keyboard-list-navigation`](pocs/poc-hud-keyboard-list-navigation) | Portais e Matrículas 100% pelo teclado: números 1 a 9 e 0, páginas de 10, setas, Enter, Home e End, no padrão listbox do WAI-ARIA; a fase bloqueada não abre e o avatar não anda atrás da janela |
| [`pocs/poc-r3f-active-goals-markers`](pocs/poc-r3f-active-goals-markers) | Objetivos ativos: o autor sugere metas ligadas a missões, o aluno fixa no HUD pela lista do teclado, e os prédios com missão pendente ganham um marcador 3D leve (um sprite); a meta cumprida é derivada do progresso, sem gravar nada em dobro |
| [`pocs/poc-hud-welcome-keyboard-only`](pocs/poc-hud-welcome-keyboard-only) | Boas-vindas do visitante e modo Avatar 100% teclado: uma lista única de atalhos alimenta o teclado, os botões do HUD, a boas-vindas e a ajuda; M troca o modo, C abre o Co-Pilot, T o chat; nada dispara enquanto se digita, e um teste barra a ação do HUD sem tecla |
| [`pocs/poc-quiz-runner-server-graded`](pocs/poc-quiz-runner-server-graded) | Quiz corrigido no servidor: o banco de questões e o gabarito só no MySQL, sorteio de 5 de 20 pela semente da tentativa, alternativas embaralhadas, 5 formatos (única, múltipla, verdadeiro ou falso com a justificativa, lacunas e ordenação), nota tudo ou nada, espera depois de reprovar e XP só na primeira aprovação, tudo pelo teclado |
| [`pocs/poc-quiz-elaborative-question`](pocs/poc-quiz-elaborative-question) | A resposta e o porquê: a questão em 2 etapas sobre o quiz corrigido no servidor, uma estratégia de correção a mais; o porquê aparece logo abaixo da resposta, sem perguntar ao servidor, e vale 1 só com as duas certas (ou meio ponto, se o autor quiser), com a nota em meios pontos inteiros; 100% pelo teclado |
| [`pocs/poc-r3f-floor-or-wall-totems`](pocs/poc-r3f-floor-or-wall-totems) | Objetos da sala no chão ou na parede: o totem de vídeo e o quadro (no chão, placa de aviso), até 5 quadros por parede, o corredor da porta e a passagem livre até cada mesa por busca em largura, na sala nova de 18 m com a porta perto do canto; os documentos de antes ficam iguais |
| [`pocs/poc-r3f-image-sign-action`](pocs/poc-r3f-image-sign-action) | Placa de imagem com ação: a marca da instituição na parede ou no chão, que abre um arquivo da biblioteca ou o site (depois de um aviso com o domínio), só pelo teclado; a imagem por link baixada pelo PHP com travas contra SSRF (IP fixado, cada redirecionamento conferido, corte em 5 MB) e regravada pelo GD (sem EXIF, até 1024 px), com a cota atômica |
| [`pocs/poc-r3f-wall-board-sizes`](pocs/poc-r3f-wall-board-sizes) | Tamanho dos quadros na parede: pequeno, médio ou grande numa conta de 15 partes por parede (cabem 5, 3 ou 1, e os tamanhos se misturam), o médio e o grande em 16:9 e a parede da sala que cresce até caber o mais alto; os documentos de antes, sem o tamanho, ficam iguais. Complemento: a placa de imagem sem deformar, a altura da placa e a das paredes escolhidas (3 a 12 m) e a câmera do avatar que mostra a parede inteira |
| [`pocs/poc-r3f-city-blocks-streets`](pocs/poc-r3f-city-blocks-streets) | Cidade em quadras: o avatar com 60% do tamanho sem mudar o mapa, ruas em grade (até 5×5) com os prédios nas quadras e o traçado radial (um prédio central e uma rua até cada prédio), todas numa malha só (2 draw calls com 6 ou com 10 ruas); o prédio sobre a rua é recusado, apontando o prédio, e a cidade sem o campo `streets` fica igual |
| [`pocs/poc-r3f-city-terrain-textures`](pocs/poc-r3f-city-terrain-textures) | Cidade com textura: toda cidade publicada sem o campo `surfaces` abre no padrão do catálogo (grama, asfalto, calçada de concreto e a fachada tingida pela cor do prédio), sem migration; o autor troca a textura da cidade, de uma quadra ou de um prédio, e a textura fora do catálogo é recusada; 15 fachadas (vidros, escritórios, porcelanato e chapas modernas) com mostruário; WebP CC0 com hash, 138 KB baixados e nenhum draw call a mais |
| [`pocs/poc-r3f-lowpoly-avatar-selection`](pocs/poc-r3f-lowpoly-avatar-selection) | Avatar low-poly animado: 44 personagens CC0 de 4 pacotes (Kenney, KayKit, Vuena e Gobkit) preparados num formato só (4 clipes, 1 draw call, Meshopt: 46,6 MB viraram 4 MB); o aluno escolhe o personagem e as cores da pele e da roupa numa janela pelo teclado, a cor trocada no shader com a paleta dividida; 24 colegas andando com a escolha deles em 48 draw calls; a lista liberada pela instituição e a escolha inválida que vira o padrão com as mesmas cores; a trava de licenças nos testes |
| [`pocs/poc-r3f-cc0-model-catalog`](pocs/poc-r3f-cc0-model-catalog) | Catálogo de modelos 3D CC0: 33 modelos da Kenney e da KayKit (prédios e decoração) preparados num formato só (uma malha, um atlas de cores e Meshopt: 1,93 MB viraram 397 KB); o modelo cabe na caixa do prédio, e a cidade sem os campos novos fica igual; cada modelo numa malha instanciada (50 árvores em 2 draw calls, a cidade cheia com 310 objetos em 86); a decoração com colisão e o modelo fora do catálogo recusado |
| [`pocs/poc-r3f-room-decoration`](pocs/poc-r3f-room-decoration) | Decoração das salas: 25 móveis e quadros CC0 do KayKit Furniture Bits (uma malha, um atlas próprio do interior e Meshopt: 416 KB viraram 155 KB); toda sala que já existe ganha a decoração automática, sem migration, e o autor troca pela feita à mão ou por nenhuma; as regras no domínio (nada em cima das estações, a porta e o elevador livres, o caminho até cada estação por busca em largura) valem para as duas, e as três salas ficam entre 43 e 47 draw calls |
| [`pocs/poc-flashcards-leitner`](pocs/poc-flashcards-leitner) | Flashcards pelo método Leitner: 5 caixas (de volta em 1, 2, 4, 8 e 16 dias), a sessão do dia com os vencidos e até 10 novos, o calendário simulado e a revisão 100% pelo teclado (Espaço vira, as setas respondem); a regra atrás de uma porta para o FSRS entrar depois, e a junção do progresso de dois aparelhos (a revisão mais recente vence) provada em 300 histórias aleatórias |
| [`pocs/poc-pdf-reader-hud`](pocs/poc-pdf-reader-hud) | Leitor de PDF no campus: o pdf.js baixado só ao abrir o primeiro PDF (do próprio site, com hash), modo slide e modo rolagem com zoom, pinça e índice, a camada de texto para o leitor de tela e a busca, onde o aluno parou guardado no aparelho e o botão de baixar só quando o autor liga |
| [`pocs/poc-r3f-building-floors-elevator`](pocs/poc-r3f-building-floors-elevator) | Prédios com andares e o elevador: até 10 andares, cada um uma sala; perto do elevador, o E abre o menu dos andares pela lista do teclado; o andar bloqueado por missão mostra o cadeado e o motivo; a troca de andar escurece e clareia no mesmo Canvas; Esc sai de qualquer andar; o prédio de antes continua sem elevador |
| [`pocs/poc-avatar-catalog-per-institution`](pocs/poc-avatar-catalog-per-institution) | Personagens por instituição: a seção "Avatares" do admin com os 44 personagens do catálogo numa grade por pacote; libera um por um ou o pacote inteiro e escolhe o padrão entre os liberados; a lista não fica vazia e o padrão não sai dela; o Salvar conta quem perde o personagem, e esses alunos viram o padrão com as mesmas cores e recebem um aviso; as 44 miniaturas de um renderizador WebGL só, sem malha nenhuma na GPU no fim; tudo pelo teclado |
| [`pocs/poc-project-portal-landing`](pocs/poc-project-portal-landing) | O Portal do projeto para investidores e instituições: o pitch, o que já funciona, os públicos e os planos com valores de referência (Free, Growth, Pro e Corporativo), com o que é planejado marcado na tabela; o simulador mostra o plano mais barato para as vendas e os alunos ativos, com o dinheiro em centavos inteiros, o percentual em pontos-base, o arredondamento meio-par e os casos de conformidade para a cobrança no PHP; a prévia do link no LinkedIn, pt/en e tudo pelo teclado |
| [`pocs/poc-admin-engagement-dashboard`](pocs/poc-admin-engagement-dashboard) | Painel de engajamento da instituição: os ativos em 7 e 30 dias, a conclusão por fase e por turma, a fase e a missão em que mais alunos param e a lista por aluno só para o master e o tutor, tudo do que o servidor já guarda (sem rastreamento novo); as mesmas regras em TypeScript e PHP (19 casos), as consultas pelos índices do produto no MySQL 5.7 (2.000 alunos em menos de 300 ms) e o CSV só com números, sem fórmula (US80) |
| [`pocs/poc-exam-runner-proctoring-signals`](pocs/poc-exam-runner-proctoring-signals) | Simulado avançado: uma questão por tela, o tempo total e o de cada questão contados no servidor (a questão sem tempo fecha e avança; sem tempo total, a prova sai enviada sozinha), o mapa de questões, a dúvida, o riscador e a pausa com limite; o modo prova ou o modo estudo; a sessão única (o aparelho novo assume); os sinais de integridade em texto para o professor, sem veredito e com o IP só em hash; as salas da cidade para revisar o que errou; as mesmas regras em TypeScript e PHP (32 casos) e a concorrência provada no MySQL 5.7 (US99) |
| [`pocs/poc-program-periods-city`](pocs/poc-program-periods-city) | O programa (a graduação, a formação ou a trilha): os períodos, as disciplinas obrigatórias e optativas com o mínimo de cada período, os pré-requisitos e a carga horária num documento validado; a cidade gerada do documento (um bairro por período, um prédio por disciplina, o cadeado com o motivo); a matrícula no programa, a missão recusada no servidor sem o pré-requisito e o certificado do programa com as horas, emitido uma vez só; as mesmas regras em TypeScript e PHP (26 casos) e a concorrência provada no MySQL 5.7 (US73) |

## 🧪 Spikes

| Spike | Tema |
| :--- | :--- |
| [`spikes/spike-php-env-security-hostgator`](spikes/spike-php-env-security-hostgator) | Credenciais fora do webroot em hospedagem compartilhada, erros PDO sanitizados e headers de segurança via `.htaccess` |
| [`spikes/spike-eslint-clean-arch-boundaries`](spikes/spike-eslint-clean-arch-boundaries) | Fronteiras da Clean Architecture verificadas pelo ESLint (`eslint-plugin-boundaries`), com prova automática de que cada violação é bloqueada |
| [`spikes/spike-sql-versioned-migrations`](spikes/spike-sql-versioned-migrations) | Migrations SQL versionadas por dialeto (MySQL e PostgreSQL), runner PHP e repositório PDO, com demo ao vivo no banco do labs |
| [`spikes/spike-clean-arch-frontend-ts`](spikes/spike-clean-arch-frontend-ts) | Fatia vertical de Clean Architecture no front (Port, Adapter, caso de uso, Composition Root, hook e componente) |
| [`spikes/spike-i18n-type-safe-react`](spikes/spike-i18n-type-safe-react) | i18n tipado em React sem biblioteca: chaves checadas em compilação, namespaces por arquivo, paridade entre idiomas e `<html lang>` sincronizado |
| [`spikes/spike-typedoc-code-documentation`](spikes/spike-typedoc-code-documentation) | Documentação de código gerada pelo TypeDoc a partir do TSDoc, como gate: export sem documentação ou `{@link}` quebrado falha o CI |
| [`spikes/spike-sqlite-wasm-browser-persistence`](spikes/spike-sqlite-wasm-browser-persistence) | SQLite WASM num Web Worker gravando no OPFS (VFS `opfs-sahpool`, sem COOP/COEP), schema local versionado e persistência provada no Chrome headless |
| [`spikes/spike-zero-cost-ai-gateway`](spikes/spike-zero-cost-ai-gateway) | Gateway de IA a custo zero em PHP (Gemini ➔ Groq, system prompt no servidor, limite por IP e teto global) + RAG lexical BM25 em TypeScript |
| [`spikes/spike-php-session-auth-multitenant`](spikes/spike-php-session-auth-multitenant) | Contas e multi-tenant em PHP sem framework: sessão em cookie `__Host-`, Argon2id, CSRF, limite de tentativas por conta e IP, escopo de tenant no Repository e RLS no PostgreSQL |
| [`spikes/spike-offline-first-progress-sync`](spikes/spike-offline-first-progress-sync) | Sincronização offline-first do progresso: fila local com chave de idempotência, união das missões e XP derivado do catálogo; 300 sequências aleatórias convergem |
| [`spikes/spike-zero-cost-embeddings-rag`](spikes/spike-zero-cost-embeddings-rag) | Busca semântica a custo zero no navegador (transformers multilíngues, modelo estático Matryoshka, híbrida RRF) × BM25 por recall@3 em 30 perguntas, com a regra de decisão em código: fica o BM25 |
| [`spikes/spike-public-showcase-assets`](spikes/spike-public-showcase-assets) | O acervo público da vitrine: imagens e PDFs da plataforma importados pelo código (hash no nome, cache imutável atrás do Cloudflare), apontados pela placa com `public:<nome>`, e a regra de quem pode usá-los igual no TypeScript e no PHP: a plataforma sim, a instituição não, e a camada e a cópia só mantêm o que veio da plataforma |
| [`spikes/spike-starlight-docs-subpath`](spikes/spike-starlight-docs-subpath) | Documentação técnica com Astro Starlight num subcaminho, em dois idiomas e com busca: explorador de arquivos, diagrama das camadas e passo a passo gerados do mapa do repositório, com sanitização que falha fechada e cache sem versão velha |
| [`spikes/spike-php-password-reset-email`](spikes/spike-php-password-reset-email) | Recuperar a senha com um código de 8 dígitos por e-mail, digitado na mesma tela: resposta igual com ou sem conta, envio depois da resposta, código de uso único guardado como HMAC, limites por conta e IP, sessões antigas encerradas e cliente SMTP próprio com TLS verificado (Mailpit no CI) |
| [`spikes/spike-tenant-courses-cities-model`](spikes/spike-tenant-courses-cities-model) | Sede da instituição e cursos com cidade e fases em documentos JSON versionados: prédios obrigatórios, problemas com código e caminho (JSON Pointer), vínculo com o curso-modelo por uma camada que não toca no travado (a versão nova que quebra a camada fica pendente) ou cópia para editar, migração da trilha de hoje sem perder progresso, RLS no PostgreSQL |
| [`spikes/spike-attributes-level-requirements`](spikes/spike-attributes-level-requirements) | Progressão além do XP: catálogo de atributos da instituição, escada em que cada nível exige XP, atributos e fases (em ordem), fases com pré-requisitos e versões novas do curso com alunos no meio da fase, tudo derivado das conclusões; as mesmas regras em TypeScript e PHP pelos mesmos casos de conformidade, e a migration das conclusões no MySQL 5.7 e no PostgreSQL |
| [`spikes/spike-php-enrollment-methods-cohorts`](spikes/spike-php-enrollment-methods-cohorts) | Matrícula por curso com os métodos como estratégias (livre, código de convite guardado só como HMAC e aprovação do admin), turmas por período, limite de erros no código por IP, progresso só para matriculados e quem já estudava matriculado pela migration; MySQL 5.7 e PostgreSQL 16 com RLS |
| [`spikes/spike-php-admin-roles-rls`](spikes/spike-php-admin-roles-rls) | Autorização do admin no servidor por papel × instituição × curso (master da plataforma fora do escopo de instituição, master da instituição, autor e tutor), primeiro master por SQL versionado, auditoria que só cresce e `403` para o pedido direto por outra instituição; MySQL 5.7 e PostgreSQL 16 com RLS em dois usuários de banco |
| [`spikes/spike-php-cohort-capacity`](spikes/spike-php-cohort-capacity) | Turmas com limite em múltiplos de 4 (de 4 a 48, padrão 12) e teto por instituição, fechadas por lotação ou data com a turma seguinte aberta sozinha, matrícula de equipe sem vaga e a última vaga disputada por dois processos (só um entra, com a trava na linha do curso); a mesma regra em TypeScript e PHP, com casos de conformidade; MySQL 5.7/8.4 e PostgreSQL 16 |
| [`spikes/spike-php-database-per-institution`](spikes/spike-php-database-per-institution) | Um banco MySQL por instituição na hospedagem compartilhada: o nome gerado pelo prefixo da conta, o ambiente e o id; uma conexão por pedido com as tabelas qualificadas; o isolamento por um resolver que confere a sessão antes; o script de migrations do Cron em vários bancos, com trava; a réplica do cadastro com o mesmo id, sem FK entre bancos; e a mudança de uma tabela com tenant_id para o banco da instituição, com a volta e a soma de verificação; MySQL 5.7/8.4 |
| [`spikes/spike-realtime-presence-zero-cost`](spikes/spike-realtime-presence-zero-cost) | Presença multiplayer por polling curto no PHP com MySQL, sem WebSocket e sem serviço externo de tempo real: ritmo adaptativo (1 s andando, 5 s parado), só o que mudou na resposta, a sala vinda da sessão (instituição, cidade e turma), o master invisível, o modo individual quando o servidor falha e a medição de quantos alunos cabem na hospedagem compartilhada; MySQL 5.7/8.4 |
| [`spikes/spike-php-tenant-notices-multilingual`](spikes/spike-php-tenant-notices-multilingual) | Avisos da instituição por lugar (sede, cidade do curso ou fase) num módulo próprio em PHP com MySQL, comparado ao WordPress headless: Markdown higienizado no navegador (marked + DOMPurify), pt-BR obrigatório e en-US opcional com recuo, isolamento pela sessão, quem publica (master e autor do curso) e ETag com no-cache para a correção chegar sem Ctrl+F5; MySQL 5.7/8.4 |
| [`spikes/spike-php-cohort-chat`](spikes/spike-php-cohort-chat) | Chat por turma por polling curto no PHP com MySQL, sem serviço externo: a turma, o "perto" (até 5 m, decidido no servidor pela posição) e o privado entregue só aos dois, com o remetente vindo da sessão; bloquear, denunciar (fila do master), chat e privado ligados por curso, filtro de palavras, limite por minuto e a guarda de 90 dias (LGPD); MySQL 5.7 e 8.4 |
| [`spikes/spike-badges-verifiable-certificates`](spikes/spike-badges-verifiable-certificates) | Medalhas com critérios declarados no curso (fase, atributo, curso concluído), com as mesmas regras em TypeScript e PHP, e o certificado verificável a custo zero: página pública por código (nome, curso, instituição e data, sem o e-mail e fora dos buscadores) e o JSON no padrão Open Badges 2.0 hosted; MySQL 5.7 e 8.4 |
| [`spikes/spike-video-providers-embed`](spikes/spike-video-providers-embed) | Totem de vídeo além do YouTube: Vimeo, Panda Video e Bunny Stream, uma estratégia por plataforma (Open/Closed), só os IDs no documento, o player oficial com o mínimo de rastreamento e o protocolo de pronto e erro por postMessage medido com os players reais no Chrome |
| [`spikes/spike-phase-tools-registry`](spikes/spike-phase-tools-registry) | Base das ferramentas de ensino: cada uma é um tipo de objeto da sala descrito num JSON (campos e formatos, missão, ação da tecla E) que o validador TypeScript e o PHP leem igual; tipo novo entra com uma entrada no JSON, sem mexer nos validadores, e o totem de vídeo migra sem mudar o documento (19 casos de conformidade nos dois lados) |
| [`spikes/spike-php-file-storage-outside-webroot`](spikes/spike-php-file-storage-outside-webroot) | Arquivos da instituição (PDF, áudio e imagens) numa pasta fora do webroot, servidos pelo PHP só a quem tem matrícula, com `Range` (206/416), o tipo conferido pela assinatura (lista de permitidos), a cota com reserva atômica num `UPDATE` (12 envios em paralelo não passam do teto) e 404 para outra instituição; MySQL e PostgreSQL no CI |
| [`spikes/spike-in-browser-code-runners`](spikes/spike-in-browser-code-runners) | Editor de código no navegador: o CodeMirror 6 sob demanda, o JavaScript num worker dentro de um iframe sandbox (origem opaca), o SQL num SQLite WASM em memória e o Python pelo Pyodide hospedado no próprio site (só depois da confirmação do aluno), com limite de tempo que para até laço infinito sem travar a página; nenhum código do aluno sai do aparelho |
| [`spikes/spike-certificate-revocation-status`](spikes/spike-certificate-revocation-status) | Revogação do certificado pela instituição (estorno, fraude acadêmica ou erro de emissão, nunca por inadimplência), com as mesmas regras em TypeScript e PHP, a auditoria com o motivo e a nota, a corrida de dois admins resolvida no UPDATE condicional, e a página pública e o Open Badges 2.0 dizendo "revogado" na hora, sem o motivo; MySQL 5.7 e 8.4 |
| [`spikes/spike-account-deletion-legal-hold`](spikes/spike-account-deletion-legal-hold) | LGPD na plataforma de ensino: a data de nascimento só na instituição que atende menores, o responsável com o CPF cifrado (sodium) e mascarado, a exclusão da conta com 7 dias de carência e o mesmo "Anônimo #XXXXX" no banco da plataforma e no de cada instituição (sem FK, com o diário retomável e dois Crons sem tratar a mesma conta), e a guarda legal por tipo de documento (o diploma do MEC para sempre, o fiscal por 5 anos, o curso livre à escolha); as mesmas regras em TypeScript e PHP; MySQL 5.7 e 8.4 |
| [`spikes/spike-asaas-sandbox-split-webhook`](spikes/spike-asaas-sandbox-split-webhook) | Venda avulsa com o Asaas sandbox: a oferta em centavos com o piso, a cobrança emitida pela subconta da instituição com o split para a plataforma, a fatura do Asaas (Pix, boleto e cartão, sem a plataforma ver o cartão) e o webhook com o token conferido, idempotente pelo id do evento e sem voltar atrás no evento atrasado, que libera e tira a matrícula; a chave da instituição cifrada (sodium); as mesmas regras em TypeScript e PHP; MySQL 5.7 e 8.4 |
| [`spikes/spike-asaas-subscriptions`](spikes/spike-asaas-subscriptions) | Pacotes, formações e assinaturas com o Asaas sandbox: a disciplina avulsa, o pacote e o programa completo, com um preço por periodicidade (mensal, trimestral, semestral, anual, planos de 2 e 3 anos com a cobrança anual que para sozinha, e vitalício) e o split em toda cobrança; o acesso calculado das cobranças no dia, preso ao vencimento, com 7 dias de tolerância no atraso, a suspensão que volta sozinha com o pagamento, o cancelamento que vale até o fim do período pago e o fim que guarda o progresso e os certificados; as mesmas regras em TypeScript e PHP; MySQL 5.7 e 8.4 |
| [`spikes/spike-asaas-split-revshare`](spikes/spike-asaas-split-revshare) | Planos B2B com o Asaas sandbox: o revshare regressivo por faixas do faturamento do mês anterior, enviado pelo split em cada cobrança (Free, Growth, Pro e o Corporativo com o contrato sob medida do master, auditado), a cota de alunos ativos no mês com o alerta em 80% e a trava só das matrículas novas depois de uma folga de 10%, e a fatura de referência; a contagem dos alunos ativos numa consulta só no banco de cada instituição; as mesmas regras em TypeScript e PHP; MySQL 5.7 e 8.4 |

## 📊 Benchmarks

- [`benchmarks/sqlite-wasm`](benchmarks/sqlite-wasm): abertura, gravação e leitura do SQLite WASM com OPFS no navegador (abertura ~140 ms, gravação avulsa ~3,5 ms).
- [`benchmarks/bench-r3f-low-end-budget`](benchmarks/bench-r3f-low-end-budget): orçamento de desempenho do campus 3D em aparelhos simples (30 FPS no mínimo, até 100 draw calls no celular), a qualidade adaptativa com o `PerformanceMonitor` do drei (da GPU fraca simulada, de ~13 a ~45 FPS) e a trava de tamanho do build que barra um modelo 3D acima do orçamento.

## 🚀 CI/CD e demos ao vivo

Todo push na `main` passa pelos gates do [`ci.yml`](.github/workflows/ci.yml) (gitleaks, checagem de termos proibidos, `php -l`, `yarn verify` de cada item, montagem da página de portfólio) e é publicado automaticamente pelo [`deploy-labs.yml`](.github/workflows/deploy-labs.yml) via FTPS, com smoke test ao final (as conferências rodam em paralelo, 8 de cada vez). Cada PR roda os gates uma vez; o push numa branch sem PR não roda nada.

### Testes seletivos e o teste geral diário

O [`scripts/ci/test-scope.mjs`](scripts/ci/test-scope.mjs) decide, no começo de cada execução, entre dois modos, e o resumo da execução mostra qual foi escolhido e por quê:

- **Seletivo:** só o item que mudou roda o `yarn verify` e o build. Os outros vêm do cache pela **impressão digital** de cada um, que junta os arquivos versionados do item e das pastas do `dependsOn`, o `build-site.sh`, o Node e o PHP. A página do item diz de que commit veio a execução reaproveitada.
- **Geral:** todos os itens rodam do zero. Isso acontece quando:
  - o PR tem a etiqueta `teste-geral`;
  - a mensagem do merge traz `[teste-geral]`, que marca a última demanda do dia;
  - mudou um arquivo global (`scripts/build-site.sh`, `scripts/ci/`, `.github/` ou as dependências do `site/`);
  - não se sabe o que mudou;
  - **não houve teste geral verde nas últimas 24 h**. Por isso, a primeira demanda do dia seguinte roda o geral sozinha quando o dia anterior terminou sem ele. O sinal é o artefato `teste-geral-labs`.

O `workflow_dispatch` do `deploy-labs.yml` é geral por padrão. O do `ci.yml` aceita `modo` e `simular`, que é uma lista de itens que rodam mesmo com o cache.

Um item que lê a pasta de outro (`../poc-outro/...`) declara isso no `dependsOn` do `labs.json`. O teste `scripts/ci/test-scope.test.mjs` falha se faltar a declaração.

Convenção para cada `pocs/<nome>/`, `spikes/<nome>/` ou `benchmarks/<nome>/`. **Todo item precisa de `README.md` e `labs.json`; sem eles o build falha**, para que nada criado no labs fique fora da página de portfólio:

| Pasta / arquivo | O que acontece no deploy |
| :--- | :--- |
| `README.md` | documentação completa, renderizada na página de detalhe do item |
| `labs.json` | dados do card e do cabeçalho da página (ver abaixo) |
| `public/` | webroot da demo (PHP ou HTML), acessível publicamente. **Toda demo em HTML tem, no topo, os botões `← PMLife Labs` (página principal) e `Documentação` (página do item no catálogo)** |
| `package.json` com script `verify` | o build roda `yarn verify`, publica a saída na página do item e falha o pipeline se der erro |
| `package.json` com script `build` | o build roda `yarn build --base=<base>/<grupo>/<nome>/dist/` e publica `dist/` |
| qualquer outra pasta (`src/`, `config/`…) | vai para o servidor, porque os `require` relativos precisam dela, mas responde **403** |

### `labs.json`

```json
{
  "title": "Título curto, em linguagem de quem vai ler o portfólio",
  "summary": "Uma ou duas frases: o que é e por que importa.",
  "problem": "Qual problema motivou o experimento.",
  "result": "O que ficou provado (ou descartado).",
  "tags": ["Tecnologia", "Técnica"],
  "roadmap": "US15",
  "date": "AAAA-MM-DD",
  "demo": { "path": "public/index.html", "label": "Abrir a demo", "note": "O que esperar da demo (opcional)" },
  "run": "comandos para rodar localmente,\num por linha",
  "dependsOn": ["pocs/poc-outro-item"]
}
```

`roadmap`, `demo`, `run` e `dependsOn` são opcionais. O `dependsOn` lista os itens cujas pastas este item lê; uma mudança neles faz este item rodar de novo no teste seletivo. Sem `demo`, o build usa o `index` de `public/` ou `dist/`, se existir.

## 🗄️ Banco do labs

As demos ao vivo usam um **MySQL real** na hospedagem, sem custo extra (incluído no plano):

- um banco isolado, sem acesso aos bancos do produto;
- **dois usuários:** *app* (só `SELECT, INSERT, UPDATE, DELETE`), usado pelas páginas, e *admin* (DDL), usado **só** pelo Cron, que roda `migrate.php up` uma vez por dia;
- **credenciais fora do webroot e fora deste repositório:** `labs.production.env.php` (app) e `labs.admin.env.php` (admin), com permissão 600, localizados pela técnica do [`spike-php-env-security-hostgator`](spikes/spike-php-env-security-hostgator);
- `error_log` e arquivos internos de cada item respondem 403.

### Cache

O `site/.htaccess` e o gerador garantem que **nenhum visitante veja versão antiga** depois de um deploy:
- HTML, saída do CI e JSON vão com `Cache-Control: no-cache` (o Cloudflare na frente do domínio não altera HTML);
- **todo CSS/JS tem hash no nome** (`assets/labs.<hash>.css`, `dist/assets/` das demos) e fica 1 ano em cache (`immutable`). Isso é obrigatório porque o Cloudflare reescreve o cache de arquivos estáticos para no mínimo 4h: um `labs.css` sem hash ficaria velho por horas.

O smoke test do deploy confere esses cabeçalhos. Toda demo nova deve gerar assets com hash (build do Vite) ou servir HTML/JSON sem cache.

Convenções:

- um item com **schema próprio** ganha banco próprio, sem dividir tabelas entre spikes;
- demos com **escrita** só entram com reset diário pelo Cron e limite de volume;
- só MySQL ao vivo (a hospedagem não oferece PostgreSQL); os testes automatizados continuam nos bancos descartáveis do CI.

## 🖥️ Página de portfólio

A página publicada em `/labs` (home com todos os itens e uma página de detalhe por item, com código, demo, execução no CI e como rodar) é gerada por [`site/build.mjs`](site/build.mjs), chamado por [`scripts/build-site.sh`](scripts/build-site.sh). Para testar localmente (Node 20+ e Yarn 1):

```bash
bash scripts/build-site.sh
cd _site && python3 -m http.server 8000   # abrir http://localhost:8000
```

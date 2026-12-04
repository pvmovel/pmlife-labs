# PoC: placa de imagem com ação (a marca da instituição no campus)

## O problema
Hoje uma sala só tem quadros de texto e totens de vídeo. A instituição quer pôr a **própria marca** no campus, e que a placa leve o aluno ao material ou ao site dela. Para isso, a imagem precisa vir de algum lugar: um arquivo enviado pelo admin ou **um link**. O link é a parte arriscada:

- **SSRF:** um servidor que baixa o que o usuário pede pode ser levado a pedir endereços da rede interna (`127.0.0.1`, `10.x`, `169.254.169.254`, o próprio painel da hospedagem), por um IP disfarçado, por um nome que resolve para dentro ou por um redirecionamento;
- **o tipo falso:** um "`.jpg`" que é um script, ou um SVG (que carrega script);
- **os metadados:** a foto do celular traz a localização de GPS no EXIF;
- **o peso no celular:** uma imagem de 4000 px vira uma textura de 64 MB na placa de vídeo.

## Decisões do Pablo (2026-11-18)
1. **A imagem** vem por upload ou por link. O link é **baixado uma vez pelo servidor** para a pasta da instituição e conta na cota: funciona sem CORS, não quebra se o site de origem mudar e não expõe o IP do aluno a terceiros.
2. **Formatos:** JPG, PNG, WebP e GIF (só o 1º quadro), conferidos **pelo conteúdo**, nunca pela extensão. SVG fica de fora.
3. **A ação é opcional:** nenhuma (só a imagem); abrir um arquivo da biblioteca da instituição; ou abrir um site `https` em outra aba, com `noopener noreferrer` e um aviso com o domínio antes de sair.

## A solução
### No navegador (a demo)
- **A sala** do Instituto Aurora (fictício), com a regra da US75 (parede ou chão, 5 por parede, a passagem livre até as mesas):
  - a **marca** na parede norte abre o site, mas só depois do **aviso com o domínio** (uma janela do próprio app, com o foco em "Cancelar" e o Esc fechando; a cena para enquanto ela está aberta);
  - a placa da **biblioteca**, em pé no chão, abre o guia em PDF em outra aba;
  - a placa de **boas-vindas** é só para ver: perto dela, nada é oferecido.
- **Só pelo teclado:** WASD ou as setas andam, **E** usa a placa, **H** abre a ajuda. O clique e o toque fazem o mesmo; no celular, o joystick.
- **A textura sob demanda:** carregada só quando a placa está na sala, e liberada da placa de vídeo (`dispose`) quando a placa sai ou a imagem muda.
- **O editor do admin**, abaixo da sala: a posição, a imagem, o texto alternativo (pt e en, obrigatório) e a ação de cada placa, e "Acrescentar placa" com a imagem por arquivo (conferida pela assinatura, com a prévia) ou por link. A sala só muda se o domínio não achar problema.

A demo pública é **só de leitura**: o upload fica no navegador e o link só é conferido e explicado. Um servidor público que aceitasse envios e baixasse links de qualquer um viraria um proxy aberto e um mural de imagens de estranhos. O pipeline do servidor é provado no CI (abaixo); no ar, `public/status.php` só informa se o PHP da hospedagem tem `gd`, `webp` e `curl`.

### No servidor (PHP 8.2, o que a Etapa 2 porta)
O caminho de uma imagem, do upload ou do link, é o mesmo (`ImageImporter`): **tamanho → assinatura → regravação → cota → disco e registro**. Se algo falha no meio, nada fica no disco nem na cota.

- **`UrlGuard`:** só `https`, porta 443, sem usuário ou senha na URL, sem IP literal (nem `0x7f.1`, nem `[::1]`), um nome com ponto e o último rótulo com letra, sem barra invertida, espaço ou caractere de controle.
- **`IpPolicy`:** recusa os IPs de loopback, privados, link-local, `0.0.0.0/8`, `100.64/10`, reservados e de documentação, em IPv4 e IPv6, incluindo o IPv4 mapeado em IPv6, o NAT64 e o 6to4.
- **`LinkFetcher`:** resolve o nome e recusa se **qualquer** IP for proibido, **antes** de pedir. Não segue redirecionamento sozinho: cada `Location` passa de novo pela mesma conferência, no máximo 3 vezes.
- **`CurlTransport`:** fixa o IP conferido (`CURLOPT_RESOLVE`, contra o DNS rebinding), só `https`, sem proxy, sem seguir redirecionamento, 5 s para conectar e 15 s no total, e **corta o download em 5 MB** durante a transferência. Depois, confere de novo o IP em que conectou.
- **`ImageSniffer`:** JPG, PNG, WebP e GIF pela assinatura; SVG, HTML, PHP e o resto, recusados.
- **`ImageReencoder` (GD):** regrava a imagem, o que **tira o EXIF e o GPS**, limita o **lado maior a 1024 px** e recusa a "bomba" de pixels (mais de 40 milhões) antes de abrir. Grava WebP quando o GD tem, senão PNG ou JPEG. Sem GD, recusa (`IMAGE_PROCESSING_UNAVAILABLE`): falha fechada.
- **Cota e disco:** a cota cresce pelo tamanho **regravado**, reservada numa só instrução SQL (nunca passa do limite com dois envios ao mesmo tempo). O arquivo fica fora do webroot (`DiskStore` recusa uma raiz dentro dele), com um nome aleatório; o registro guarda o sha256, que a Etapa 2 põe no endereço (o Cloudflare guarda estático por 4h).

## Os testes (`yarn verify`)
`eslint`, `tsc`, Vitest, `php scripts/verify.php` e o e2e no Chrome headless.

- **Casos compartilhados** (`cases/*.json`), lidos pelo TypeScript e pelo PHP: 21 links, 26 IPs e 15 começos de arquivo. As duas linguagens dão a mesma resposta.
- **Vitest:**
  - o link do site, a assinatura da imagem e as regras da placa (sem imagem, sem texto alternativo, o arquivo da ação que não existe, o link inválido);
  - a tela: a placa sem ação não oferece nada; o aviso mostra o domínio e só abre depois de "Abrir", com `noopener,noreferrer`; o PDF abre em outra aba; o upload recusa o SVG e o arquivo disfarçado;
  - a textura é liberada ao sair e ao trocar a imagem.
- **`verify.php`**, em quatro blocos:
  1. os casos compartilhados;
  2. **SSRF sem rede:** um DNS e um transporte falsos contam os pedidos. O nome que resolve para a rede interna, o endereço de metadados da nuvem, o nome com um IP público e um loopback, o IPv6 local, o IPv4 interno dentro do IPv6, o redirecionamento para dentro, para `http` e o 4º redirecionamento: recusados, e **o pedido proibido nunca sai**;
  3. **o GD e o download de verdade:** a foto com EXIF e GPS sai sem eles; 3000 × 1000 vira 1024 × 341; a bomba de pixels é recusada. Um PNG é baixado de um **servidor https local** (`scripts/tls-fixture.mjs`, com certificado próprio) pelo IP fixado; o mesmo servidor com a regra padrão é recusado sem pedido; o redirecionamento de verdade para a intranet para no 1º pedido; os 8 MB são cortados em 5 MB; sem confiar no certificado, a conexão é recusada;
  4. **com o MySQL:** a importação inteira. A cota cresce pelo tamanho regravado; o script com nome de `.jpg` (enviado ou pelo link), o SVG enviado e a cota cheia não deixam nada no disco nem na cota; a raiz dentro do webroot é recusada.

  Sem `gd`, `curl` ou o banco, os blocos que precisam deles aparecem como **pulados** no computador de quem roda, e **falham no CI**.
- **e2e (Puppeteer, só pelo teclado):** a sala abre com as placas lidas do grafo do three.js; de frente para a marca, os pixels da imagem aparecem na tela; a placa sem ação não oferece nada; o E abre o PDF; o E na marca mostra o aviso com o domínio, o Esc cancela sem abrir nada, e Tab e Enter em "Abrir" abrem o site; o H abre a ajuda; trocar a imagem não acumula textura; no celular, tudo cabe na largura; nenhum erro na página e nenhum pedido a outra origem.

## Como rodar
```bash
yarn install --frozen-lockfile
yarn verify                 # tudo; sem gd, curl ou banco, os blocos do PHP que precisam deles são pulados
yarn dev                    # a demo em http://localhost:5173
# O bloco 4 do verify.php usa um MySQL de teste (APAGA as tabelas poc_is_*):
SPIKE_MYSQL_HOST=127.0.0.1 SPIKE_MYSQL_DB=labs SPIKE_MYSQL_USER=labs SPIKE_MYSQL_PASS=... php scripts/verify.php
```
`yarn samples` gera de novo as imagens e o PDF de exemplo (`scripts/make-samples.mjs`, sem dependências).

## Limites
- **A demo é só de leitura:** o upload e o link não chegam ao servidor no ar. O pipeline é provado no CI.
- **MySQL:** o CI do labs testa no 8.4. O 5.7 da hospedagem entra no CI do `pmlife`, na Etapa 2 (o SQL não usa nada do MySQL 8).
- **A orientação do EXIF se perde** com os metadados: uma foto de celular "de lado" fica de lado. Na Etapa 2, girar pela orientação antes de regravar, ou mostrar a prévia já regravada.
- **GIF animado:** o GD lê só o 1º quadro; isso vem do GD, não há teste com um GIF animado.
- **O GD da HostGator:** a demo no ar responde, em `public/status.php`, se ele existe e se grava WebP. Sem GD, o produto recusa a imagem por link e a enviada.
- **A biblioteca da demo** são 4 arquivos fixos. No produto, é a pasta da instituição (US62), entregue pela sessão.

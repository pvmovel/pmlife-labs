#!/usr/bin/env bash
# Monta _site/, que é publicado em <homolog>/labs pelo deploy-labs.yml.
#
# Convenção por item (pocs/, spikes/ ou benchmarks/<nome>/, com README.md e labs.json):
#   public/        -> webroot da demo (PHP/HTML)
#   package.json   -> script "verify": roda e publica a saída na página do item (falhou, o build falha)
#                     script "build":  roda o build com base /labs/<grupo>/<nome>/dist/
#   o resto        -> sobe para o servidor (os require relativos precisam), mas fica bloqueado (403)
#
# A página de portfólio (index.html + catalogo/<nome>/) é gerada por site/build.mjs.
#
# Testes seletivos (US121): com LABS_MODE=seletivo, o item cuja impressão digital (os arquivos versionados dele e das
# pastas do dependsOn do labs.json, este script, o Node e o PHP) já está no cache não roda de novo: a pasta publicada e a
# saída do verify vêm do cache (.labs-cache/<nome>/<impressão>/), e a página diz de que commit veio a execução. O item
# novo ou alterado roda como sempre. LABS_FORCE (caminhos como spikes/x, separados por espaço) roda o item mesmo com o
# cache. Com LABS_MODE=geral (o padrão), o cache é apagado e todos os itens rodam do zero.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/_site"
BASE="${LABS_BASE:-/labs}"
MODE="${LABS_MODE:-geral}"
CACHE="${LABS_CACHE:-$ROOT/.labs-cache}"
FORCE=" ${LABS_FORCE:-} "
COMMIT="${GITHUB_SHA:-$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo local)}"
SALT="$(sha256sum "$ROOT/scripts/build-site.sh" | cut -c1-64) node=$(node -v) php=$(php -r 'echo PHP_VERSION;' 2>/dev/null || echo nenhum) base=$BASE"
case "$MODE" in geral|seletivo) ;; *) echo "ERRO: LABS_MODE deve ser geral ou seletivo (veio $MODE)" >&2; exit 1 ;; esac
[ "$MODE" = geral ] && rm -rf "$CACHE"
mkdir -p "$CACHE"
KEEP="$(mktemp)"
ran=0
reused=0
echo "Testes: $MODE"

rm -rf "$OUT"
mkdir -p "$OUT"
cp "$ROOT/site/.htaccess" "$OUT/.htaccess"

# Remove cores ANSI e caminhos absolutos da máquina (local ou runner) da saída publicada.
clean_output() { sed -e 's/\x1b\[[0-9;]*m//g' -e "s|$1/||g" -e "s|$1|.|g"; }

# A impressão digital de um item: os blobs versionados dele e das dependências declaradas, mais o SALT.
fingerprint() {
  local rel="$1" deps=""
  if [ -f "$ROOT/$rel/labs.json" ]; then
    deps="$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log((m.dependsOn||[]).join(" "))' "$ROOT/$rel/labs.json")"
  fi
  # shellcheck disable=SC2086 # deps é uma lista de caminhos sem espaço
  { git -C "$ROOT" ls-files -s -- "$rel" $deps; echo "$SALT"; } | sha256sum | cut -c1-16
}

for dir in "$ROOT"/pocs/*/ "$ROOT"/spikes/*/ "$ROOT"/benchmarks/*/; do
  [ -d "$dir" ] || continue
  dir="${dir%/}"
  # Placeholder vazio (só .gitkeep) ainda não é item do catálogo.
  [ -n "$(find "$dir" -mindepth 1 -maxdepth 1 ! -name .gitkeep -print -quit)" ] || continue

  group="$(basename "$(dirname "$dir")")"
  name="$(basename "$dir")"
  rel="$group/$name"
  fp="$(fingerprint "$rel")"
  entry="$CACHE/$name/$fp"
  echo "$name/$fp" >> "$KEEP"

  if [ "$MODE" = seletivo ] && [ -d "$entry/site" ] && [[ "$FORCE" != *" $rel "* ]]; then
    echo "cache: $rel (sem mudança desde o commit $(head -1 "$entry/origem.txt" | cut -c1-7))"
    mkdir -p "$OUT/$rel" "$OUT/catalogo/$name"
    cp -a "$entry/site/." "$OUT/$rel/"
    if [ -f "$entry/execucao.txt" ]; then
      cp "$entry/execucao.txt" "$OUT/catalogo/$name/execucao.txt"
      cp "$entry/origem.txt" "$OUT/catalogo/$name/execucao.origem.txt"
    fi
    reused=$((reused + 1))
    continue
  fi
  ran=$((ran + 1))

  if [ -f "$dir/package.json" ]; then
    (cd "$dir" && yarn install --frozen-lockfile --silent)

    if grep -q '"verify"[[:space:]]*:' "$dir/package.json"; then
      echo "verify: $rel"
      mkdir -p "$OUT/catalogo/$name"
      log="$OUT/catalogo/$name/execucao.txt"
      if ! (cd "$dir" && yarn --silent verify) > "$log" 2>&1; then
        # No CI, um e2e ou Vitest que depende de tempo às vezes falha no runner compartilhado e passa ao repetir
        # (o e2e do YouTube e o Vitest do benchmark, em 2026-11 e 2026-12). O item roda UMA segunda vez: se passar,
        # o build segue com um aviso (::warning::) e a saída da 1ª tentativa no log; se falhar de novo, é defeito.
        if [ -n "${CI:-}" ]; then
          cat "$log"
          echo "::warning::yarn verify falhou em $rel na 1ª tentativa (saída acima); repetindo uma vez"
          free -m || true
          if (cd "$dir" && yarn --silent verify) > "$log" 2>&1; then
            echo "::warning::yarn verify de $rel passou na 2ª tentativa: teste instável, conferir"
          else
            cat "$log"
            echo "ERRO: yarn verify falhou em $rel nas duas tentativas" >&2
            exit 1
          fi
        else
          cat "$log"
          echo "ERRO: yarn verify falhou em $rel" >&2
          exit 1
        fi
      fi
      clean_output "$dir" < "$log" > "$log.tmp" && mv "$log.tmp" "$log"
      cat "$log"
    fi

    if grep -q '"build"[[:space:]]*:' "$dir/package.json"; then
      echo "build: $rel"
      (cd "$dir" && yarn build --base="$BASE/$rel/dist/")
    fi
  fi

  mkdir -p "$OUT/$rel"
  # As saídas que só os testes usam (o build do e2e, as capturas de tela e os modelos do benchmark) não sobem: ficariam
  # bloqueadas (403) no servidor e só pesariam no FTP (o build do e2e do leitor de PDF leva as fontes do pdf.js, US63).
  rsync -a --exclude node_modules --exclude '.cache-*' --exclude '.git*' --exclude '*.env.php' --exclude '.env*' \
    --exclude '.e2e-dist*' --exclude 'e2e-dist' --exclude '.e2e-shots' --exclude '.models-bench' "$dir/" "$OUT/$rel/"

  # Defesa em profundidade: toda pasta de primeiro nível que não seja public/ ou dist/ ganha "Require all denied".
  for sub in "$OUT/$rel"/*/; do
    [ -d "$sub" ] || continue
    case "$(basename "$sub")" in public|dist) ;; *) printf 'Require all denied\n' > "$sub/.htaccess" ;; esac
  done

  # Guarda o resultado para o próximo seletivo: a pasta publicada, a saída do verify e a origem (commit e data).
  rm -rf "$CACHE/$name"
  mkdir -p "$entry/site"
  cp -a "$OUT/$rel/." "$entry/site/"
  [ -f "$OUT/catalogo/$name/execucao.txt" ] && cp "$OUT/catalogo/$name/execucao.txt" "$entry/execucao.txt"
  printf '%s\n%s\n' "$COMMIT" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$entry/origem.txt"
done

# O cache só guarda as impressões de agora (o item removido ou alterado sai).
for old in "$CACHE"/*/*/; do
  [ -d "$old" ] || continue
  key="$(basename "$(dirname "$old")")/$(basename "$old")"
  grep -qxF "$key" "$KEEP" || rm -rf "$old"
done
find "$CACHE" -mindepth 1 -maxdepth 1 -type d -empty -delete
rm -f "$KEEP"
echo "Itens: $ran rodaram, $reused vieram do cache ($MODE)."

# Página de portfólio (home + detalhe de cada item).
(cd "$ROOT/site" && yarn install --frozen-lockfile --silent && node build.mjs "$OUT")

# Nenhum arquivo de ambiente pode ir para o servidor.
if find "$OUT" \( -name '*.env.php' -o -name '.env*' \) | grep -q .; then
  echo "ERRO: arquivo de ambiente encontrado em _site/" >&2
  exit 1
fi

echo "_site/ montado."

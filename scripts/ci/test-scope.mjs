#!/usr/bin/env node
// US121: decide se o CI roda o teste geral (todos os itens do zero) ou o seletivo (só os itens que mudaram; os outros
// vêm do cache, pela impressão digital de cada um, no build-site.sh).
//
// É geral quando: o pedido manual é geral; o PR tem a etiqueta teste-geral; a mensagem do merge traz [teste-geral]
// (a última demanda do dia); não se sabe o que mudou; mudou um arquivo global; ou não houve teste geral verde nas
// últimas 24 h. A primeira demanda do dia seguinte roda o geral sozinha, quando o dia anterior terminou sem ele.
//
// Uso no CI: node scripts/ci/test-scope.mjs --requested auto --labels "a,b" --message-file m.txt \
//              --changed-file c.txt --last-full 2026-12-23T10:40:00Z   (grava mode e reason no $GITHUB_OUTPUT)
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Arquivos que mudam o build de todos os itens: qualquer um deles leva ao geral. */
export const GLOBAL_FILES = [/^scripts\/build-site\.sh$/, /^scripts\/ci\//, /^\.github\//, /^site\/(package\.json|yarn\.lock)$/];

export const FULL_LABEL = 'teste-geral';
export const FULL_MARK = '[teste-geral]';
export const MAX_AGE_HOURS = 24;

/**
 * @param {{requested?: string, labels?: string[], message?: string, changed?: string[] | null,
 *          lastFull?: string | null, now?: Date, globals?: RegExp[]}} input
 * @returns {{mode: 'geral' | 'seletivo', reason: string}}
 */
export function decide({ requested = 'auto', labels = [], message = '', changed = null, lastFull = null, now = new Date(), globals = GLOBAL_FILES }) {
  if (requested === 'geral') return { mode: 'geral', reason: 'pedido manual (modo=geral)' };
  if (requested === 'seletivo') return { mode: 'seletivo', reason: 'pedido manual (modo=seletivo)' };
  if (labels.includes(FULL_LABEL)) return { mode: 'geral', reason: `o PR tem a etiqueta ${FULL_LABEL}` };
  if (message.includes(FULL_MARK)) return { mode: 'geral', reason: `a mensagem do merge traz ${FULL_MARK} (última demanda do dia)` };
  if (changed === null) return { mode: 'geral', reason: 'não foi possível saber o que mudou (sem o commit anterior)' };
  const global = changed.filter((file) => globals.some((re) => re.test(file)));
  if (global.length > 0) return { mode: 'geral', reason: `mudou um arquivo global (${global.slice(0, 3).join(', ')}${global.length > 3 ? ', …' : ''})` };
  const last = lastFull ? new Date(lastFull) : null;
  if (!last || Number.isNaN(last.getTime())) return { mode: 'geral', reason: 'nenhum teste geral verde registrado (o primeiro do dia)' };
  const hours = (now.getTime() - last.getTime()) / 3_600_000;
  if (hours > MAX_AGE_HOURS) return { mode: 'geral', reason: `o último teste geral verde foi em ${last.toISOString().slice(0, 16).replace('T', ' ')} UTC, há mais de ${MAX_AGE_HOURS} h` };
  return { mode: 'seletivo', reason: `${changed.length} arquivo(s) mudaram; o último teste geral verde foi em ${last.toISOString().slice(0, 16).replace('T', ' ')} UTC` };
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

function main() {
  const changedFile = arg('changed-file');
  const messageFile = arg('message-file');
  const changed = changedFile ? readFileSync(changedFile, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean) : null;
  const result = decide({
    requested: arg('requested') || 'auto',
    labels: (arg('labels') || '').split(',').map((l) => l.trim()).filter(Boolean),
    message: messageFile ? readFileSync(messageFile, 'utf8') : '',
    changed: arg('no-diff') === 'true' ? null : changed,
    lastFull: arg('last-full') || null,
  });
  console.log(`Testes: ${result.mode} (${result.reason})`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `mode=${result.mode}\nreason=${result.reason}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Testes: ${result.mode}\n\n${result.reason}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();

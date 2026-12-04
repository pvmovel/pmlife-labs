// Domain: o link da ação "site" da placa (e o link da imagem, que o servidor baixa). A mesma regra do PHP
// (php/Signs/UrlGuard.php), conferida pelos mesmos casos (cases/site-links.json). TypeScript puro.
//
// Só https e a porta 443, sem usuário e senha no endereço, sem IP escrito (nem 127.0.0.1, nem [::1], nem as formas
// numéricas como 2130706433) e com um nome de domínio de verdade (um ponto e o último rótulo com letra). Barra
// invertida, espaço e caractere de controle recusam o endereço inteiro: navegador e servidor leem esses endereços de
// jeitos diferentes, e a regra precisa dar o mesmo resultado nos dois lados.

export type SiteLinkProblem = 'INVALID' | 'NOT_HTTPS' | 'CREDENTIALS' | 'PORT' | 'IP_LITERAL' | 'HOST_INVALID';

export type SiteLinkCheck = { readonly ok: true; readonly href: string; readonly domain: string } | { readonly ok: false; readonly reason: SiteLinkProblem };

// eslint-disable-next-line no-control-regex
const UNSAFE = /[\s\\\u0000-\u001f\u007f]/;

/**
 * Confere o link e devolve o endereço normalizado e o domínio (o que o aviso mostra antes de sair do campus).
 *
 * @param raw - O que o admin digitou.
 */
export function checkSiteLink(raw: string): SiteLinkCheck {
  if (raw === '' || UNSAFE.test(raw)) return { ok: false, reason: 'INVALID' };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'INVALID' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'NOT_HTTPS' };
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'CREDENTIALS' };
  if (url.port !== '' && url.port !== '443') return { ok: false, reason: 'PORT' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[')) return { ok: false, reason: 'IP_LITERAL' };
  const labels = host.split('.');
  if (!/[a-z]/.test(labels[labels.length - 1] ?? '')) return { ok: false, reason: 'IP_LITERAL' };
  if (labels.length < 2 || labels.some((l) => l === '')) return { ok: false, reason: 'HOST_INVALID' };
  return { ok: true, href: url.href, domain: host };
}

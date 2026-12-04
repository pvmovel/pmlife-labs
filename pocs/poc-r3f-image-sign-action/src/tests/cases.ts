// Os casos compartilhados com o PHP (cases/*.json, na raiz da PoC), lidos do disco: o mesmo arquivo prova as duas
// pontas (o verify.php lê os mesmos).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadCases<T>(name: string): T[] {
  return (JSON.parse(readFileSync(resolve(process.cwd(), 'cases', `${name}.json`), 'utf8')) as { cases: T[] }).cases;
}

export const hexBytes = (hex: string): Uint8Array => new Uint8Array((hex.match(/../g) ?? []).map((h) => parseInt(h, 16)));

// O link da ação "site" (e o da imagem): os casos de cases/site-links.json, os mesmos do PHP (UrlGuard).
import { describe, expect, it } from 'vitest';
import { checkSiteLink } from '../Domain/SiteLink';
import { loadCases } from './cases';

type Case = { url: string; ok: boolean; reason?: string; domain?: string };

describe('SiteLink: só https, sem IP, sem usuário e senha, na porta 443', () => {
  for (const c of loadCases<Case>('site-links')) {
    it(`${c.ok ? 'aceita' : `recusa (${c.reason})`}: ${JSON.stringify(c.url)}`, () => {
      const r = checkSiteLink(c.url);
      if (c.ok) expect(r).toMatchObject({ ok: true, domain: c.domain });
      else expect(r).toEqual({ ok: false, reason: c.reason });
    });
  }
});

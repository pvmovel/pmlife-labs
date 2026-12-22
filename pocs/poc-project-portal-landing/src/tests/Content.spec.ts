import { describe, expect, it } from 'vitest';
import links from '../Content/links.json';
import plans from '../Content/plans.json';
import { MESSAGES } from '../Presentation/i18n/I18n';

const keys = (node: unknown, prefix = ''): string[] =>
  typeof node === 'string'
    ? [prefix]
    : Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));

const has = (language: keyof typeof MESSAGES, key: string) => keys(MESSAGES[language]).includes(key);

describe('Conteúdo: os textos dos dois idiomas e os nomes de cada plano e recurso', () => {
  it('pt-BR e en-US têm exatamente as mesmas chaves', () => {
    expect(keys(MESSAGES['en-US']).sort()).toEqual(keys(MESSAGES['pt-BR']).sort());
  });

  it('todo plano e todo recurso do catálogo têm nome nos dois idiomas', () => {
    for (const language of ['pt-BR', 'en-US'] as const) {
      for (const plan of plans.plans) {
        expect(has(language, `plans.${plan.id}.name`), `${language} plans.${plan.id}.name`).toBe(true);
        expect(has(language, `plans.${plan.id}.tagline`), `${language} plans.${plan.id}.tagline`).toBe(true);
      }
      for (const feature of plans.features) expect(has(language, `features.${feature.id}`), `${language} ${feature.id}`).toBe(true);
    }
  });

  it('os botões só levam a marcadores: caminho relativo ou example.com (o labs é público e não leva o domínio do produto)', () => {
    for (const url of [links.demo, links.architecture, links.contact]) {
      expect(url, url).toMatch(/^(\.\.?\/|mailto:[^@]+@example\.com$|https:\/\/example\.com\/)/);
    }
    expect(JSON.stringify(MESSAGES)).not.toMatch(/https?:\/\/|@/);
  });

  it('a demo e a arquitetura, abertas de dentro da demo no ar, chegam à raiz do labs (e não a uma pasta sem índice, que dá 403)', () => {
    const page = 'https://labs.example.com/labs/pocs/poc-project-portal-landing/dist/';
    expect(new URL(links.demo, page).pathname).toBe('/labs/');
    expect(new URL(links.architecture, page).pathname).toBe('/labs/');
  });
});

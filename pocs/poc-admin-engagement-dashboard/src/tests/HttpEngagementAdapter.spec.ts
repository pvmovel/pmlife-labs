import { describe, expect, it } from 'vitest';
import { EngagementError } from '../Domain/EngagementPort';
import { HttpEngagementAdapter, viewOf } from '../Infrastructure/HttpEngagementAdapter';
import { viewFor } from './fixtures';

const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: unknown) => (e instanceof EngagementError ? e.code : 'other'));

describe('o adapter HTTP do painel', () => {
  it('monta o pedido com o papel, o curso e a turma', async () => {
    const urls: string[] = [];
    const adapter = new HttpEngagementAdapter('https://labs.exemplo/api/engagement.php', async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ data: viewFor('master') }), { status: 200 });
    });
    await adapter.load({ role: 'tutor', course: 'dados', cohort: 2 });
    await adapter.load({ role: 'master', course: null, cohort: null });
    expect(urls).toEqual(['https://labs.exemplo/api/engagement.php?role=tutor&course=dados&cohort=2', 'https://labs.exemplo/api/engagement.php?role=master']);
  });

  it('o erro do servidor vira o código dele; sem código, UNAVAILABLE; sem rede, NETWORK', async () => {
    expect(await code(new HttpEngagementAdapter('/x', reply(403, { error: { code: 'FORBIDDEN' } })).load({ role: 'student', course: null, cohort: null }))).toBe('FORBIDDEN');
    expect(await code(new HttpEngagementAdapter('/x', reply(500, 'oops')).load({ role: 'master', course: null, cohort: null }))).toBe('UNAVAILABLE');
    expect(await code(new HttpEngagementAdapter('/x', async () => { throw new TypeError('offline'); }).load({ role: 'master', course: null, cohort: null }))).toBe('NETWORK');
  });

  it('aceita a resposta do master e a da autora', () => {
    expect(viewOf({ data: viewFor('master') }).report.learners).toHaveLength(20);
    expect(viewOf({ data: viewFor('author') }).report.learners).toEqual([]);
  });

  it('recusa a lista por aluno com algo além de nome, fase e data (um e-mail, por exemplo) e a lista para o autor', () => {
    const master = viewFor('master');
    const withEmail = { ...master, report: { ...master.report, learners: [{ ...master.report.learners[0], email: 'x@y' }] } };
    const authorWithList = { ...master, visibility: 'aggregate' };
    expect(() => viewOf({ data: withEmail })).toThrow(EngagementError);
    expect(() => viewOf({ data: authorWithList })).toThrow(EngagementError);
  });

  it('recusa o número que não é inteiro e o funil de tamanho errado', () => {
    const master = viewFor('master');
    expect(() => viewOf({ data: { ...master, report: { ...master.report, summary: { ...master.report.summary, active7: '3' } } } })).toThrow(EngagementError);
    expect(() => viewOf({ data: { ...master, report: { ...master.report, funnel: master.report.funnel.slice(1) } } })).toThrow(EngagementError);
    expect(() => viewOf(null)).toThrow(EngagementError);
  });
});

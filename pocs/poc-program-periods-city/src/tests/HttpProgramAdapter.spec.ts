import { describe, expect, it } from 'vitest';
import { ProgramError } from '../Domain/ProgramPort';
import { HttpProgramAdapter, stateOf } from '../Infrastructure/HttpProgramAdapter';

const STATE = { persona: 'caio', enrollment: 'active', missions: { logica: ['variaveis'] }, completed: [], certificates: [] };

function fake(status: number, body: unknown) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { calls, adapter: new HttpProgramAdapter('/api/program.php', fetcher) };
}

describe('o adapter HTTP', () => {
  it('o GET pede a pessoa e confere a resposta', async () => {
    const { calls, adapter } = fake(200, { data: STATE });
    expect(await adapter.state('caio')).toEqual(STATE);
    expect(calls[0].url).toBe('/api/program.php?as=caio');
  });

  it('a missão vai em POST com JSON', async () => {
    const { calls, adapter } = fake(200, { data: STATE });
    await adapter.mission('caio', 'logica', 'variaveis');
    expect(calls[0].init?.method).toBe('POST');
    expect(new Headers(calls[0].init?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ action: 'mission', as: 'caio', courseId: 'logica', missionId: 'variaveis' });
  });

  it('o erro do servidor vira ProgramError com o código e o que falta', async () => {
    const { adapter } = fake(403, { error: { code: 'PREREQUISITE_MISSING', missing: ['logica'] } });
    const e = await adapter.mission('caio', 'javascript', 'funcoes').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProgramError);
    expect((e as ProgramError).code).toBe('PREREQUISITE_MISSING');
    expect((e as ProgramError).missing).toEqual(['logica']);
  });

  it('o código desconhecido e a rede fora viram UNAVAILABLE', async () => {
    await expect(fake(500, { error: { code: 'BOOM' } }).adapter.state('bia')).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    const down = new HttpProgramAdapter('/x', (async () => {
      throw new TypeError('rede');
    }) as unknown as typeof fetch);
    await expect(down.state('bia')).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('a resposta fora do formato vira INVALID_RESPONSE', () => {
    for (const body of [null, {}, { data: { ...STATE, persona: 'eve' } }, { data: { ...STATE, enrollment: 'x' } }, { data: { ...STATE, certificates: [{ kind: 'program' }] } }, { data: { ...STATE, missions: { a: [1] } } }]) {
      expect(() => stateOf(body)).toThrow(ProgramError);
    }
    const cert = { kind: 'program', subjectId: 'formacao-web', hours: 290, disciplines: ['logica'], code: 'ABCDEF012345', issuedAt: '2026-12-27 10:00:00' };
    expect(stateOf({ data: { ...STATE, certificates: [cert] } }).certificates).toHaveLength(1);
    expect(() => stateOf({ data: { ...STATE, certificates: [{ ...cert, code: 'abc' }] } })).toThrow(ProgramError);
  });
});

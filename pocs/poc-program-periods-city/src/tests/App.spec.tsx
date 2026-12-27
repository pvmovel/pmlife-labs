import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import school from '../Content/school.json';
import { programStatus, type ProgramDocument } from '../Domain/Program';
import { ProgramError, type Certificate, type LearnerState, type Persona, type ProgramPort } from '../Domain/ProgramPort';
import { App } from '../Presentation/App';

// O jsdom não tem WebGL: a cena 3D vira um marcador (o e2e no Chrome prova a cena de verdade).
vi.mock('../Presentation/CityCanvas', () => ({ default: ({ ariaLabel }: { ariaLabel: string }) => <div data-testid="city-canvas" aria-label={ariaLabel} /> }));

const PROGRAM = school.program as ProgramDocument;
const MISSIONS = school.missions as Record<string, string[]>;

/** Um servidor de mentira com as mesmas regras: a matrícula, a trava e os certificados. */
class FakePort implements ProgramPort {
  calls: string[] = [];
  private data: Record<Persona, { enrollment: 'active' | null; missions: Record<string, string[]>; certificates: Certificate[] }> = this.fresh();

  private fresh() {
    return { bia: { enrollment: null, missions: {}, certificates: [] }, caio: { enrollment: 'active' as const, missions: {}, certificates: [] } };
  }

  private view(p: Persona): LearnerState {
    const d = this.data[p];
    const completed = Object.keys(MISSIONS).filter((c) => MISSIONS[c].every((m) => d.missions[c]?.includes(m)));
    return { persona: p, enrollment: d.enrollment, missions: structuredClone(d.missions), completed, certificates: [...d.certificates] };
  }

  async state(p: Persona) {
    this.calls.push(`state:${p}`);
    return this.view(p);
  }

  async enroll(p: Persona) {
    this.calls.push(`enroll:${p}`);
    this.data[p].enrollment = 'active';
    return this.view(p);
  }

  async mission(p: Persona, courseId: string, missionId: string) {
    this.calls.push(`mission:${p}:${courseId}:${missionId}`);
    const d = this.data[p];
    if (d.enrollment !== 'active') throw new ProgramError('NOT_ENROLLED');
    const s = programStatus(PROGRAM, this.view(p).completed, true).disciplines.find((x) => x.courseId === courseId)!;
    if (s.state === 'locked') throw new ProgramError('PREREQUISITE_MISSING', s.missing);
    d.missions[courseId] = [...new Set([...(d.missions[courseId] ?? []), missionId])];
    const after = this.view(p);
    for (const c of after.completed) {
      if (!d.certificates.some((x) => x.subjectId === c)) d.certificates.push({ kind: 'discipline', subjectId: c, hours: 1, disciplines: [c], code: 'ABCDEF000000', issuedAt: '' });
    }
    const status = programStatus(PROGRAM, after.completed, true);
    if (status.certificate && !d.certificates.some((x) => x.kind === 'program')) {
      d.certificates.push({ kind: 'program', subjectId: PROGRAM.programId, hours: status.hours, disciplines: after.completed, code: 'PROGRAM00000', issuedAt: '' });
    }
    return this.view(p);
  }

  async reset() {
    this.calls.push('reset');
    this.data = this.fresh();
  }
}

const setup = async (locale: 'pt-BR' | 'en-US' = 'pt-BR') => {
  const port = new FakePort();
  render(<App port={port} initialLocale={locale} />);
  await screen.findByTestId('map');
  return port;
};
const building = (id: string) => screen.getByTestId(`building-${id}`);
const flush = () => act(() => new Promise((r) => requestAnimationFrame(() => r(null))));

describe('a cidade do programa', () => {
  it('um bairro por período e um prédio por disciplina, com a obrigatória, a optativa e o cadeado com o motivo', async () => {
    await setup();
    const map = screen.getByTestId('map');
    expect(within(map).getAllByRole('group')).toHaveLength(3);
    expect(within(map).getAllByRole('button')).toHaveLength(9);
    expect(building('logica')).toHaveAttribute('data-state', 'available');
    expect(building('ingles').textContent).toContain('optativa');
    expect(building('projeto')).toHaveAttribute('data-state', 'locked');
    expect(building('projeto').textContent).toContain('com cadeado: falta JavaScript e Banco de dados');
    expect(screen.getByTestId('hours').textContent).toBe('0 h concluídas de 280 h mínimas');
    expect((await screen.findByTestId('city-canvas')).getAttribute('aria-label')).toContain('3 bairros e 9 prédios');
  });

  it('só pelo teclado: as setas andam pelo mapa (o tabindex itinerante), o E abre a disciplina e o Esc volta', async () => {
    await setup();
    const first = building('logica');
    expect(first).toHaveAttribute('tabindex', '0');
    expect(building('git')).toHaveAttribute('tabindex', '-1');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    await flush();
    expect(document.activeElement).toBe(building('git'));
    fireEvent.keyDown(building('git'), { key: 'ArrowDown' });
    await flush();
    expect(document.activeElement).toBe(building('javascript'));
    expect(screen.getByTestId('scene')).toHaveAttribute('data-selected', 'javascript');
    fireEvent.keyDown(building('javascript'), { key: 'e' });
    await flush();
    const panel = screen.getByTestId('panel');
    expect(document.activeElement).toBe(screen.getByTestId('close'));
    expect(within(panel).getByTestId('lock-note').textContent).toContain('Lógica de programação');
    expect(within(panel).getByTestId('phases').textContent).toBe('Por fase: fundamentos 30 h, dom 30 h');
    fireEvent.keyDown(panel, { key: 'Escape' });
    await flush();
    expect(document.activeElement).toBe(building('javascript'));
  });

  it('a missão travada é recusada pelo servidor, com o que falta; concluída a Lógica, o JavaScript abre e sai o certificado', async () => {
    const port = await setup();
    fireEvent.click(building('javascript'));
    fireEvent.click(screen.getByTestId('mission-funcoes'));
    expect((await screen.findByTestId('error')).textContent).toBe('O servidor recusou: falta concluir Lógica de programação.');
    expect(port.calls).toContain('mission:caio:javascript:funcoes');
    fireEvent.click(screen.getByTestId('close'));
    fireEvent.click(building('logica'));
    fireEvent.click(screen.getByTestId('mission-variaveis'));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('Missão concluída: Variáveis.'));
    fireEvent.click(screen.getByTestId('mission-condicoes'));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toContain('Certificado emitido: Lógica de programação.'));
    fireEvent.click(screen.getByTestId('close'));
    expect(building('javascript')).toHaveAttribute('data-state', 'available');
    expect(screen.getByTestId('certificate-logica')).toBeInTheDocument();
  });

  it('a Bia, sem matrícula: tudo fechado; ela se matricula no programa e as disciplinas abrem', async () => {
    const port = await setup();
    fireEvent.click(screen.getByTestId('persona-bia'));
    await waitFor(() => expect(building('logica')).toHaveAttribute('data-state', 'enroll'));
    expect(screen.getByTestId('enrollment').textContent).toContain('Sem matrícula');
    fireEvent.click(screen.getByTestId('enroll'));
    await waitFor(() => expect(building('logica')).toHaveAttribute('data-state', 'available'));
    expect(port.calls).toContain('enroll:bia');
    expect(screen.queryByTestId('enroll')).toBeNull();
  });

  it('o programa concluído: o certificado do programa com as horas e as disciplinas', async () => {
    const port = await setup('en-US');
    for (const [c, ms] of Object.entries({ logica: MISSIONS.logica, git: MISSIONS.git, ingles: MISSIONS.ingles, javascript: MISSIONS.javascript, banco: MISSIONS.banco, acessibilidade: MISSIONS.acessibilidade })) {
      for (const m of ms) await port.mission('caio', c, m);
    }
    fireEvent.click(screen.getByTestId('persona-bia'));
    await waitFor(() => expect(building('logica')).toHaveAttribute('data-state', 'enroll'));
    fireEvent.click(screen.getByTestId('persona-caio'));
    await waitFor(() => expect(building('projeto')).toHaveAttribute('data-state', 'available'));
    fireEvent.click(building('projeto'));
    fireEvent.click(screen.getByTestId('mission-entrega'));
    const cert = await screen.findByTestId('program-certificate');
    expect(cert.textContent).toContain('Program certificate: Web Development Program, 280 h, 7 courses');
    expect(screen.getByTestId('hours').textContent).toBe('280 h completed of 280 h minimum Program completed.');
    expect(screen.getByTestId('status').textContent).toContain('Certificate issued: Web Development Program.');
  });

  it('o idioma troca pelo botão, e recomeçar volta ao início', async () => {
    const port = await setup();
    fireEvent.click(screen.getByTestId('lang'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('The program city');
    expect(document.documentElement.lang).toBe('en-US');
    await port.mission('caio', 'logica', 'variaveis');
    fireEvent.click(screen.getByTestId('reset'));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('The demo is back to the start.'));
    expect(port.calls).toContain('reset');
  });
});

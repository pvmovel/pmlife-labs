// Todos os textos da amostra (os do produto que dizem curso ou fase), nos 4 modelos e nos 2 idiomas: nenhum marcador
// sobra, nenhuma palavra "curso" ou "fase" escapa num modelo que renomeia, e a concordância sai certa.
import { describe, expect, it } from 'vitest';
import { LOCALES, tokenProblems, type Locale } from '../Domain/Labels';
import { MESSAGES, translate } from '../Presentation/i18n/messages';
import { DocumentTenantLabels } from '../Presentation/labels/DocumentTenantLabels';
import { MODELS, type Model } from '../Presentation/models';
import today from './today.json';

type Sample = Record<string, Record<string, string>>;
const sampleOf = (locale: Locale) => (MESSAGES[locale] as { sample: Sample }).sample;
const keys = (locale: Locale) => Object.entries(sampleOf(locale)).flatMap(([g, texts]) => Object.keys(texts).map((k) => `sample.${g}.${k}`));
const say = (model: Model['id'], locale: Locale, key: string) => translate(locale, key, new DocumentTenantLabels(MODELS.find((m) => m.id === model)!.doc).labels(locale), { count: 3, course: 'X' });

describe('a amostra', () => {
  it('tem os mesmos textos nos dois idiomas, com pelo menos 30', () => {
    expect(keys('en-US')).toEqual(keys('pt-BR'));
    expect(keys('pt-BR').length).toBeGreaterThanOrEqual(30);
  });

  it('todo marcador é conhecido e bem formado, e todo texto usa pelo menos um', () => {
    for (const locale of LOCALES)
      for (const [group, texts] of Object.entries(sampleOf(locale)))
        for (const [k, text] of Object.entries(texts)) {
          expect(tokenProblems(text), `${locale} ${group}.${k}`).toEqual([]);
          expect(text, `${locale} ${group}.${k}`).toMatch(/\{@/);
        }
  });

  it('nos 4 modelos e nos 2 idiomas, nenhum marcador sobra; fora do padrão, nem "curso" nem "fase" escapam', () => {
    for (const m of MODELS)
      for (const locale of LOCALES)
        for (const key of keys(locale)) {
          const text = say(m.id, locale, key);
          expect(text, `${m.id} ${locale} ${key}`).not.toMatch(/\{@/);
          if (m.id !== 'default') expect(text, `${m.id} ${locale} ${key}`).not.toMatch(locale === 'pt-BR' ? /\b(curso|cursos|fase|fases)\b/i : /\b(course|courses|phase|phases)\b/i);
        }
  });

  it('o padrão repete o texto de hoje, palavra por palavra', () => {
    expect(say('default', 'pt-BR', 'sample.portal.courses')).toBe('Portal dos cursos');
    expect(say('default', 'pt-BR', 'sample.goals.phaseDone')).toBe('Fase concluída: todas as missões feitas.');
    expect(say('default', 'pt-BR', 'sample.certificate.notCompleted')).toBe('O certificado sai quando todas as fases do curso estiverem concluídas.');
    expect(say('default', 'pt-BR', 'sample.enrollment.intro')).toBe('Matricule-se num curso da sua instituição. Os cursos em que você está matriculado aparecem no Portal dos cursos.');
    expect(say('default', 'en-US', 'sample.portal.courses')).toBe('Courses portal');
  });

  it('a universidade concorda no feminino: disciplina e aula', () => {
    expect(say('university', 'pt-BR', 'sample.portal.courses')).toBe('Portal das disciplinas');
    expect(say('university', 'pt-BR', 'sample.goals.phaseDone')).toBe('Aula concluída: todas as missões feitas.');
    expect(say('university', 'pt-BR', 'sample.certificate.noBadges')).toBe('Esta disciplina ainda não tem medalhas.');
    expect(say('university', 'en-US', 'sample.portal.phases')).toBe('Lessons portal');
  });

  it('o preparatório mistura os gêneros: a matéria e o bloco', () => {
    expect(say('prep', 'pt-BR', 'sample.portal.phases')).toBe('Portal dos blocos');
    expect(say('prep', 'pt-BR', 'sample.keys.back')).toBe('voltar uma cidade: do bloco para a cidade da matéria, e dela para a sede');
    expect(say('prep', 'pt-BR', 'sample.certificate.notCompleted')).toBe('O certificado sai quando todos os blocos da matéria estiverem concluídos.');
    expect(say('prep', 'pt-BR', 'sample.enrollment.intro')).toBe('Matricule-se numa matéria da sua instituição. As matérias em que você está matriculado aparecem no Portal das matérias.');
  });

  it('o corporativo concorda no masculino: o treinamento e o módulo', () => {
    expect(say('corporate', 'pt-BR', 'sample.goals.title')).toBe('Metas do módulo');
    expect(say('corporate', 'pt-BR', 'sample.goals.phaseDone')).toBe('Módulo concluído: todas as missões feitas.');
    expect(say('corporate', 'pt-BR', 'sample.portal.empty')).toBe('Nenhum treinamento disponível.');
    expect(say('corporate', 'en-US', 'sample.portal.courses')).toBe('Trainings portal');
  });
});

describe('o modelo padrão contra os textos de hoje do produto', () => {
  // A redação muda só onde o marcador não cabe na frase de hoje: o "a" antes do nome em inglês (a/an depende do som do
  // nome) e a frase das trilhas, que misturava os gêneros. Todo o resto fica igual, palavra por palavra.
  const CHANGED = new Set(['en-US sample.portal.coursesIntro', 'en-US sample.portal.phasesIntro', 'en-US sample.enrollment.intro', 'pt-BR sample.enrollment.noCourses', 'en-US sample.enrollment.noCourses']);
  for (const locale of LOCALES)
    it(`${locale}: o padrão repete o texto de hoje, menos os ${[...CHANGED].filter((c) => c.startsWith(locale)).length} reescritos`, () => {
      for (const [key, text] of Object.entries(today.texts[locale]))
        if (!CHANGED.has(`${locale} ${key}`)) expect(say('default', locale, key), key).toBe(text.replace('{course}', 'X').replace('{count}', '3'));
    });
});

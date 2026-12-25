// A amostra (US97): uma maquete das telas do aluno com os textos reais do produto que dizem curso ou fase, já com os
// nomes da instituição. Cada grupo é uma tela (as metas, a ajuda, os Portais, as matrículas, as salas, a turma e a
// Secretaria).
import { sampleKeys } from './i18n/messages';
import { useLabels } from './labels/TenantLabels';

const PARAMS = { count: 3, course: 'Inglês para viagens' };

export function Preview({ stale }: { stale: boolean }) {
  const { t, locale } = useLabels();
  return (
    <section className="panel preview" aria-labelledby="preview-title">
      <h2 id="preview-title">{t('ui.preview.title')}</h2>
      {stale && (
        <p className="warning" role="status" data-testid="preview-stale">
          {t('ui.preview.stale')}
        </p>
      )}
      {Object.entries(sampleKeys(locale)).map(([group, keys]) => (
        <div key={group} className="group">
          <h3>{t(`ui.preview.groups.${group}`)}</h3>
          <ul>
            {keys.map((k) => (
              <li key={k} data-testid={k}>
                {t(k, PARAMS)}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

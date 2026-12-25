// O editor dos nomes (US97): os quatro nomes e o gênero de cada nível, "Começar de um modelo" e os problemas ao vivo,
// cada um com o caminho do campo, como no editor do mundo do produto. O admin continua dizendo "curso" e "fase".
import { useState } from 'react';
import { LABEL_ROLES, type LabelProblem } from '../Domain/Labels';
import { DRAFT_FIELDS, pathOf, type Draft, type DraftField } from './labels/draft';
import { useLabels } from './labels/TenantLabels';
import { MODELS, type Model } from './models';

interface Props {
  readonly draft: Draft;
  readonly problems: readonly LabelProblem[];
  readonly json: string;
  readonly model: Model['id'];
  readonly onChange: (draft: Draft) => void;
  readonly onStart: (model: Model['id']) => void;
}

export function Editor({ draft, problems, json, model, onChange, onStart }: Props) {
  const { t } = useLabels();
  const [chosen, setChosen] = useState<Model['id']>(model);
  const problemAt = (path: string) => problems.find((p) => p.path === path);
  const set = (role: (typeof LABEL_ROLES)[number], field: DraftField | 'gender', value: string) => onChange({ ...draft, [role]: { ...draft[role], [field]: value } });

  return (
    <section className="panel editor" aria-labelledby="editor-title">
      <h2 id="editor-title">{t('ui.editor.title')}</h2>
      <div className="row">
        <label htmlFor="start-model">{t('ui.editor.start')}</label>
        <select id="start-model" data-testid="start-model" value={chosen} onChange={(e) => setChosen(e.target.value as Model['id'])}>
          {MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {t(`ui.models.${m.id}`)}
            </option>
          ))}
        </select>
        <button type="button" data-testid="start-apply" onClick={() => onStart(chosen)}>
          {t('ui.editor.apply')}
        </button>
      </div>
      <p className="hint">{t('ui.editor.hint')}</p>
      {LABEL_ROLES.map((role) => (
        <fieldset key={role} data-testid={`role-${role}`}>
          <legend>{t(`ui.editor.roles.${role}`)}</legend>
          <div className="fields">
            {DRAFT_FIELDS.map((field) => {
              const id = `${role}-${field}`;
              const problem = problemAt(pathOf(role, field));
              return (
                <div key={field} className="field">
                  <label htmlFor={id}>{t(`ui.editor.${field}`)}</label>
                  <input
                    id={id}
                    data-testid={id}
                    value={draft[role][field]}
                    aria-invalid={problem ? true : undefined}
                    aria-describedby={problem ? `${id}-problem` : undefined}
                    onChange={(e) => set(role, field, e.target.value)}
                  />
                  {problem && (
                    <span id={`${id}-problem`} className="problem">
                      {t(`ui.problems.${problem.code}`)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <div role="radiogroup" aria-label={t('ui.editor.gender')} className="gender">
            <span>{t('ui.editor.gender')}</span>
            {(['m', 'f'] as const).map((g) => (
              <label key={g}>
                <input type="radio" name={`${role}-gender`} data-testid={`${role}-gender-${g}`} checked={draft[role].gender === g} onChange={() => set(role, 'gender', g)} /> {t(`ui.editor.${g}`)}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div data-testid="problems" aria-live="polite">
        {problems.length === 0 ? (
          <p className="ok">{t('ui.editor.ok')}</p>
        ) : (
          <>
            <p className="warning">{t('ui.editor.problems', { count: problems.length })}</p>
            <ul>
              {problems.map((p) => (
                <li key={p.code + p.path}>
                  <code>{p.code}</code> <code>{p.path}</code>: {t(`ui.problems.${p.code}`)}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <details>
        <summary>{t('ui.editor.json')}</summary>
        <pre data-testid="labels-json">{json}</pre>
      </details>
    </section>
  );
}

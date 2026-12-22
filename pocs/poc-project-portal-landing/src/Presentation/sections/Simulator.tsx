// O simulador: dois campos e o resultado num aria-live. Tudo pelo teclado: Tab entre os campos, as setas para cima e para
// baixo somam ou tiram um passo, Enter calcula. A conta é do domínio; aqui só se lê, mostra e anuncia.
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { PlanCatalog } from '../../Domain/PlanCatalog';
import { parseSimulationInput, simulate, type InputProblemCode, type Simulation } from '../../Domain/PlanSimulator';
import { formatMoney } from '../format';
import { useI18n } from '../i18n/I18n';

const INITIAL = { sales: '10000', mau: '40' };
const STEP = { sales: 1000, mau: 10 };

type Field = keyof typeof INITIAL;
type Errors = Partial<Record<Field, InputProblemCode>>;

function run(catalog: PlanCatalog, sales: string, mau: string): { simulation: Simulation | null; errors: Errors } {
  const parsed = parseSimulationInput(sales, mau);
  if (!parsed.ok) return { simulation: null, errors: Object.fromEntries(parsed.problems.map((p) => [p.field, p.code])) };
  return { simulation: simulate(catalog, parsed.input), errors: {} };
}

export function Simulator({ catalog }: { catalog: PlanCatalog }) {
  const { t, tDynamic, language } = useI18n();
  const id = useId();
  const [values, setValues] = useState(INITIAL);
  const [state, setState] = useState(() => run(catalog, INITIAL.sales, INITIAL.mau));
  const money = (c: number) => formatMoney(c, language);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setState(run(catalog, values.sales, values.mau));
  };

  const step = (field: Field) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const current = Number.parseInt(values[field], 10);
    const base = Number.isNaN(current) ? 0 : current;
    const next = Math.max(0, base + (event.key === 'ArrowUp' ? STEP[field] : -STEP[field]));
    const updated = { ...values, [field]: String(next) };
    setValues(updated);
    setState(run(catalog, updated.sales, updated.mau));
  };

  const input = (field: Field, label: string) => {
    const error = state.errors[field];
    return (
      <div className="field">
        <label htmlFor={`${id}-${field}`}>{label}</label>
        <input
          id={`${id}-${field}`}
          data-testid={`input-${field}`}
          inputMode="numeric"
          autoComplete="off"
          value={values[field]}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-${field}-error` : undefined}
          onChange={(e) => setValues({ ...values, [field]: e.target.value })}
          onKeyDown={step(field)}
        />
        {error && (
          <p id={`${id}-${field}-error`} className="error" data-testid={`error-${field}`}>
            {t(`simulator.errors.${error}`)}
          </p>
        )}
      </div>
    );
  };

  const simulation = state.simulation;
  const recommended = simulation?.costs.find((c) => c.planId === simulation.recommendedPlanId);

  return (
    <section id="simulator" aria-labelledby="simulator-title" className="section">
      <h2 id="simulator-title">{t('simulator.title')}</h2>
      <p className="lead">{t('simulator.lead')}</p>
      <form onSubmit={submit} noValidate className="simulator-form">
        {input('sales', t('simulator.sales'))}
        {input('mau', t('simulator.mau'))}
        <button type="submit" data-testid="calculate">
          {t('simulator.submit')}
        </button>
      </form>
      <div aria-live="polite" data-testid="result">
        {simulation && (
          <>
            <p className="verdict" data-testid="verdict" data-recommended={simulation.recommendedPlanId ?? ''}>
              {recommended && recommended.kind === 'priced'
                ? t('simulator.recommended', { plan: tDynamic(`plans.${recommended.planId}.name`), max: money(recommended.totalCents.max) })
                : t('simulator.none')}
            </p>
            <h3>{t('simulator.resultTitle')}</h3>
            <ul className="costs">
              {simulation.costs.map((cost) => (
                <li
                  key={cost.planId}
                  data-testid={`cost-${cost.planId}`}
                  data-fits={String(cost.fitsQuota)}
                  className={cost.planId === simulation.recommendedPlanId ? 'cost recommended' : 'cost'}
                >
                  <span className="cost-name">{tDynamic(`plans.${cost.planId}.name`)}</span>
                  <span className="cost-value">
                    {cost.kind === 'custom'
                      ? t('plans.custom')
                      : cost.totalCents.min === cost.totalCents.max
                        ? t('simulator.single', { value: money(cost.totalCents.min) })
                        : t('simulator.range', { min: money(cost.totalCents.min), max: money(cost.totalCents.max) })}
                  </span>
                  {!cost.fitsQuota && <span className="badge over">{t('simulator.overQuota')}</span>}
                  {cost.planId === simulation.recommendedPlanId && <span className="badge ok">{t('simulator.badge')}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

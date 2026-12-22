// Os planos: um cartão por plano e a tabela comparativa. O que ainda não está no ar aparece como "planejado", porque a
// página é mostrada a investidores e nunca pode prometer como pronto o que só está no backlog.
import type { Plan, PlanCatalog } from '../../Domain/PlanCatalog';
import { formatInteger, formatMoney, formatPercent } from '../format';
import { useI18n } from '../i18n/I18n';

export function Plans({ catalog }: { catalog: PlanCatalog }) {
  const { t, tDynamic } = useI18n();
  const planned = new Set(catalog.features.filter((f) => f.status === 'planned').map((f) => f.id));
  return (
    <section id="plans" aria-labelledby="plans-title" className="section">
      <h2 id="plans-title">{t('plans.title')}</h2>
      <p className="lead">{t('plans.lead')}</p>
      <p className="notice" data-testid="reference-notice">
        {t('plans.reference')}
      </p>
      <ul className="plan-cards">
        {catalog.plans.map((plan) => (
          <li key={plan.id} className="plan-card" data-testid={`plan-${plan.id}`}>
            <h3>{tDynamic(`plans.${plan.id}.name`)}</h3>
            <p className="tagline">{tDynamic(`plans.${plan.id}.tagline`)}</p>
            <PlanPrice plan={plan} />
          </li>
        ))}
      </ul>
      <div className="table-wrap" role="region" aria-labelledby="plans-caption" tabIndex={0}>
        <table>
          <caption id="plans-caption">{t('plans.caption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('plans.feature')}</th>
              {catalog.plans.map((plan) => (
                <th scope="col" key={plan.id}>
                  {tDynamic(`plans.${plan.id}.name`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {catalog.features.map((feature) => (
              <tr key={feature.id} data-testid={`feature-${feature.id}`}>
                <th scope="row">
                  {tDynamic(`features.${feature.id}`)}
                  {planned.has(feature.id) && <span className="badge planned">{t('plans.planned')}</span>}
                </th>
                {catalog.plans.map((plan) => {
                  const has = plan.features.includes(feature.id);
                  return (
                    <td key={plan.id}>
                      <span aria-hidden="true">{has ? '✓' : '—'}</span>
                      <span className="sr-only">{has ? t('plans.included') : t('plans.notIncluded')}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PlanPrice({ plan }: { plan: Plan }) {
  const { t, language } = useI18n();
  if (plan.pricing.kind === 'custom') {
    return (
      <>
        <p className="price">{t('plans.custom')}</p>
        <p>{t('plans.customNote')}</p>
      </>
    );
  }
  const { monthlyFeeCents: fee, revshareBps: share } = plan.pricing;
  const money = (c: number) => formatMoney(c, language);
  const pct = (b: number) => formatPercent(b, language);
  const feeText = fee.min === fee.max ? money(fee.min) : t('plans.from', { min: money(fee.min), max: money(fee.max) });
  const shareText = share.min === share.max ? pct(share.min) : t('simulator.range', { min: pct(share.min), max: pct(share.max) });
  return (
    <>
      <p className="price">
        {feeText}
        <span className="per">{t('plans.perMonth')}</span>
      </p>
      <ul className="facts">
        <li>{share.max === 0 ? t('plans.noRevshare') : t('plans.revshare', { value: shareText })}</li>
        <li>{plan.mauQuota === null ? t('plans.unlimited') : t('plans.mau', { count: formatInteger(plan.mauQuota, language) })}</li>
      </ul>
    </>
  );
}

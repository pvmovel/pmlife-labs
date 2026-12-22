// O catálogo passa pelo validador do domínio uma vez, ao carregar. Conteúdo inválido é erro de quem editou o JSON: a
// página não sobe com preço errado, e o teste de conteúdo pega isso antes do deploy.
import raw from '../Content/plans.json';
import links from '../Content/links.json';
import { validatePlanCatalog, type PlanCatalog } from '../Domain/PlanCatalog';

function load(): PlanCatalog {
  const result = validatePlanCatalog(raw);
  if (!result.ok) throw new Error(`plans.json inválido: ${result.problems.map((p) => `${p.code} em ${p.path}`).join('; ')}`);
  return result.catalog;
}

export const CATALOG = load();
export const LINKS = { demo: links.demo, architecture: links.architecture, contact: links.contact };

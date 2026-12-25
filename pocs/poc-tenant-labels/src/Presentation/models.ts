// Os quatro modelos da PoC (US97): a sede padrão, sem o campo `labels`, e as três sedes de exemplo. Na Etapa 2, elas
// ganham a cidade da sede padrão e viram "Começar de um modelo" no editor da sede.
import corporate from '../Content/models/corporate.json';
import defaultHq from '../Content/models/default.json';
import prep from '../Content/models/prep.json';
import university from '../Content/models/university.json';
import type { DocumentTexts, LabelsField } from '../Domain/Labels';

export interface Model {
  readonly id: 'default' | 'university' | 'prep' | 'corporate';
  readonly doc: { readonly labels?: LabelsField; readonly texts: DocumentTexts };
}

export const MODELS: readonly Model[] = [
  { id: 'default', doc: defaultHq as Model['doc'] },
  { id: 'university', doc: university as Model['doc'] },
  { id: 'prep', doc: prep as Model['doc'] },
  { id: 'corporate', doc: corporate as Model['doc'] },
];

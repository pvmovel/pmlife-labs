// A cidade do programa sai do documento: o autor não a desenha. Cada período vira um bairro, em sequência ao longo da
// avenida (o eixo x), e cada disciplina vira um prédio do bairro: as obrigatórias na primeira fileira, as optativas
// atrás. A altura do prédio cresce com a carga horária. TypeScript puro: a cena 3D e o mapa em lista só leem isto.
import type { ProgramDocument } from './Program';

export const CITY = {
  /** Prédios por fileira. */
  columns: 3,
  /** A largura de um lote (o prédio e a calçada). */
  lot: 5,
  /** A rua entre dois bairros. */
  street: 4,
  /** A faixa da frente do bairro, onde fica a placa. */
  front: 3,
} as const;

export interface Neighborhood {
  readonly periodId: string;
  readonly index: number;
  /** O centro do bairro, [x, z]. */
  readonly center: readonly [number, number];
  /** A largura (x) e a profundidade (z). */
  readonly size: readonly [number, number];
}

export interface CityBuilding {
  readonly courseId: string;
  readonly periodId: string;
  readonly kind: 'required' | 'elective';
  /** O centro do prédio, [x, z]. */
  readonly position: readonly [number, number];
  /** A largura, a altura e a profundidade. */
  readonly size: readonly [number, number, number];
}

export interface CityLayout {
  readonly neighborhoods: readonly Neighborhood[];
  readonly buildings: readonly CityBuilding[];
  /** O tamanho da cidade inteira, [x, z], com o centro na origem. */
  readonly size: readonly [number, number];
}

/** A altura pelas horas: 2 de base e mais 1 a cada 20 horas, no máximo 7. */
export const heightOf = (hours: number): number => Math.min(7, 2 + Math.floor(hours / 20));

const rowsOf = (n: number) => Math.max(1, Math.ceil(n / CITY.columns));

/** A cidade de um documento válido. Determinística: o mesmo documento dá sempre a mesma cidade. */
export function cityLayout(doc: ProgramDocument): CityLayout {
  const hours = new Map(doc.disciplines.map((d) => [d.courseId, d.workloadHours]));
  const width = CITY.columns * CITY.lot;
  const depths = doc.periods.map((p) => CITY.front + (rowsOf(p.required.length) + (p.electives.length ? rowsOf(p.electives.length) : 0)) * CITY.lot);
  const depth = Math.max(...depths);
  const total = doc.periods.length * width + (doc.periods.length - 1) * CITY.street;
  const neighborhoods: Neighborhood[] = [];
  const buildings: CityBuilding[] = [];
  doc.periods.forEach((p, index) => {
    const left = -total / 2 + index * (width + CITY.street);
    const top = -depth / 2;
    neighborhoods.push({ periodId: p.id, index, center: [left + width / 2, 0], size: [width, depth] });
    const place = (list: readonly string[], kind: CityBuilding['kind'], firstRow: number) =>
      list.forEach((courseId, i) => {
        const col = i % CITY.columns;
        const row = firstRow + Math.floor(i / CITY.columns);
        const footprint = kind === 'required' ? 3 : 2.4;
        buildings.push({
          courseId,
          periodId: p.id,
          kind,
          // A frente do bairro (z maior) fica para a avenida: a placa e as obrigatórias primeiro.
          position: [left + col * CITY.lot + CITY.lot / 2, top + depth - CITY.front - row * CITY.lot - CITY.lot / 2],
          size: [footprint, heightOf(hours.get(courseId) ?? 0), footprint],
        });
      });
    place(p.required, 'required', 0);
    place(p.electives, 'elective', p.required.length ? rowsOf(p.required.length) : 0);
  });
  return { neighborhoods, buildings, size: [total, depth] };
}

/**
 * A navegação pelo teclado no mapa: as setas para os lados andam pelos prédios na ordem da cidade, e as setas para cima
 * e para baixo pulam para o primeiro prédio do bairro anterior ou do próximo. Sem prédio, null.
 */
export function moveSelection(layout: CityLayout, current: string | null, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'): string | null {
  const list = layout.buildings;
  if (list.length === 0) return null;
  const i = list.findIndex((b) => b.courseId === current);
  if (i === -1 || key === 'Home') return list[0].courseId;
  if (key === 'End') return list[list.length - 1].courseId;
  if (key === 'ArrowRight') return list[Math.min(list.length - 1, i + 1)].courseId;
  if (key === 'ArrowLeft') return list[Math.max(0, i - 1)].courseId;
  const n = layout.neighborhoods.findIndex((h) => h.periodId === list[i].periodId);
  const target = layout.neighborhoods[Math.max(0, Math.min(layout.neighborhoods.length - 1, n + (key === 'ArrowDown' ? 1 : -1)))];
  return list.find((b) => b.periodId === target.periodId)?.courseId ?? list[i].courseId;
}

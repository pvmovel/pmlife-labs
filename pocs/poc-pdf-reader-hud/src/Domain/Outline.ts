// O índice: os marcadores do PDF (uma árvore) viram uma lista com a profundidade, só com os que apontam para uma
// página (um marcador sem destino, ou com um destino que não se resolve, não leva a lugar nenhum e fica de fora).

export interface OutlineNode {
  title: string;
  /** A página do destino (1..n), ou null quando o marcador não tem destino resolvível. */
  page: number | null;
  children: OutlineNode[];
}

export interface OutlineEntry {
  title: string;
  page: number;
  depth: number;
}

export function flattenOutline(nodes: readonly OutlineNode[], pageCount: number, depth = 0): OutlineEntry[] {
  return nodes.flatMap((node) => {
    const title = node.title.trim();
    const own = node.page !== null && node.page >= 1 && node.page <= pageCount && title !== '' ? [{ title, page: node.page, depth }] : [];
    return [...own, ...flattenOutline(node.children, pageCount, depth + 1)];
  });
}

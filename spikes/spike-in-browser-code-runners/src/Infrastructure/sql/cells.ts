// Os valores do SQLite viram o que a tela e o JSON entendem: o BigInt cabe num number quando é seguro, o blob vira um
// resumo. O resultado tem teto de linhas (um SELECT de uma CTE enorme não enche a memória da página).
import type { Cell, ResultSet } from '../../Domain/Exercise';

export const MAX_ROWS = 1000;

export function toCell(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'bigint') return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
  if (value instanceof Uint8Array) return `[blob ${value.length} bytes]`;
  return String(value);
}

/**
 * Junta as linhas que o `exec` do SQLite entrega uma a uma e fica com o resultado do **último** comando que devolveu
 * linhas (o comando muda quando muda o `stmt`). Se nenhum comando devolveu linhas, vale o nome das colunas do primeiro
 * comando com colunas (um SELECT sem nenhuma linha).
 */
export class ResultCollector {
  private stmt: unknown;
  private current?: ResultSet;
  truncated = false;

  add(row: unknown[], stmt: unknown, columns: () => string[]): void {
    if (stmt !== this.stmt) {
      this.stmt = stmt;
      this.current = { columns: columns(), rows: [] };
      this.truncated = false;
    }
    const current = this.current as ResultSet;
    if (current.rows.length >= MAX_ROWS) {
      this.truncated = true;
      return;
    }
    current.rows.push(row.map(toCell));
  }

  result(fallbackColumns: string[]): ResultSet | undefined {
    if (this.current) return this.current;
    return fallbackColumns.length > 0 ? { columns: fallbackColumns, rows: [] } : undefined;
  }
}

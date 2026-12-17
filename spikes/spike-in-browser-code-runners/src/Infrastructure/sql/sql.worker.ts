// O worker do SQL: o SQLite WASM (o mesmo que guarda o progresso do aluno, ADR-008), mas sempre num banco NOVO e em
// memória a cada execução, preparado pelo `setup` do exercício. O banco local do aluno nunca é tocado.
import init from '@sqlite.org/sqlite-wasm';
import { ResultCollector } from './cells';

type Sqlite = Awaited<ReturnType<typeof init>>;
let sqlite: Sqlite | undefined;

function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/^SQLITE_[A-Z_]+:\s*(sqlite3 result code \d+:\s*)?/, '');
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data as { type: 'init' } | { type: 'run'; id: number; code: string; setup?: string };
  if (msg.type === 'init') {
    try {
      sqlite = await init();
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'load-error', message: errorText(err) });
    }
    return;
  }
  const db = new (sqlite as Sqlite).oo1.DB(':memory:');
  const started = performance.now();
  const collector = new ResultCollector();
  const columnNames: string[] = [];
  let error: string | undefined;
  try {
    if (msg.setup) {
      try {
        db.exec(msg.setup);
      } catch (err) {
        throw new Error(`setup: ${errorText(err)}`, { cause: err });
      }
    }
    db.exec({
      sql: msg.code,
      // Com o rowMode 'stmt', o callback recebe o próprio comando a cada linha: o comando muda, muda o resultado.
      rowMode: 'stmt',
      columnNames,
      callback: (stmt) => collector.add(stmt.get([]), stmt, () => stmt.getColumnNames()),
    });
  } catch (err) {
    error = errorText(err);
  } finally {
    db.close();
  }
  self.postMessage({
    type: 'done',
    id: msg.id,
    stdout: '',
    result: error ? undefined : collector.result(columnNames),
    error,
    truncated: collector.truncated,
    ms: performance.now() - started,
  });
};

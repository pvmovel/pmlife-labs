// O erro do Python, sem as linhas internas do Pyodide: a linha do código do aluno (o frame "<exec>") e a última linha
// do traceback (o tipo e a mensagem do erro).
export function pythonError(traceback: string): string {
  const lines = traceback.split('\n').map((l) => l.trimEnd()).filter(Boolean);
  const last = lines[lines.length - 1] ?? 'Error';
  const frames = lines.filter((l) => l.includes('File "<exec>"'));
  const where = frames[frames.length - 1]?.trim();
  return where ? `${where}\n${last}` : last;
}

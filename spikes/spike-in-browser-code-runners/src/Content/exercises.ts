// Os 3 exercícios fictícios da demo, como o autor os poria no documento do curso (o tipo `code`). Os enunciados e os
// títulos ficam nas traduções (exercises.<id>.*); o código é conteúdo do curso, igual em todos os idiomas.
import type { Exercise } from '../Domain/Exercise';

export const EXERCISES: readonly Exercise[] = [
  {
    id: 'js-installments',
    language: 'javascript',
    starterCode: ['const installments = [1250.5, 980, 1500.25];', 'let total = 0;', '', '', 'console.log(total);', ''].join('\n'),
    expected: { kind: 'stdout', text: '3730.75' },
    solution: ['const installments = [1250.5, 980, 1500.25];', 'let total = 0;', 'for (const value of installments) {', '  total += value;', '}', 'console.log(total);', ''].join('\n'),
  },
  {
    id: 'sql-overdue',
    language: 'sql',
    setup: [
      'CREATE TABLE duplicatas (numero TEXT PRIMARY KEY, sacado TEXT NOT NULL, valor REAL NOT NULL, vencimento TEXT NOT NULL, pago INTEGER NOT NULL);',
      "INSERT INTO duplicatas VALUES ('DM-001', 'Padaria Sol', 1250.50, '2026-11-10', 1);",
      "INSERT INTO duplicatas VALUES ('DM-002', 'Mercado Lua', 980.00, '2026-11-20', 0);",
      "INSERT INTO duplicatas VALUES ('DM-003', 'Oficina Mar', 1500.25, '2026-11-05', 0);",
      "INSERT INTO duplicatas VALUES ('DM-004', 'Farmácia Rio', 320.00, '2026-12-15', 0);",
      "INSERT INTO duplicatas VALUES ('DM-005', 'Livraria Céu', 775.10, '2026-11-28', 1);",
      "INSERT INTO duplicatas VALUES ('DM-006', 'Bazar Estrela', 410.90, '2026-11-30', 0);",
    ].join('\n'),
    starterCode: 'SELECT *\nFROM duplicatas;\n',
    expected: {
      kind: 'rows',
      ordered: true,
      result: {
        columns: ['numero', 'valor'],
        rows: [
          ['DM-003', 1500.25],
          ['DM-002', 980],
          ['DM-006', 410.9],
        ],
      },
    },
    solution: "SELECT numero, valor\nFROM duplicatas\nWHERE pago = 0 AND vencimento < '2026-12-01'\nORDER BY vencimento;\n",
  },
  {
    id: 'py-average',
    language: 'python',
    starterCode: 'grades = [7.5, 8.0, 9.5, 6.0]\n\n',
    expected: { kind: 'stdout', text: '7.75' },
    solution: 'grades = [7.5, 8.0, 9.5, 6.0]\nprint(f"{sum(grades) / len(grades):.2f}")\n',
  },
];

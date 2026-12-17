import { SQLite, sql } from '@codemirror/lang-sql';

export const support = () => sql({ dialect: SQLite });

import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// Sem `globals` no Vitest, o Testing Library não desmonta sozinho entre os testes.
afterEach(cleanup);

// O runner do CI é mais lento que a máquina local: a espera padrão de 1 s não basta para a resposta do servidor falso.
configure({ asyncUtilTimeout: 5000 });

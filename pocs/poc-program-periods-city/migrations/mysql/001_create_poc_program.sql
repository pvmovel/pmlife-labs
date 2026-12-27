-- O Programa (US73) no MySQL 5.7 da hospedagem: sem CTE, sem window function, sem CHECK e sem JSON nativo. O documento do
-- programa não precisa de tabela: no produto, ele é mais um `kind` ('program') em course_documents, com as versões e os
-- rascunhos de hoje. Idempotente: o verify e o CI a aplicam a cada execução.
--
-- poc_program_enrollments: a matrícula no programa inteiro, com a regra do programa (livre, aprovação ou código). Ela
--   libera todas as disciplinas dele; a ativa nunca volta a pendente.
-- poc_program_completions: as missões concluídas, como a mission_completions do produto (a chave começa no aluno).
-- poc_program_certificates: o certificado de cada disciplina e o do programa, com as horas e a lista das disciplinas
--   (JSON em TEXT). A chave única (o aluno, o tipo e o assunto) faz o certificado sair uma vez só, mesmo com dois pedidos
--   ao mesmo tempo; o código de verificação também é único.
CREATE TABLE IF NOT EXISTS poc_program_enrollments (
    tenant_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    program_id VARCHAR(40) NOT NULL,
    status VARCHAR(10) NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (tenant_id, user_id, program_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_program_completions (
    tenant_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    course_id VARCHAR(40) NOT NULL,
    mission_id VARCHAR(40) NOT NULL,
    completed_at DATETIME NOT NULL,
    PRIMARY KEY (tenant_id, user_id, course_id, mission_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_program_certificates (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tenant_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    kind VARCHAR(10) NOT NULL,
    subject_id VARCHAR(40) NOT NULL,
    hours SMALLINT UNSIGNED NOT NULL,
    disciplines TEXT NOT NULL,
    code CHAR(12) NOT NULL,
    issued_at DATETIME NOT NULL,
    UNIQUE KEY uq_poc_program_certificates (tenant_id, user_id, kind, subject_id),
    UNIQUE KEY uq_poc_program_certificates_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

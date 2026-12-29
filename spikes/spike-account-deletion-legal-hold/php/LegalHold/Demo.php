<?php
declare(strict_types=1);

namespace Spike\LegalHold;

use DateTimeImmutable;
use DateTimeZone;

/**
 * A demo: duas instituições fictícias e três contas, tudo na sessão do visitante, com um relógio que ele avança para ver
 * a carência e a guarda vencerem. A Escola Aurora vende cursos livres e atende menores; a Faculdade Horizonte é do MEC
 * (o diploma e o histórico ficam para sempre). Os nomes, os e-mails e os CPFs são fictícios.
 */
final class Demo
{
    public const PASSWORD = 'demo-1234';
    public const OLD_TERMS = '2026-11';
    public const AURORA = 1;
    public const HORIZONTE = 2;
    public const CLOCK_STEPS = ['1h' => '+1 hour', '1d' => '+1 day', '7d' => '+7 days', '1y' => '+1 year', '5y' => '+5 years'];

    /** @param array<string, mixed> $s a sessão da demo */
    public static function service(array &$s): PrivacyService
    {
        $s += ['platform' => [], 'tenants' => [self::AURORA => [], self::HORIZONTE => []]];
        $s['key'] ??= CpfCipher::newKey();
        $platform = new MemoryPlatform($s['platform']);
        $tenants = [];
        foreach (array_keys($s['tenants']) as $id) {
            $tenants[(int) $id] = new MemoryTenant($s['tenants'][$id], (int) $id);
        }
        return new PrivacyService($platform, $tenants, CpfCipher::fromBase64((string) $s['key']));
    }

    public static function platform(array &$s): MemoryPlatform
    {
        return new MemoryPlatform($s['platform']);
    }

    public static function tenant(array &$s, int $id): MemoryTenant
    {
        return new MemoryTenant($s['tenants'][$id], $id);
    }

    public static function shift(string $now, string $modifier): string
    {
        return (new DateTimeImmutable($now, new DateTimeZone('UTC')))->modify($modifier)->format('Y-m-d H:i:s');
    }

    /** A demo do zero, com o relógio em agora (UTC, no minuto). @return array<string, mixed> */
    public static function seed(): array
    {
        $now = gmdate('Y-m-d H:i:00');
        $s = ['clock' => $now, 'log' => []];
        self::service($s);
        $aurora = self::tenant($s, self::AURORA);
        $aurora->configure('Escola Aurora (fictícia)', true, false);
        $horizonte = self::tenant($s, self::HORIZONTE);
        $horizonte->configure('Faculdade Horizonte (fictícia)', false, true);
        $platform = self::platform($s);
        $hash = password_hash(self::PASSWORD, PASSWORD_DEFAULT);
        $ago = static fn (string $m): string => self::shift($now, $m);

        // Ana: adulta, nas duas instituições, com os termos velhos (o login pede o aceite dos novos).
        $ana = $platform->createUser('ana@exemplo.test', 'Ana Lima', $hash, self::OLD_TERMS, $now);
        $platform->addMembership($ana, self::AURORA);
        $platform->addMembership($ana, self::HORIZONTE);
        $aurora->addPerson($ana, 'Ana Lima', '1996-05-10', 'active', 'robo-azul');
        $aurora->addDocument($ana, 'free_course_certificate', 'Certificado: Fotografia Básica', 'Ana Lima', $ago('-2 years'));
        $aurora->addDocument($ana, 'fiscal', 'Recibo: Fotografia Básica', 'Ana Lima', $ago('-2 years'));
        $aurora->addDocument($ana, 'fiscal', 'Recibo: Desenho Livre', 'Ana Lima', $ago('-7 years'));
        $aurora->addChat($ana, 'Alguém tem a lista de exercícios da aula 3?', $ago('-3 days'));
        $aurora->addFile($ana, 'trabalho-final-ana.pdf', $ago('-2 days'));
        foreach (['luz', 'enquadramento', 'cor'] as $m) {
            $aurora->addProgress($ana, $m, $ago('-2 years'));
        }
        $horizonte->addPerson($ana, 'Ana Lima', null, 'active', 'robo-azul');
        $horizonte->addDocument($ana, 'academic_record', 'Diploma: Tecnólogo em Gestão', 'Ana Lima', $ago('-1 year'));
        $horizonte->addDocument($ana, 'academic_record', 'Histórico escolar: Tecnólogo em Gestão', 'Ana Lima', $ago('-1 year'));
        $horizonte->addDocument($ana, 'fiscal', 'Mensalidade: dezembro', 'Ana Lima', $ago('-1 year'));
        $horizonte->addChat($ana, 'Obrigada pela revisão, professora!', $ago('-1 year'));

        // Caio responde à Ana no chat: a conversa dele continua fazendo sentido depois da exclusão dela.
        $caio = $platform->createUser('caio@exemplo.test', 'Caio Reis', $hash, PrivacyRules::TERMS_VERSION, $now);
        $platform->addMembership($caio, self::AURORA);
        $aurora->addPerson($caio, 'Caio Reis', '1999-11-02', 'active', null);
        $aurora->addChat($caio, 'Tenho, Ana! Mando no privado.', $ago('-3 days'));

        // Bia: 15 anos, sem o responsável ainda: entra, mas não se matricula.
        $bia = $platform->createUser('bia@exemplo.test', 'Bia Souza', $hash, PrivacyRules::TERMS_VERSION, $now);
        $platform->addMembership($bia, self::AURORA);
        $aurora->addPerson($bia, 'Bia Souza', substr(self::shift($now, '-15 years -2 months'), 0, 10),'pending_guardian', null);
        return $s;
    }

    /** O retrato dos dois bancos para a tela (o CPF sempre mascarado). @return array<string, mixed> */
    public static function view(array &$s): array
    {
        $service = self::service($s);
        $platform = self::platform($s);
        $now = (string) $s['clock'];
        $users = [];
        foreach ($s['platform']['users'] as $u) {
            $id = (int) $u['id'];
            $d = $platform->deletion($id);
            $users[] = [
                'id' => $id,
                'email' => $u['email'],
                'name' => $u['display_name'],
                'status' => $u['status'],
                'terms' => $u['terms_version'],
                'sessions' => $platform->sessionCount($id),
                'tenants' => $platform->memberships($id),
                'deletion' => $d === null ? null : ['state' => $d['state'], 'requestedAt' => $d['requested_at'], 'scheduledFor' => $d['scheduled_for'], 'code' => $d['anon_code'], 'steps' => $platform->stepsDone($id)],
            ];
        }
        $tenants = [];
        foreach (array_keys($s['tenants']) as $tid) {
            $t = self::tenant($s, (int) $tid);
            $settings = $t->settings();
            $people = [];
            foreach ($s['tenants'][$tid]['people'] as $uid => $p) {
                $people[] = ['userId' => (int) $uid, 'name' => $p['display_name'], 'avatar' => $p['avatar'], 'birthdate' => $p['birthdate'], 'status' => $p['status'], 'canEnroll' => PrivacyRules::canEnroll($p['status']), 'guardian' => $service->guardianView((int) $tid, (int) $uid), 'progress' => $t->progressCount((int) $uid)];
            }
            $minimum = [];
            foreach (PrivacyRules::DOC_TYPES as $type) {
                $minimum[$type] = PrivacyRules::legalMinimum($type, $settings['regulated']);
            }
            $tenants[] = [
                'id' => (int) $tid,
                'settings' => $settings,
                'policy' => $service->policy((int) $tid),
                'minimum' => $minimum,
                'people' => $people,
                'documents' => array_map(static fn (array $d): array => [
                    'id' => $d['id'], 'userId' => $d['user_id'], 'type' => $d['type'], 'title' => $d['title'], 'holder' => $d['holder_name'], 'issuedAt' => $d['issued_at'],
                    'state' => $d['anonymized_at'] !== null ? 'anonymized' : ($d['hold_permanent'] === 1 ? 'permanent' : ($d['hold_until'] !== null ? 'hold' : 'normal')),
                    'holdUntil' => $d['hold_until'], 'anonymizedAt' => $d['anonymized_at'],
                ], $t->documents()),
                'chat' => array_map(static fn (array $c): array => ['author' => $c['author'], 'body' => $c['body'], 'removed' => $c['removed_at'] !== null, 'at' => $c['at']], $t->chat()),
                'files' => array_map(static fn (array $f): array => ['userId' => $f['user_id'], 'name' => $f['name']], $t->files()),
            ];
        }
        return ['clock' => $now, 'password' => self::PASSWORD, 'termsVersion' => PrivacyRules::TERMS_VERSION, 'graceDays' => PrivacyRules::GRACE_DAYS, 'users' => $users, 'tenants' => $tenants, 'log' => array_slice($s['log'], -12)];
    }
}

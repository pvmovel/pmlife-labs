<?php
declare(strict_types=1);

namespace Spike\Subs;

/**
 * A montagem da demo: a Escola Aurora (fictícia) com a disciplina avulsa, o pacote e a formação completa, os
 * compradores fictícios de cada sessão, o relógio da demo e a configuração.
 * - Com o arquivo de ambiente do labs (fora do webroot): o Asaas sandbox de verdade, com os papéis do sandbox da US89
 *   (a conta principal emite como a escola; a subconta recebe o split como a plataforma). A URL do webhook vem do
 *   arquivo de ambiente (a desta demo, ou a da venda avulsa com a pasta trocada), nunca do cabeçalho Host.
 * - Com SPIKE_ASAAS_FAKE_DIR (só o verify): o FakeGateway e os arquivos numa pasta de teste.
 * - Sem nenhum dos dois: a demo responde 503 ASAAS_UNAVAILABLE.
 */
final class Demo
{
    public const AURORA = 1;
    public const REVSHARE_BP = 1000; // a parte do PMLife na demo: 10% de cada cobrança
    public const CLOCK_STEPS = [8, 31, 92, 366];
    public const CLOCK_MAX = 1200;

    /** As disciplinas da escola, com o progresso fictício do aluno: o fim do acesso não apaga nada disso. */
    public const DISCIPLINES = [
        'git-basico' => ['title' => 'Git do zero ao pull request', 'progress' => 80, 'certificate' => false],
        'sql-pratico' => ['title' => 'SQL na prática', 'progress' => 100, 'certificate' => true],
        'docker-essencial' => ['title' => 'Docker essencial', 'progress' => 35, 'certificate' => false],
        'scrum-na-pratica' => ['title' => 'Scrum na prática', 'progress' => 100, 'certificate' => true],
        'produto-discovery' => ['title' => 'Discovery de produto', 'progress' => 10, 'certificate' => false],
    ];

    public const OFFERS = [
        ['title' => 'Git do zero ao pull request', 'offer' => ['id' => 'git-do-zero', 'kind' => 'course', 'program' => null, 'items' => ['git-basico'], 'plans' => [
            ['period' => 'lifetime', 'fullCents' => 19990, 'currentCents' => 14990, 'floorCents' => 9990],
        ]]],
        ['title' => 'Pacote Dados e Infraestrutura', 'offer' => ['id' => 'dados-e-infra', 'kind' => 'package', 'program' => null, 'items' => ['sql-pratico', 'docker-essencial'], 'plans' => [
            ['period' => 'monthly', 'fullCents' => 3990, 'currentCents' => 3990, 'floorCents' => 2990],
            ['period' => 'quarterly', 'fullCents' => 10990, 'currentCents' => 9990, 'floorCents' => 8990],
            ['period' => 'semiannual', 'fullCents' => 19990, 'currentCents' => 18990, 'floorCents' => 16990],
        ]]],
        ['title' => 'Formação Dev a PM (o programa completo)', 'offer' => ['id' => 'formacao-dev-a-pm', 'kind' => 'program', 'program' => 'dev-a-pm', 'items' => ['git-basico', 'sql-pratico', 'docker-essencial', 'scrum-na-pratica', 'produto-discovery'], 'plans' => [
            ['period' => 'monthly', 'fullCents' => 5990, 'currentCents' => 5990, 'floorCents' => 5990],
            ['period' => 'yearly', 'fullCents' => 59900, 'currentCents' => 49900, 'floorCents' => 44900],
            ['period' => 'biennial', 'fullCents' => 44900, 'currentCents' => 39900, 'floorCents' => 39900],
            ['period' => 'triennial', 'fullCents' => 39900, 'currentCents' => 34900, 'floorCents' => 29900],
            ['period' => 'lifetime', 'fullCents' => 149900, 'currentCents' => 129900, 'floorCents' => 99900],
        ]]],
    ];

    public const PERIOD_LABEL = [
        'monthly' => 'Mensal', 'quarterly' => 'Trimestral', 'semiannual' => 'Semestral', 'yearly' => 'Anual',
        'biennial' => 'Plano de 2 anos', 'triennial' => 'Plano de 3 anos', 'lifetime' => 'Vitalício',
    ];

    private const FIRST = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Fábio', 'Gabi', 'Heitor', 'Iara', 'João'];
    private const LAST = ['Lima', 'Souza', 'Rocha', 'Alves', 'Melo', 'Costa', 'Pires', 'Nunes'];

    /** @return array{mode: string, service: SubsService, store: SubsStore, gateway: PaymentGateway, webhookUrl: string}|null */
    public static function boot(): ?array
    {
        $fakeDir = getenv('SPIKE_ASAAS_FAKE_DIR');
        if (is_string($fakeDir) && $fakeDir !== '') {
            $keyFile = "{$fakeDir}/cipher.key";
            if (!is_file($keyFile)) {
                file_put_contents($keyFile, KeyCipher::newKey());
            }
            $store = new FileStore("{$fakeDir}/subscriptions.json");
            $gateway = new FakeGateway("{$fakeDir}/gateway.json");
            $service = new SubsService($store, $gateway, KeyCipher::fromBase64((string) file_get_contents($keyFile)), FakeGateway::PMLIFE_KEY, self::REVSHARE_BP, true);
            return self::seed(['mode' => 'fake', 'service' => $service, 'store' => $store, 'gateway' => $gateway, 'webhookUrl' => 'https://fake.invalid/webhook.php']);
        }
        [$env, $dir] = self::env();
        $key = $env['ASAAS_SANDBOX_API_KEY'] ?? null;
        $cipher = $env['ASAAS_KEY_CIPHER'] ?? null;
        $webhook = self::webhookUrl($env);
        if (!is_string($key) || $key === '' || !is_string($cipher) || $cipher === '' || $webhook === null) {
            return null;
        }
        $store = new FileStore(is_string($env['ASAAS_SUBS_DATA_FILE'] ?? null) ? $env['ASAAS_SUBS_DATA_FILE'] : "{$dir}/labs-asaas/subscriptions.json");
        $gateway = new AsaasGateway();
        $service = new SubsService($store, $gateway, KeyCipher::fromBase64($cipher), $key, self::REVSHARE_BP, true);
        return self::seed(['mode' => 'sandbox', 'service' => $service, 'store' => $store, 'gateway' => $gateway, 'webhookUrl' => $webhook]);
    }

    /**
     * A URL do webhook desta demo, sempre do arquivo de ambiente: a ASAAS_SUBS_WEBHOOK_URL, ou a da venda avulsa (US89)
     * com a pasta do spike trocada (o mesmo servidor, sem uma linha nova no arquivo). @param array<string, mixed> $env
     */
    public static function webhookUrl(array $env): ?string
    {
        $url = $env['ASAAS_SUBS_WEBHOOK_URL'] ?? null;
        if (!is_string($url) && is_string($env['ASAAS_WEBHOOK_URL'] ?? null)) {
            $url = str_replace('/spike-asaas-sandbox-split-webhook/', '/spike-asaas-subscriptions/', $env['ASAAS_WEBHOOK_URL']);
        }
        return is_string($url) && preg_match('#^https://[a-z0-9.-]+/\S*spike-asaas-subscriptions/public/webhook\.php$#i', $url) === 1 ? $url : null;
    }

    /** @param array{mode: string, service: SubsService, store: SubsStore, gateway: PaymentGateway, webhookUrl: string} $app */
    private static function seed(array $app): array
    {
        if (count($app['store']->offers(self::AURORA)) !== count(self::OFFERS)) {
            foreach (self::OFFERS as $o) {
                $app['store']->saveOffer(self::AURORA, $o['title'], $o['offer']);
            }
        }
        return $app;
    }

    /** O arquivo de ambiente do labs, no HOME ou nas pastas acima do webroot. @return array{0: array<string, mixed>, 1: string} */
    private static function env(): array
    {
        $dirs = [];
        $home = getenv('HOME');
        if (is_string($home) && $home !== '') {
            $dirs[] = rtrim($home, '/');
        }
        $dir = dirname((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
        for ($i = 0; $i < 4 && $dir !== '' && $dir !== '/' && $dir !== '.'; $i++) {
            $dirs[] = $dir;
            $dir = dirname($dir);
        }
        foreach (array_unique($dirs) as $d) {
            if (is_file("{$d}/labs.production.env.php")) {
                $env = require "{$d}/labs.production.env.php";
                if (is_array($env)) {
                    return [$env, $d];
                }
            }
        }
        return [[], ''];
    }

    /** Os dados da subconta: fictícios, com um CPF válido sorteado e o endereço de um lugar público. */
    public static function institutionAccount(): array
    {
        return [
            'name' => 'Escola Aurora (demo PMLife Labs)',
            'email' => 'pmlife-labs-aurora-' . bin2hex(random_bytes(4)) . '@example.com',
            'cpfCnpj' => self::randomCpf(),
            'birthDate' => '1990-05-10',
            'mobilePhone' => '11987654321',
            'incomeValue' => 5000,
            'address' => 'Avenida Paulista',
            'addressNumber' => '1000',
            'province' => 'Bela Vista',
            'postalCode' => '01310100',
        ];
    }

    /** O CPF sorteado com os dígitos verificadores certos (não é de ninguém de propósito; o sandbox não confere). */
    public static function randomCpf(): string
    {
        do {
            $d = array_map(static fn (): int => random_int(0, 9), range(1, 9));
            foreach ([9, 10] as $len) {
                $sum = 0;
                for ($i = 0; $i < $len; $i++) {
                    $sum += $d[$i] * ($len + 1 - $i);
                }
                $d[] = (($sum * 10) % 11) % 10;
            }
            $cpf = implode('', $d);
        } while (!SubsRules::cpfValid($cpf));
        return $cpf;
    }

    /** Os dois compradores fictícios da sessão: um adulto e um menor (quem paga é o responsável). */
    public static function profiles(): array
    {
        $name = static fn (): string => self::FIRST[random_int(0, count(self::FIRST) - 1)] . ' ' . self::LAST[random_int(0, count(self::LAST) - 1)];
        $guardian = $name();
        return [
            'adult' => ['name' => $name(), 'cpf' => self::randomCpf(), 'minor' => false],
            'minor' => ['name' => explode(' ', $name())[0] . ' ' . explode(' ', $guardian)[1], 'minor' => true, 'guardian' => ['name' => $guardian, 'cpf' => self::randomCpf()]],
        ];
    }

    /** O "hoje" da demo: a data de verdade (UTC) mais os dias que o visitante avançou no relógio. */
    public static function today(int $clockDays, ?string $now = null): string
    {
        return SubsRules::addDays(substr($now ?? self::now(), 0, 10), $clockDays);
    }

    /** O retrato da sessão para a tela (nunca a chave, o CPF inteiro, o cifrado nem um id do gateway). */
    public static function view(array $app, string $sessionKey, array $profiles, int $clockDays, string $now): array
    {
        $store = $app['store'];
        $service = $app['service'];
        $today = self::today($clockDays, $now);
        $brl = static fn (?int $c): ?string => $c === null ? null : SubsRules::formatBrl($c);
        $offers = [];
        $titles = [];
        foreach ($store->offers(self::AURORA) as $o) {
            $titles[$o['id']] = $o['title'];
            $plans = [];
            foreach ($o['plans'] as $p) {
                $info = SubsRules::PERIODS[$p['period']];
                $plans[] = [
                    'period' => $p['period'], 'label' => self::PERIOD_LABEL[$p['period']], 'full' => $brl($p['fullCents']), 'current' => $brl($p['currentCents']),
                    'floor' => $brl($p['floorCents']), 'discount' => intdiv(($p['fullCents'] - $p['currentCents']) * 100, $p['fullCents']), 'atFloor' => $p['currentCents'] === $p['floorCents'],
                    'savings' => SubsRules::savingsPercent($o['plans'], $p['period']), 'months' => $info['months'], 'charges' => $info['maxPayments'],
                    'pmlife' => $brl(SubsRules::split($p['currentCents'], self::REVSHARE_BP)['pmlifeCents']),
                ];
            }
            $offers[] = ['id' => $o['id'], 'title' => $o['title'], 'kind' => $o['kind'], 'items' => array_map(static fn (string $i): string => self::DISCIPLINES[$i]['title'] ?? $i, $o['items']), 'plans' => $plans];
        }
        $contracts = [];
        $access = [];
        $revoked = [];
        foreach ($store->contractsOf($sessionKey) as $c) {
            $snap = $service->snapshot($c, $today);
            $offer = $store->offer(self::AURORA, (string) $c['offer_id']);
            foreach ($offer['items'] ?? [] as $item) {
                if ($snap['access']['access']) {
                    $access[$item][] = $offer['title'];
                }
                if (!$snap['keep']['keepCertificates']) {
                    $revoked[$item] = true;
                }
            }
            $open = array_filter($snap['charges'], static fn (array $x): bool => in_array($x['state'], ['pending', 'overdue'], true));
            $contracts[] = [
                'id' => $c['id'], 'offer' => $titles[$c['offer_id']] ?? $c['offer_id'], 'period' => $c['period'], 'periodLabel' => self::PERIOD_LABEL[$c['period']],
                'amount' => $brl((int) $c['amount_cents']), 'payer' => $c['payer'], 'buyer' => $c['buyer_name'], 'cpf' => $c['buyer_cpf_mask'],
                'status' => $c['status'], 'state' => $snap['access']['state'], 'access' => $snap['access']['access'], 'paidUntil' => $snap['coverage']['paidUntil'],
                'graceUntil' => $snap['coverage']['paidUntil'] === null ? null : SubsRules::addDays($snap['coverage']['paidUntil'], SubsRules::GRACE_DAYS),
                'cyclesPaid' => $snap['coverage']['cyclesPaid'], 'maxPayments' => SubsRules::PERIODS[$c['period']]['maxPayments'], 'keep' => $snap['keep'],
                'canCancel' => SubsRules::cancelProblem(['period' => $c['period'], 'status' => $c['status'], 'revoked' => (bool) $c['revoked']]) === null,
                'canPay' => $open !== [] || ($c['status'] === 'active' && $c['subscription_id'] !== null && !$c['revoked']),
                'canRefund' => array_filter($snap['charges'], static fn (array $x): bool => $x['state'] === 'paid') !== [],
                'charges' => array_map(static fn (array $x): array => ['due' => $x['due_date'], 'state' => $x['state'], 'invoiceUrl' => $x['invoice_url'], 'net' => $brl($x['net_cents']), 'pmlife' => $brl($x['pmlife_cents'])], $snap['charges']),
            ];
        }
        $disciplines = [];
        foreach (self::DISCIPLINES as $id => $d) {
            $disciplines[] = ['id' => $id, 'title' => $d['title'], 'access' => isset($access[$id]), 'via' => array_values(array_unique($access[$id] ?? [])), 'progress' => $d['progress'], 'certificate' => $d['certificate'] ? (isset($revoked[$id]) ? 'revoked' : 'kept') : 'none'];
        }
        $safe = static fn (array $pr): array => ['name' => $pr['name'], 'cpf' => isset($pr['cpf']) ? SubsRules::maskCpf($pr['cpf']) : null, 'minor' => $pr['minor'], 'guardian' => isset($pr['guardian']) ? ['name' => $pr['guardian']['name'], 'cpf' => SubsRules::maskCpf($pr['guardian']['cpf'])] : null];
        return [
            'mode' => $app['mode'],
            'institutionReady' => $store->institution(self::AURORA) !== null,
            'revsharePercent' => SubsRules::splitPercent(self::REVSHARE_BP),
            'graceDays' => SubsRules::GRACE_DAYS,
            'clock' => ['days' => $clockDays, 'today' => $today, 'steps' => self::CLOCK_STEPS],
            'offers' => $offers,
            'contracts' => $contracts,
            'disciplines' => $disciplines,
            'profiles' => ['adult' => $safe($profiles['adult']), 'minor' => $safe($profiles['minor'])],
            'limits' => ['session' => SubsRules::LIMIT_PER_SESSION, 'left' => max(0, SubsRules::LIMIT_PER_SESSION - count($contracts))],
        ];
    }

    public static function now(): string
    {
        return gmdate('Y-m-d H:i:s');
    }
}

<?php
declare(strict_types=1);

namespace Spike\Sales;

/**
 * A montagem da demo: a loja fictícia da Escola Aurora, o comprador fictício de cada sessão e a configuração.
 * - Com o arquivo de ambiente do labs (fora do webroot): o Asaas sandbox de verdade. A chave do PMLife é a da conta
 *   sandbox. No sandbox, os papéis trocam (SalesService, $sandboxRoles): a conta principal faz o papel da escola, que
 *   emite, e a subconta criada na primeira compra faz o da plataforma, que recebe o split. A URL
 *   do webhook vem do arquivo de ambiente, nunca do cabeçalho Host: um Host forjado mandaria o token para outro site.
 * - Com SPIKE_ASAAS_FAKE_DIR (só o verify): o FakeGateway e os arquivos numa pasta de teste.
 * - Sem nenhum dos dois: a demo responde 503 ASAAS_UNAVAILABLE.
 */
final class Demo
{
    public const AURORA = 1;
    public const REVSHARE_BP = 1000; // a parte do PMLife na demo: 10%

    public const OFFERS = [
        'git-basico' => ['title' => 'Git do zero ao pull request', 'offer' => ['item' => 'git-basico', 'fullCents' => 19990, 'currentCents' => 19990, 'floorCents' => 9990, 'accessDays' => 365]],
        'sql-pratico' => ['title' => 'SQL na prática (promoção no piso)', 'offer' => ['item' => 'sql-pratico', 'fullCents' => 14990, 'currentCents' => 7990, 'floorCents' => 7990, 'accessDays' => null]],
    ];

    private const FIRST = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Fábio', 'Gabi', 'Heitor', 'Iara', 'João'];
    private const LAST = ['Lima', 'Souza', 'Rocha', 'Alves', 'Melo', 'Costa', 'Pires', 'Nunes'];

    /**
     * @return array{mode: string, service: SalesService, store: SalesStore, gateway: PaymentGateway, webhookUrl: string}|null
     */
    public static function boot(): ?array
    {
        $fakeDir = getenv('SPIKE_ASAAS_FAKE_DIR');
        if (is_string($fakeDir) && $fakeDir !== '') {
            $keyFile = "{$fakeDir}/cipher.key";
            if (!is_file($keyFile)) {
                file_put_contents($keyFile, KeyCipher::newKey());
            }
            $store = new FileStore("{$fakeDir}/sales.json");
            $gateway = new FakeGateway("{$fakeDir}/gateway.json");
            $service = new SalesService($store, $gateway, KeyCipher::fromBase64((string) file_get_contents($keyFile)), FakeGateway::PMLIFE_KEY, self::REVSHARE_BP, true);
            return self::seed(['mode' => 'fake', 'service' => $service, 'store' => $store, 'gateway' => $gateway, 'webhookUrl' => 'https://fake.invalid/webhook.php']);
        }
        [$env, $dir] = self::env();
        $key = $env['ASAAS_SANDBOX_API_KEY'] ?? null;
        $cipher = $env['ASAAS_KEY_CIPHER'] ?? null;
        $webhook = $env['ASAAS_WEBHOOK_URL'] ?? null;
        if (!is_string($key) || $key === '' || !is_string($cipher) || $cipher === '' || !is_string($webhook) || preg_match('#^https://[a-z0-9.-]+/\S+/webhook\.php$#i', $webhook) !== 1) {
            return null;
        }
        $store = new FileStore(is_string($env['ASAAS_DATA_FILE'] ?? null) ? $env['ASAAS_DATA_FILE'] : "{$dir}/labs-asaas/sales.json");
        $gateway = new AsaasGateway();
        $service = new SalesService($store, $gateway, KeyCipher::fromBase64($cipher), $key, self::REVSHARE_BP, true);
        return self::seed(['mode' => 'sandbox', 'service' => $service, 'store' => $store, 'gateway' => $gateway, 'webhookUrl' => $webhook]);
    }

    /** @param array{mode: string, service: SalesService, store: SalesStore, gateway: PaymentGateway, webhookUrl: string} $app */
    private static function seed(array $app): array
    {
        if (count($app['store']->offers(self::AURORA)) !== count(self::OFFERS)) {
            foreach (self::OFFERS as $id => $o) {
                $app['store']->saveOffer(self::AURORA, $id, $o['title'], $o['offer']);
            }
        }
        return $app;
    }

    /**
     * O arquivo de ambiente do labs, procurado no HOME e nas pastas acima do webroot (a técnica do
     * spike-php-env-security-hostgator). @return array{0: array<string, mixed>, 1: string} o conteúdo e a pasta
     */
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

    /** Os dados da subconta da Escola Aurora: fictícios, com um CPF válido sorteado e o endereço de um lugar público. */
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
        } while (!SalesRules::cpfValid($cpf));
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

    /** O retrato da sessão para a tela (nunca a chave, o CPF inteiro nem o cifrado). */
    public static function view(array $app, string $sessionKey, array $profiles, string $now): array
    {
        $store = $app['store'];
        $offers = [];
        foreach ($store->offers(self::AURORA) as $o) {
            $split = SalesRules::split($o['currentCents'], self::REVSHARE_BP);
            $offers[] = [
                'id' => $o['id'], 'title' => $o['title'], 'full' => SalesRules::formatBrl($o['fullCents']), 'current' => SalesRules::formatBrl($o['currentCents']),
                'floor' => SalesRules::formatBrl($o['floorCents']), 'discount' => SalesRules::discountPercent($o), 'atFloor' => $o['currentCents'] === $o['floorCents'],
                'access' => $o['accessDays'] === null ? null : $o['accessDays'], 'pmlife' => SalesRules::formatBrl($split['pmlifeCents']), 'institution' => SalesRules::formatBrl($split['institutionCents']),
            ];
        }
        $purchases = [];
        foreach ($store->purchasesOf($sessionKey) as $p) {
            $purchases[] = [
                'id' => $p['id'], 'offer' => self::OFFERS[$p['offer_id']]['title'] ?? $p['offer_id'], 'state' => $p['state'],
                'access' => SalesRules::hasAccess((string) $p['state'], $p['access_until'], $now), 'until' => $p['access_until'],
                'amount' => SalesRules::formatBrl((int) $p['amount_cents']), 'net' => $p['net_cents'] === null ? null : SalesRules::formatBrl((int) $p['net_cents']),
                'pmlife' => $p['pmlife_cents'] === null ? null : SalesRules::formatBrl((int) $p['pmlife_cents']),
                'payer' => $p['payer'], 'buyer' => $p['buyer_name'], 'cpf' => $p['buyer_cpf_mask'], 'invoiceUrl' => $p['invoice_url'], 'revoke' => (bool) $p['revoke_certificate'],
            ];
        }
        $safe = static fn (array $pr): array => ['name' => $pr['name'], 'cpf' => isset($pr['cpf']) ? SalesRules::maskCpf($pr['cpf']) : null, 'minor' => $pr['minor'], 'guardian' => isset($pr['guardian']) ? ['name' => $pr['guardian']['name'], 'cpf' => SalesRules::maskCpf($pr['guardian']['cpf'])] : null];
        return [
            'mode' => $app['mode'],
            'institutionReady' => $store->institution(self::AURORA) !== null,
            'revsharePercent' => SalesRules::splitPercent(self::REVSHARE_BP),
            'offers' => $offers,
            'purchases' => $purchases,
            'profiles' => ['adult' => $safe($profiles['adult']), 'minor' => $safe($profiles['minor'])],
            'limits' => ['session' => SalesRules::LIMIT_PER_SESSION, 'left' => max(0, SalesRules::LIMIT_PER_SESSION - count($purchases))],
        ];
    }

    public static function now(): string
    {
        return gmdate('Y-m-d H:i:s');
    }
}

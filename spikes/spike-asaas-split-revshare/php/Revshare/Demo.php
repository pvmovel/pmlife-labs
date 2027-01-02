<?php
declare(strict_types=1);

namespace Spike\Revshare;

use Spike\Sales\AsaasGateway;
use Spike\Sales\Demo as SalesDemo;
use Spike\Sales\PaymentGateway;

/**
 * A demo do master da plataforma: a Escola Aurora (fictícia) com o plano, o contrato sob medida, o faturamento do mês
 * anterior e os alunos ativos, tudo na sessão (sem tabela no banco do labs). A venda de teste vai ao sandbox do Asaas
 * com o percentual da faixa e confere o split que ele devolve. A chave é a da venda avulsa (US89), do arquivo de
 * ambiente do labs: nenhuma linha nova.
 */
final class Demo
{
    public const MAX_REVENUE_CENTS = 1_000_000_000;
    public const MAX_MAU = 100_000;
    private const AUDIT_MAX = 30;

    /** @return array<string, mixed> o estado inicial da sessão */
    public static function initial(string $today): array
    {
        return ['plan' => 'free', 'contract' => null, 'previousRevenueCents' => 400000, 'mau' => 38, 'sales' => [], 'sandbox' => [], 'audit' => [], 'today' => $today];
    }

    public static function today(): string
    {
        return gmdate('Y-m-d');
    }

    /**
     * A chave do sandbox e a pasta dos dados: do ambiente (o CI) ou do arquivo de ambiente do labs, procurado no HOME e
     * nas pastas acima do webroot (a técnica da venda avulsa). @return array{key: string|null, dir: string}
     */
    public static function env(): array
    {
        $key = getenv('ASAAS_SANDBOX_API_KEY');
        if (is_string($key) && $key !== '') {
            return ['key' => $key, 'dir' => sys_get_temp_dir()];
        }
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
                $k = is_array($env) ? ($env['ASAAS_SANDBOX_API_KEY'] ?? null) : null;
                return ['key' => is_string($k) && $k !== '' ? $k : null, 'dir' => $d];
            }
        }
        return ['key' => null, 'dir' => sys_get_temp_dir()];
    }

    /** @param array<string, mixed> $s */
    public static function institution(array $s): array
    {
        return ['plan' => $s['plan'], 'contract' => $s['contract']];
    }

    /** @param array<string, mixed> $s */
    public static function audit(array &$s, string $action, string $detail): void
    {
        array_unshift($s['audit'], ['at' => gmdate('Y-m-d H:i:s'), 'who' => 'master da plataforma (demo)', 'action' => $action, 'detail' => $detail]);
        $s['audit'] = array_slice($s['audit'], 0, self::AUDIT_MAX);
    }

    /** @param array<string, mixed>|null $c */
    public static function describeContract(?array $c): string
    {
        if ($c === null) {
            return 'sem contrato';
        }
        return sprintf('%s por mês, revshare de %s, %s, de %s a %s', Rules::formatBrl($c['monthlyFeeCents']), Rules::formatPercent($c['revshareBp']), $c['mauQuota'] === null ? 'sem cota' : "cota de {$c['mauQuota']} alunos", $c['start'], $c['end'] ?? 'sem fim');
    }

    /**
     * A venda de teste no sandbox: a cobrança com o split no percentual da faixa e a leitura do split que o Asaas
     * devolve. No sandbox, os papéis se trocam como na venda avulsa: a conta principal emite como a escola, e a
     * subconta recebe o split como a plataforma. Sem revshare (o Pro), a cobrança vai sem split nenhum.
     * A resposta nunca traz a chave nem um identificador do Asaas.
     * @return array<string, mixed>
     */
    public static function sandboxSale(PaymentGateway $gateway, string $key, int $cents, int $bp, string $reference): array
    {
        $wallet = '';
        if ($bp > 0) {
            $account = $gateway->existingAccount($key) ?? $gateway->createAccount($key, SalesDemo::institutionAccount());
            $wallet = $account['walletId'];
        }
        $customer = $gateway->createCustomer($key, 'Comprador fictício (PMLife Labs)', SalesDemo::randomCpf());
        $percent = Rules::splitPercent($bp);
        $created = $gateway->createPayment($key, $customer, $cents, gmdate('Y-m-d', time() + 86400 * 3), "US103 (spike): venda de teste com {$percent}% de revshare", $reference, $wallet, $percent);
        $remote = $gateway->payment($key, $created['id']);
        $mine = static fn (array $r): array => array_values(array_filter($r['split'], static fn (array $x): bool => $x['walletId'] !== '' && $x['walletId'] === $wallet));
        $confirmed = false;
        if ($bp > 0 && ($mine($remote)[0]['cents'] ?? null) === null) {
            // O valor do split só sai depois do pagamento: simula o Pix do sandbox e lê de novo.
            $gateway->confirmSandbox($key, $created['id']);
            $remote = $gateway->payment($key, $created['id']);
            $confirmed = true;
        }
        $splitCents = $mine($remote)[0]['cents'] ?? null;
        $base = null;
        if ($bp === 0) {
            $matches = array_filter($remote['split'], static fn (array $x): bool => $x['walletId'] !== '') === [];
        } else {
            $matches = false;
            foreach (['net' => $remote['netCents'], 'gross' => $remote['valueCents']] as $name => $value) {
                if ($splitCents !== null && $value !== null && abs($splitCents - intdiv($value * $bp, 10_000)) <= 1) {
                    $matches = true;
                    $base = $name;
                    break;
                }
            }
        }
        return [
            'percentSent' => $percent,
            'valueCents' => $remote['valueCents'],
            'netCents' => $remote['netCents'],
            'splitCents' => $splitCents,
            'splits' => count($mine($remote)),
            'confirmed' => $confirmed,
            'base' => $base,
            'matches' => $matches,
        ];
    }

    /** O contador das vendas de teste do dia no servidor todo, com a trava do arquivo (flock). */
    public static function dailyCount(string $dir, bool $increment): int
    {
        $path = "{$dir}/labs-asaas/revshare-daily.json";
        if (!is_dir(dirname($path))) {
            @mkdir(dirname($path), 0700, true);
        }
        $fh = fopen($path, 'c+');
        if ($fh === false) {
            return Rules::DAILY_LIMIT; // sem o arquivo, a demo não arrisca passar do limite
        }
        try {
            flock($fh, LOCK_EX);
            $data = json_decode((string) stream_get_contents($fh), true);
            $today = gmdate('Y-m-d');
            $count = is_array($data) && ($data['date'] ?? null) === $today ? (int) $data['count'] : 0;
            if ($increment) {
                $count++;
                ftruncate($fh, 0);
                rewind($fh);
                fwrite($fh, (string) json_encode(['date' => $today, 'count' => $count]));
            }
            return $count;
        } finally {
            flock($fh, LOCK_UN);
            fclose($fh);
        }
    }

    public static function gateway(): PaymentGateway
    {
        return new AsaasGateway();
    }

    /**
     * O que a tela mostra.
     * @param array<string, mixed> $s
     * @param array<string, mixed> $catalog
     * @return array<string, mixed>
     */
    public static function view(array $s, array $catalog, bool $sandbox, int $dailyCount): array
    {
        $plans = [];
        foreach ($catalog['plans'] as $id => $p) {
            $plans[] = array_key_exists('custom', $p)
                ? ['id' => $id, 'custom' => true]
                : ['id' => $id, 'custom' => false, 'fee' => Rules::formatBrl($p['monthlyFeeCents']), 'quota' => $p['mauQuota'], 'tiers' => array_map(static fn (array $t): array => ['upTo' => $t['upToCents'] === null ? null : Rules::formatBrl($t['upToCents']), 'percent' => Rules::formatPercent($t['bp'])], $p['tiers'])];
        }
        $t = Rules::terms(self::institution($s), $s['today'], $s['previousRevenueCents'], $catalog);
        $terms = $t['terms'];
        $quota = $terms === null ? null : Rules::quotaState($s['mau'], $terms['mauQuota']);
        $invoice = $terms === null ? null : Rules::invoice($terms, $s['sales']);
        return [
            'mode' => $sandbox ? 'sandbox' : 'offline',
            'today' => $s['today'],
            'month' => Rules::monthOf($s['today']),
            'previousMonth' => Rules::previousMonth($s['today']),
            'plans' => $plans,
            'institution' => ['name' => 'Escola Aurora (fictícia)', 'plan' => $s['plan'], 'contract' => $s['contract'], 'contractText' => self::describeContract($s['contract']), 'contractInForce' => $s['contract'] !== null && Rules::contractInForce($s['contract'], $s['today'])],
            'previousRevenueCents' => $s['previousRevenueCents'],
            'previousRevenue' => Rules::formatBrl($s['previousRevenueCents']),
            'mau' => $s['mau'],
            'problem' => $t['problem'],
            'terms' => $terms === null ? null : $terms + ['percent' => Rules::formatPercent($terms['bp']), 'fee' => Rules::formatBrl($terms['monthlyFeeCents'])],
            'quota' => $quota,
            'invoice' => $invoice === null ? null : ['fee' => Rules::formatBrl($invoice['feeCents']), 'revshare' => Rules::formatBrl($invoice['revshareCents']), 'total' => Rules::formatBrl($invoice['totalCents']), 'sales' => $invoice['sales']],
            'sales' => array_map(static fn (int $c): array => ['value' => Rules::formatBrl($c)] + ($terms === null ? [] : ['pmlife' => Rules::formatBrl(Rules::split($c, $terms['bp'])['pmlifeCents']), 'institution' => Rules::formatBrl(Rules::split($c, $terms['bp'])['institutionCents'])]), $s['sales']),
            'sandbox' => $s['sandbox'],
            'limits' => ['session' => Rules::SESSION_LIMIT, 'left' => max(0, Rules::SESSION_LIMIT - count($s['sandbox'])), 'dailyLeft' => max(0, Rules::DAILY_LIMIT - $dailyCount)],
            'audit' => $s['audit'],
        ];
    }
}

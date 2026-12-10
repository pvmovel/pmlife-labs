<?php
declare(strict_types=1);

namespace Spike\PublicAssets;

/**
 * O acervo público da vitrine (US86), a mesma regra de src/Domain/PublicAssets.ts: a placa aponta para a biblioteca do
 * curso pelo id do arquivo (32 hex) ou para o acervo público com `public:<nome>`. O curso da plataforma usa o acervo; o
 * da instituição, não; a camada da instituição e a cópia do curso da plataforma mantêm o que veio dele, sem acrescentar
 * nem trocar.
 */
final class PublicAssets
{
    public const PREFIX = 'public:';
    private const NAME = '/^[a-z0-9][a-z0-9-]{0,39}$/';
    private const FILE_ID = '/^[0-9a-f]{32}$/';
    /** Os campos da placa que apontam para um arquivo, e os tipos que cada um aceita. */
    private const FIELDS = ['image' => ['image'], 'actionFile' => ['image', 'pdf']];

    /**
     * As referências a arquivo de todas as placas do documento.
     *
     * @return list<array{key: string, path: string, field: string, value: mixed}>
     */
    public static function signRefs(mixed $doc): array
    {
        $out = [];
        self::walk($doc, '', [], $out);
        return $out;
    }

    /**
     * @param list<string> $ids
     * @param list<array{key: string, path: string, field: string, value: mixed}> $out
     */
    private static function walk(mixed $node, string $path, array $ids, array &$out): void
    {
        if (!is_array($node)) {
            return;
        }
        if (array_is_list($node)) {
            foreach ($node as $i => $child) {
                self::walk($child, "{$path}/{$i}", $ids, $out);
            }
            return;
        }
        $own = is_string($node['id'] ?? null) ? $node['id'] : (is_string($node['buildingId'] ?? null) ? $node['buildingId'] : null);
        $here = $own === null ? $ids : [...$ids, $own];
        if (($node['kind'] ?? null) === 'sign') {
            foreach (array_keys(self::FIELDS) as $field) {
                if (array_key_exists($field, $node)) {
                    $out[] = ['key' => implode('/', $here) . ".{$field}", 'path' => "{$path}/{$field}", 'field' => $field, 'value' => $node[$field]];
                }
            }
        }
        foreach ($node as $k => $v) {
            if (is_array($v)) {
                self::walk($v, "{$path}/{$k}", $here, $out);
            }
        }
    }

    /**
     * Os problemas das referências a arquivo das placas, conforme quem publica.
     *
     * @param list<array{name: string, file: string, kind: string}> $assets o manifesto
     * @param array{kind: string, base?: mixed} $context platform, tenant, overlay ou copy (com o curso da plataforma de origem em base)
     * @return list<array{code: string, path: string}>
     */
    public static function problems(mixed $doc, array $assets, array $context): array
    {
        $byName = array_column($assets, null, 'name');
        $inherited = [];
        if (in_array($context['kind'], ['overlay', 'copy'], true)) {
            foreach (self::signRefs($context['base'] ?? null) as $r) {
                if (is_string($r['value'])) {
                    $inherited["{$r['key']}={$r['value']}"] = true;
                }
            }
        }
        $problems = [];
        foreach (self::signRefs($doc) as $ref) {
            $value = $ref['value'];
            if (!is_string($value)) {
                continue;
            }
            if (!str_starts_with($value, self::PREFIX)) {
                if (preg_match(self::FILE_ID, $value) !== 1) {
                    $problems[] = ['code' => 'FILE_ID_INVALID', 'path' => $ref['path']];
                }
                continue;
            }
            $allowed = $context['kind'] === 'platform' || (in_array($context['kind'], ['overlay', 'copy'], true) && isset($inherited["{$ref['key']}={$value}"]));
            if (!$allowed) {
                $problems[] = ['code' => 'PUBLIC_ASSET_NOT_ALLOWED', 'path' => $ref['path']];
                continue;
            }
            $name = substr($value, strlen(self::PREFIX));
            $asset = preg_match(self::NAME, $name) === 1 ? ($byName[$name] ?? null) : null;
            if ($asset === null) {
                $problems[] = ['code' => 'PUBLIC_ASSET_UNKNOWN', 'path' => $ref['path']];
            } elseif (!in_array($asset['kind'], self::FIELDS[$ref['field']], true)) {
                $problems[] = ['code' => 'PUBLIC_ASSET_KIND', 'path' => $ref['path']];
            }
        }
        return $problems;
    }
}

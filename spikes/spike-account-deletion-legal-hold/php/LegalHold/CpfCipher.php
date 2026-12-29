<?php
declare(strict_types=1);

namespace Spike\LegalHold;

use RuntimeException;

/**
 * O CPF do responsável cifrado com o sodium do PHP 8.2 (secretbox: XSalsa20-Poly1305), sem custo nem serviço externo.
 * A chave (32 bytes em base64) fica no arquivo de ambiente, fora do webroot; no banco, só o nonce e o texto cifrado.
 * Um vazamento do banco sem o arquivo de ambiente não expõe o CPF. A demo, sem a chave no ambiente, sorteia uma por
 * sessão.
 */
final class CpfCipher
{
    private function __construct(private readonly string $key)
    {
    }

    public static function fromBase64(string $key): self
    {
        $raw = base64_decode($key, true);
        if ($raw === false || strlen($raw) !== SODIUM_CRYPTO_SECRETBOX_KEYBYTES) {
            throw new RuntimeException('CPF_KEY_INVALID');
        }
        return new self($raw);
    }

    public static function newKey(): string
    {
        return base64_encode(sodium_crypto_secretbox_keygen());
    }

    public function encrypt(string $cpf): string
    {
        $digits = (string) preg_replace('/\D/', '', $cpf);
        $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
        return base64_encode($nonce . sodium_crypto_secretbox($digits, $nonce, $this->key));
    }

    public function decrypt(string $stored): string
    {
        $raw = base64_decode($stored, true);
        if ($raw === false || strlen($raw) <= SODIUM_CRYPTO_SECRETBOX_NONCEBYTES) {
            throw new RuntimeException('CPF_CIPHER_INVALID');
        }
        $plain = sodium_crypto_secretbox_open(substr($raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), substr($raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), $this->key);
        if ($plain === false) {
            throw new RuntimeException('CPF_CIPHER_INVALID');
        }
        return $plain;
    }
}

<?php
declare(strict_types=1);

namespace Spike\Subs;

use RuntimeException;

/**
 * A chave da instituição no gateway cifrada com o sodium do PHP 8.2 (secretbox), como na US89 e no CPF da US100 (ADR-043: a
 * chave de cada instituição cifrada; a chave mestra no arquivo de ambiente). No banco, só o nonce e o texto cifrado.
 */
final class KeyCipher
{
    private function __construct(private readonly string $key)
    {
    }

    public static function fromBase64(string $key): self
    {
        $raw = base64_decode($key, true);
        if ($raw === false || strlen($raw) !== SODIUM_CRYPTO_SECRETBOX_KEYBYTES) {
            throw new RuntimeException('CIPHER_KEY_INVALID');
        }
        return new self($raw);
    }

    public static function newKey(): string
    {
        return base64_encode(sodium_crypto_secretbox_keygen());
    }

    public function encrypt(string $plain): string
    {
        $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
        return base64_encode($nonce . sodium_crypto_secretbox($plain, $nonce, $this->key));
    }

    public function decrypt(string $stored): string
    {
        $raw = base64_decode($stored, true);
        if ($raw === false || strlen($raw) <= SODIUM_CRYPTO_SECRETBOX_NONCEBYTES) {
            throw new RuntimeException('CIPHER_INVALID');
        }
        $plain = sodium_crypto_secretbox_open(substr($raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), substr($raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), $this->key);
        if ($plain === false) {
            throw new RuntimeException('CIPHER_INVALID');
        }
        return $plain;
    }
}

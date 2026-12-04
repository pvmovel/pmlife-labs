<?php
declare(strict_types=1);

// Autoload da PoC: Poc\ImageSign\<Classe> ➔ php/Signs/<Classe>.php. Sem Composer (hospedagem compartilhada).
spl_autoload_register(static function (string $class): void {
    $prefix = 'Poc\\ImageSign\\';
    if (str_starts_with($class, $prefix)) {
        $file = __DIR__ . '/Signs/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
        if (is_file($file)) {
            require $file;
        }
    }
});

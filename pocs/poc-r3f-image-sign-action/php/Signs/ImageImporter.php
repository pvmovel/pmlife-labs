<?php
declare(strict_types=1);

namespace Poc\ImageSign;

use Throwable;

/**
 * A imagem da placa entra na biblioteca da instituição, por envio ou por link, sempre na mesma ordem:
 * 1. o tamanho (vazio ou mais de 5 MB recusa) e o tipo pelos primeiros bytes (só JPEG, PNG, WebP e GIF);
 * 2. a regravação pelo GD (sem metadados, lado maior até 1024 px);
 * 3. a reserva atômica na cota, com o tamanho REGRAVADO (o que de fato vai para o disco);
 * 4. a gravação fora do webroot e o registro; se algo falhar aqui, a reserva volta e o arquivo é apagado.
 * No link, antes de tudo, o LinkFetcher baixa com as travas contra SSRF.
 */
final class ImageImporter
{
    public const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

    public function __construct(
        private readonly ImageSniffer $sniffer,
        private readonly ImageReencoder $reencoder,
        private readonly QuotaStore $quota,
        private readonly DiskStore $disk,
        private readonly ImageRecords $records,
        private readonly ?LinkFetcher $fetcher = null,
    ) {
    }

    /** @return array{id: string, mime: string, size: int, width: int, height: int} */
    public function fromUpload(int $tenantId, string $bytes, string $name): array
    {
        return $this->import($tenantId, $bytes, $name, 'upload');
    }

    /** @return array{id: string, mime: string, size: int, width: int, height: int} */
    public function fromLink(int $tenantId, string $url): array
    {
        if ($this->fetcher === null) {
            throw new SignRejected('LINK_UNAVAILABLE', 503);
        }
        $got = $this->fetcher->fetch($url);
        $name = basename((string) parse_url($got['url'], PHP_URL_PATH)) ?: 'imagem';
        return $this->import($tenantId, $got['bytes'], $name, 'link');
    }

    /** @return array{id: string, mime: string, size: int, width: int, height: int} */
    private function import(int $tenantId, string $bytes, string $name, string $origin): array
    {
        if ($bytes === '') {
            throw new SignRejected('EMPTY_FILE', 422);
        }
        if (strlen($bytes) > self::MAX_SOURCE_BYTES) {
            throw new SignRejected('FILE_TOO_LARGE', 413, ['maxBytes' => self::MAX_SOURCE_BYTES]);
        }
        if ($this->sniffer->detect(substr($bytes, 0, ImageSniffer::HEAD_BYTES)) === null) {
            throw new SignRejected('TYPE_NOT_ALLOWED', 415);
        }
        $image = $this->reencoder->reencode($bytes);
        $size = strlen($image['bytes']);
        if (!$this->quota->reserve($tenantId, $size)) {
            $u = $this->quota->usage($tenantId);
            throw new SignRejected('QUOTA_EXCEEDED', 413, ['usedBytes' => $u['used'], 'quotaBytes' => $u['quota']]);
        }
        $key = null;
        try {
            $key = $this->disk->put($tenantId, $image['bytes']);
            $id = bin2hex(random_bytes(16));
            $this->records->add($tenantId, [
                'id' => $id, 'key' => $key, 'mime' => $image['mime'], 'size' => $size, 'width' => $image['width'],
                'height' => $image['height'], 'sha256' => hash('sha256', $image['bytes']), 'name' => mb_substr($name, 0, 120), 'origin' => $origin,
            ]);
        } catch (Throwable $e) {
            $this->quota->release($tenantId, $size);
            if ($key !== null) {
                $this->disk->delete($tenantId, $key);
            }
            throw $e;
        }
        return ['id' => $id, 'mime' => $image['mime'], 'size' => $size, 'width' => $image['width'], 'height' => $image['height']];
    }
}

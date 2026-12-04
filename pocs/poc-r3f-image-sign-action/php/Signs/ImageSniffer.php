<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/**
 * O tipo da imagem pelos primeiros bytes (a assinatura), nunca pela extensão nem pelo Content-Type de quem envia. A
 * mesma regra do navegador (src/Domain/ImageCheck.ts), provada pelos mesmos casos (cases/image-heads.json). Só JPEG,
 * PNG, WebP e GIF: o SVG fica de fora (pode levar script), e o PDF é arquivo da ação, não imagem.
 */
final class ImageSniffer
{
    public const HEAD_BYTES = 16;

    public function detect(string $head): ?string
    {
        if (str_starts_with($head, "\xFF\xD8\xFF")) {
            return 'image/jpeg';
        }
        if (str_starts_with($head, "\x89PNG\r\n\x1A\n")) {
            return 'image/png';
        }
        if (str_starts_with($head, 'GIF87a') || str_starts_with($head, 'GIF89a')) {
            return 'image/gif';
        }
        if (str_starts_with($head, 'RIFF') && substr($head, 8, 4) === 'WEBP') {
            return 'image/webp';
        }
        return null;
    }
}

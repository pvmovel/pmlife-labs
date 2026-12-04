<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/**
 * A imagem regravada pelo GD: o servidor guarda os pixels, não o arquivo de quem enviou. Com isso:
 * - os metadados somem (o EXIF de uma foto, com a localização do GPS, e qualquer coisa escondida depois da imagem);
 * - o lado maior fica em até 1024 px (a textura cabe no orçamento do celular, US56);
 * - do GIF animado fica só o 1º quadro (é o que o GD lê);
 * - a saída é WebP quando o GD tem (com a transparência); sem WebP, PNG quando há transparência, JPEG quando não há.
 *
 * Antes de decodificar, o tamanho declarado no cabeçalho é conferido: uma imagem pequena no disco que declara 20.000 ×
 * 20.000 px (uma "bomba" de memória) é recusada sem ser aberta. Sem o GD, a regravação recusa (falha fechada).
 */
final class ImageReencoder
{
    public const MAX_SIDE = 1024;
    public const MAX_PIXELS = 40_000_000;

    public static function available(): bool
    {
        return function_exists('imagecreatefromstring');
    }

    /**
     * @return array{bytes: string, mime: string, width: int, height: int}
     * @throws SignRejected IMAGE_PROCESSING_UNAVAILABLE, IMAGE_TOO_MANY_PIXELS ou IMAGE_INVALID
     */
    public function reencode(string $bytes, int $maxSide = self::MAX_SIDE): array
    {
        if (!self::available()) {
            throw new SignRejected('IMAGE_PROCESSING_UNAVAILABLE', 503);
        }
        $info = @getimagesizefromstring($bytes);
        if ($info === false || $info[0] < 1 || $info[1] < 1) {
            throw new SignRejected('IMAGE_INVALID', 422);
        }
        [$w, $h] = $info;
        if ($w * $h > self::MAX_PIXELS) {
            throw new SignRejected('IMAGE_TOO_MANY_PIXELS', 422, ['width' => $w, 'height' => $h]);
        }
        $source = @imagecreatefromstring($bytes);
        if ($source === false) {
            throw new SignRejected('IMAGE_INVALID', 422);
        }
        $scale = min(1.0, $maxSide / max($w, $h));
        $nw = max(1, (int) round($w * $scale));
        $nh = max(1, (int) round($h * $scale));
        $out = imagecreatetruecolor($nw, $nh);
        imagealphablending($out, false);
        imagesavealpha($out, true);
        imagefill($out, 0, 0, imagecolorallocatealpha($out, 0, 0, 0, 127));
        imagecopyresampled($out, $source, 0, 0, 0, 0, $nw, $nh, $w, $h);
        imagedestroy($source);
        $alpha = in_array($info[2], [IMAGETYPE_PNG, IMAGETYPE_GIF, IMAGETYPE_WEBP], true);
        ob_start();
        if (function_exists('imagewebp')) {
            imagewebp($out, null, 82);
            $mime = 'image/webp';
        } elseif ($alpha) {
            imagepng($out, null, 9);
            $mime = 'image/png';
        } else {
            imagejpeg($out, null, 85);
            $mime = 'image/jpeg';
        }
        $encoded = (string) ob_get_clean();
        imagedestroy($out);
        return ['bytes' => $encoded, 'mime' => $mime, 'width' => $nw, 'height' => $nh];
    }
}

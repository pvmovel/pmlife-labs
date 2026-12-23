<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Visit;

use PDO;
use Spike\PublicVisit\Platform\Institution;

/**
 * O que a visita lê no banco da instituição visitada: só os documentos publicados (a última versão de cada um), os
 * vínculos com os cursos da plataforma e a camada deles. Os rascunhos, as pessoas, as turmas e o progresso não são
 * lidos por nenhuma consulta desta classe.
 */
final class PublishedDocuments
{
    private const HEADQUARTERS_SLUG = 'sede';

    public function __construct(
        private readonly PDO $pdo,
        private readonly Institution $institution,
        private readonly string $database,
        private readonly PlatformCatalog $platform,
    ) {
    }

    /** @return array{source: string, version: int, content: array<string, mixed>} */
    public function headquarters(): array
    {
        $own = $this->latest('headquarters', self::HEADQUARTERS_SLUG);
        if ($own === null) {
            return ['source' => 'platform', 'version' => 0, 'content' => $this->platform->headquarters()];
        }
        return ['source' => 'tenant', 'version' => $own['version'], 'content' => $own['content']];
    }

    /** @return list<array{courseId: string, source: string, version: int, overlayVersion: int|null, title: mixed}> */
    public function courses(): array
    {
        $out = [];
        foreach ($this->links() as $link) {
            $doc = $this->linked($link);
            if ($doc !== null) {
                $out[] = ['courseId' => $link['course_id'], 'source' => 'link', 'version' => $doc['version'], 'overlayVersion' => $doc['overlayVersion'], 'title' => $doc['content']['title'] ?? null];
            }
        }
        $st = $this->pdo->query("SELECT d.slug, d.version, d.content FROM `{$this->database}`.`course_documents` d JOIN (SELECT slug, MAX(version) AS v FROM `{$this->database}`.`course_documents` WHERE kind = 'course' GROUP BY slug) m ON m.slug = d.slug AND m.v = d.version WHERE d.kind = 'course' ORDER BY d.slug");
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $content = json_decode((string) $row['content'], true);
            $out[] = ['courseId' => $this->institution->slug . '.' . $row['slug'], 'source' => 'tenant', 'version' => (int) $row['version'], 'overlayVersion' => null, 'title' => $content['title'] ?? null];
        }
        return $out;
    }

    /** @return array{courseId: string, source: string, version: int, overlayVersion: int|null, content: array<string, mixed>}|null */
    public function course(string $courseId): ?array
    {
        foreach ($this->links() as $link) {
            if ($link['course_id'] === $courseId) {
                $doc = $this->linked($link);
                return $doc === null ? null : ['courseId' => $courseId, 'source' => 'link'] + $doc;
            }
        }
        $prefix = $this->institution->slug . '.';
        if (!str_starts_with($courseId, $prefix)) {
            return null;
        }
        $own = $this->latest('course', substr($courseId, strlen($prefix)));
        return $own === null ? null : ['courseId' => $courseId, 'source' => 'tenant', 'version' => $own['version'], 'overlayVersion' => null, 'content' => $own['content']];
    }

    /** @return list<array{course_id: string, adopted_version: int, overlay_version: int|null}> */
    private function links(): array
    {
        $st = $this->pdo->query("SELECT course_id, adopted_version, overlay_version FROM `{$this->database}`.`course_links` ORDER BY course_id");
        return array_map(static fn (array $r): array => ['course_id' => (string) $r['course_id'], 'adopted_version' => (int) $r['adopted_version'], 'overlay_version' => $r['overlay_version'] === null ? null : (int) $r['overlay_version']], $st->fetchAll(PDO::FETCH_ASSOC));
    }

    /**
     * O curso da plataforma na versão adotada, com a camada da instituição por cima. No PMLife, quem mescla é o
     * `Overlay.php`; aqui basta um `array_replace_recursive`, que mostra o mesmo ponto: a visita vê o curso como os
     * alunos da instituição veem.
     *
     * @param array{course_id: string, adopted_version: int, overlay_version: int|null} $link
     * @return array{version: int, overlayVersion: int|null, content: array<string, mixed>}|null
     */
    private function linked(array $link): ?array
    {
        $base = $this->platform->course($link['course_id'], $link['adopted_version']);
        if ($base === null) {
            return null;
        }
        if ($link['overlay_version'] !== null) {
            $overlay = $this->at('overlay', $link['course_id'], $link['overlay_version']);
            if ($overlay !== null) {
                $base = array_replace_recursive($base, $overlay);
            }
        }
        return ['version' => $link['adopted_version'], 'overlayVersion' => $link['overlay_version'], 'content' => $base];
    }

    /** @return array{version: int, content: array<string, mixed>}|null */
    private function latest(string $kind, string $slug): ?array
    {
        $st = $this->pdo->prepare("SELECT version, content FROM `{$this->database}`.`course_documents` WHERE kind = ? AND slug = ? ORDER BY version DESC LIMIT 1");
        $st->execute([$kind, $slug]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : ['version' => (int) $row['version'], 'content' => json_decode((string) $row['content'], true)];
    }

    /** @return array<string, mixed>|null */
    private function at(string $kind, string $slug, int $version): ?array
    {
        $st = $this->pdo->prepare("SELECT content FROM `{$this->database}`.`course_documents` WHERE kind = ? AND slug = ? AND version = ?");
        $st->execute([$kind, $slug, $version]);
        $content = $st->fetchColumn();
        return $content === false ? null : json_decode((string) $content, true);
    }
}

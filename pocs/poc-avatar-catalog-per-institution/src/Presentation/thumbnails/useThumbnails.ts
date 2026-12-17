// Gera as miniaturas da grade, uma por vez, com o renderizador único (carregado sob demanda: o three.js não entra no
// bundle da página). Os números ficam no painel e em window.__thumbs, que o e2e lê.
import { useEffect, useState } from 'react';
import type { AvatarModel } from '../../Domain/AvatarLook';
import { filesOf } from '../avatarCatalog';
import type { Thumb } from './ThumbnailRenderer';

export interface ThumbStats {
  readonly total: number;
  readonly done: number;
  /** Do pedido do chunk até a última miniatura. */
  readonly ms: number;
  readonly first: number;
  /** Bytes baixados dos GLB e das paletas (Resource Timing). */
  readonly downloaded: number;
  /** A soma das imagens prontas: o peso que as mesmas miniaturas teriam se fossem geradas no build. */
  readonly thumbBytes: number;
  readonly memory: { geometries: number; textures: number } | null;
  readonly unavailable: boolean;
}

declare global {
  interface Window {
    __thumbs?: ThumbStats & { perModel: Record<string, number> };
  }
}

function downloadedBytes(): number {
  return performance
    .getEntriesByType('resource')
    .filter((e) => /\.(glb|png)$/.test(new URL(e.name).pathname))
    .reduce((sum, e) => sum + ((e as PerformanceResourceTiming).encodedBodySize || 0), 0);
}

export function useThumbnails(models: readonly AvatarModel[], enabled = true): { thumbs: Readonly<Record<string, Thumb>>; stats: ThumbStats } {
  const [thumbs, setThumbs] = useState<Record<string, Thumb>>({});
  const [stats, setStats] = useState<ThumbStats>({ total: models.length, done: 0, ms: 0, first: 0, downloaded: 0, thumbBytes: 0, memory: null, unavailable: false });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const urls: string[] = [];
    let renderer: { dispose(): void } | null = null;
    const t0 = performance.now();
    (async () => {
      const { ThumbnailRenderer } = await import('./ThumbnailRenderer');
      // O StrictMode monta, desmonta e monta de novo: a 1ª montagem não pode criar um contexto WebGL que ninguém fecha.
      if (cancelled) return;
      let r: InstanceType<typeof ThumbnailRenderer>;
      try {
        r = new ThumbnailRenderer();
      } catch {
        setStats((s) => ({ ...s, unavailable: true }));
        return;
      }
      renderer = r;
      const perModel: Record<string, number> = {};
      let first = 0;
      let thumbBytes = 0;
      for (const [i, model] of models.entries()) {
        if (cancelled) return;
        const thumb = await r.render(model, filesOf(model));
        urls.push(thumb.url);
        perModel[model.id] = Math.round(thumb.ms);
        thumbBytes += thumb.bytes;
        if (i === 0) first = performance.now() - t0;
        if (cancelled) return;
        setThumbs((all) => ({ ...all, [model.id]: thumb }));
        const next: ThumbStats = {
          total: models.length,
          done: i + 1,
          ms: Math.round(performance.now() - t0),
          first: Math.round(first),
          downloaded: downloadedBytes(),
          thumbBytes,
          memory: r.memory(),
          unavailable: false,
        };
        setStats(next);
        window.__thumbs = { ...next, perModel };
      }
    })().catch(() => setStats((s) => ({ ...s, unavailable: true })));
    return () => {
      cancelled = true;
      renderer?.dispose();
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [models, enabled]);

  return { thumbs, stats };
}

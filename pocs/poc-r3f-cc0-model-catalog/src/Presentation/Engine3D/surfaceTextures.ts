// As texturas do catálogo no 3D (US90). Os arquivos são importados pelo código (import.meta.glob com ?url): o build dá um
// hash a cada um, e o navegador nunca fica com uma versão velha (a regra do cache do PMLife; o Cloudflare segura o
// estático sem hash por 4 h). Cada arquivo é baixado e enviado à GPU uma vez só; cada material usa um clone que
// compartilha a mesma imagem e muda só a repetição.
import { useEffect, useState } from 'react';
import { RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import type { Surface } from '../../Domain/Surfaces';

/** A resolução das texturas: 512 px no computador, 256 px no celular (a qualidade adaptativa da US56). */
export type TextureQuality = 512 | 256;

const URLS = import.meta.glob('../../Content/surfaces/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** A URL (com hash) do arquivo da textura na resolução pedida. */
export function urlOf(file: string, quality: TextureQuality): string {
  const url = URLS[`../../Content/surfaces/${file}-${quality}.webp`];
  if (!url) throw new Error(`textura sem arquivo: ${file}-${quality}.webp`);
  return url;
}

const loader = new TextureLoader();
const cache = new Map<string, Promise<Texture>>();
const loaded = new Map<string, Texture>();

declare global {
  interface Window {
    /** As texturas já enviadas à GPU: quantas e quantos bytes (largura × altura × 4, mais 1/3 dos mipmaps). */
    __textures?: { count: number; gpuBytes: number; files: string[] };
  }
}

function publishStats(): void {
  let gpuBytes = 0;
  for (const t of loaded.values()) {
    const img = t.image as { width?: number; height?: number } | undefined;
    gpuBytes += Math.round((img?.width ?? 0) * (img?.height ?? 0) * 4 * (4 / 3));
  }
  window.__textures = { count: loaded.size, gpuBytes, files: [...loaded.keys()].sort() };
}

/** Baixa a textura uma vez só (as próximas chamadas reusam a mesma promessa). */
function load(url: string): Promise<Texture> {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((t) => {
      t.colorSpace = SRGBColorSpace;
      t.wrapS = RepeatWrapping;
      t.wrapT = RepeatWrapping;
      t.anisotropy = 8;
      loaded.set(url, t);
      publishStats();
      return t;
    });
    cache.set(url, p);
  }
  return p;
}

/** Esquece as texturas carregadas (os testes e a troca de qualidade começam do zero). */
export function forgetTextures(): void {
  for (const t of loaded.values()) t.dispose();
  cache.clear();
  loaded.clear();
  publishStats();
}

/**
 * A textura da superfície, com a repetição pedida, ou `null` enquanto carrega (e para a cor lisa, que não tem arquivo).
 *
 * @remarks
 * Enquanto a textura não chega, quem usa desenha a cor lisa: a cidade nunca fica vazia.
 *
 * @param repeat - Quantas vezes a imagem se repete em u e em v (nas malhas com coordenadas em metros, `1 / tile`).
 */
export function useSurfaceTexture(surface: Surface, quality: TextureQuality, repeat: readonly [number, number]): Texture | null {
  const [base, setBase] = useState<Texture | null>(null);
  const url = surface.file ? urlOf(surface.file, quality) : null;
  useEffect(() => {
    if (!url) {
      setBase(null);
      return;
    }
    let alive = true;
    load(url).then((t) => {
      if (alive) setBase(t);
    });
    return () => {
      alive = false;
    };
  }, [url]);
  const [ru, rv] = repeat;
  const [texture, setTexture] = useState<Texture | null>(null);
  useEffect(() => {
    if (!base || !url || loaded.get(url) !== base) {
      setTexture(null);
      return;
    }
    // O clone compartilha a imagem (a GPU recebe uma vez só) e tem a própria repetição.
    const t = base.clone();
    t.name = surface.id;
    t.repeat.set(ru, rv);
    t.needsUpdate = true;
    setTexture(t);
    return () => t.dispose();
  }, [base, url, ru, rv, surface.id]);
  return texture;
}

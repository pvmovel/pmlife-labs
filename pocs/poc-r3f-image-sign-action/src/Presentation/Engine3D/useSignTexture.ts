// A textura da placa, carregada sob demanda: só quando a placa está na sala aberta, e liberada da memória da placa de
// vídeo (dispose) quando ela sai da cena (sala fechada, placa apagada ou imagem trocada). No celular, a memória de
// textura é o que mais pesa; por isso a imagem também chega regravada pelo servidor em até 1024 px.
import { useEffect, useState } from 'react';
import { SRGBColorSpace, TextureLoader, type Texture } from 'three';

declare global {
  interface Window {
    /** Texturas de placa vivas (carregadas e ainda não liberadas): o e2e confere que trocar a imagem não acumula. */
    __signTextures?: number;
  }
}
const track = (delta: number) => {
  window.__signTextures = (window.__signTextures ?? 0) + delta;
};

export type LoadTexture = (url: string) => Promise<Texture>;

const loader = new TextureLoader();
export const loadTexture: LoadTexture = (url) =>
  loader.loadAsync(url).then((t) => {
    t.colorSpace = SRGBColorSpace;
    return t;
  });

/**
 * A textura do endereço, ou null enquanto carrega (ou se falhar: a placa mostra a moldura vazia).
 *
 * @param url - O endereço da imagem.
 * @param load - Quem carrega (os testes passam um falso).
 */
export function useSignTexture(url: string | undefined, load: LoadTexture = loadTexture): Texture | null {
  const [texture, setTexture] = useState<Texture | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    let alive = true;
    let loaded: Texture | null = null;
    load(url).then(
      (t) => {
        if (alive) {
          loaded = t;
          track(1);
          setTexture(t);
        } else t.dispose();
      },
      () => {
        if (alive) setTexture(null);
      },
    );
    return () => {
      alive = false;
      if (loaded) {
        loaded.dispose();
        track(-1);
      }
      setTexture(null);
    };
  }, [url, load]);
  return texture;
}

// A textura da placa sob demanda: carrega quando a placa entra na cena e é liberada (dispose) quando sai ou quando a
// imagem muda; se a placa sair antes de a imagem chegar, a textura que chega depois também é liberada.
import { renderHook, waitFor } from '@testing-library/react';
import type { Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { useSignTexture, type LoadTexture } from '../Presentation/Engine3D/useSignTexture';

const fakeLoader = () => {
  const made: { url: string; dispose: ReturnType<typeof vi.fn> }[] = [];
  const pending: (() => void)[] = [];
  const load: LoadTexture = (url) =>
    new Promise((resolve) => {
      const t = { url, dispose: vi.fn() };
      made.push(t);
      pending.push(() => resolve(t as unknown as Texture));
    });
  return { load, made, release: () => pending.splice(0).forEach((r) => r()) };
};

describe('useSignTexture', () => {
  it('carrega a imagem e libera a textura ao sair da cena e ao trocar de imagem', async () => {
    const f = fakeLoader();
    const { result, rerender, unmount } = renderHook(({ url }) => useSignTexture(url, f.load), { initialProps: { url: 'a.png' } });
    expect(result.current).toBeNull();
    f.release();
    await waitFor(() => expect(result.current).not.toBeNull());
    rerender({ url: 'b.png' });
    expect(f.made[0].dispose).toHaveBeenCalledTimes(1);
    f.release();
    await waitFor(() => expect((result.current as unknown as { url: string }).url).toBe('b.png'));
    unmount();
    expect(f.made[1].dispose).toHaveBeenCalledTimes(1);
  });

  it('a placa que sai antes de a imagem chegar não deixa a textura na memória', async () => {
    const f = fakeLoader();
    const { unmount } = renderHook(() => useSignTexture('lenta.png', f.load));
    unmount();
    f.release();
    await waitFor(() => expect(f.made[0].dispose).toHaveBeenCalledTimes(1));
  });
});

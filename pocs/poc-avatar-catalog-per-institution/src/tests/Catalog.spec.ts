import { describe, expect, it } from 'vitest';
import { CATALOG, displayName, filesOf } from '../Presentation/avatarCatalog';

describe('o catálogo da plataforma (lido da PoC da US65)', () => {
  it('tem os 44 personagens dos 4 pacotes, com o padrão da plataforma', () => {
    expect(CATALOG.models).toHaveLength(44);
    expect(CATALOG.packs.map((p) => p.id)).toEqual(['kenney', 'kaykit', 'vuena', 'gobkit']);
    expect(CATALOG.models.some((m) => m.id === CATALOG.defaultModel)).toBe(true);
  });

  it('todo personagem tem o GLB e a paleta de 256 px com hash', () => {
    for (const m of CATALOG.models) {
      const f = filesOf(m);
      expect(f.glb).toMatch(/\.glb$/);
      if (m.map) expect(f.map).toMatch(/-256.*\.png$/);
    }
  });

  it('mostra o nome legível', () => {
    expect(displayName('kenney:female-b')).toBe('Female B');
    expect(displayName('kaykit:skeleton-mage')).toBe('Skeleton Mage');
  });
});

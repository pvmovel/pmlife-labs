// As ruas da cidade (US79): todas numa malha só, e as calçadas em outra, um pouco mais largas e mais baixas. Com 1 ou
// com 10 ruas, são 2 draw calls (o orçamento da US56 é de 100 no celular). Desde a US90, cada malha tem a textura da
// cidade (asfalto e calçada de concreto, no padrão), com as coordenadas em metros: as ruas que se cruzam não têm emenda.
import { useEffect, useMemo } from 'react';
import type { Campus } from '../../Domain/Campus';
import { streetVertices } from '../../Domain/Streets';
import type { ResolvedSurfaces, Surface } from '../../Domain/Surfaces';
import { flatGeometry } from './Ground3D';
import { useSurfaceTexture, type TextureQuality } from './surfaceTextures';

/** Largura a mais da calçada, de cada lado da rua. */
const SIDEWALK = 0.6;

function Strip({ name, vertices, surface, quality, fallback }: { name: string; vertices: number[]; surface: Surface; quality: TextureQuality; fallback: string }) {
  const geometry = useMemo(() => flatGeometry(vertices), [vertices]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const map = useSurfaceTexture(surface, quality, [1 / surface.tile, 1 / surface.tile]);
  return (
    <mesh name={name} geometry={geometry} receiveShadow>
      <meshStandardMaterial key={map ? map.uuid : 'liso'} map={map} color={map ? '#ffffff' : (surface.color ?? fallback)} roughness={0.95} />
    </mesh>
  );
}

export function Streets3D({ campus, resolved, quality }: { campus: Campus; resolved: ResolvedSurfaces; quality: TextureQuality }) {
  const streets = useMemo(() => streetVertices(campus, 0, 0.02), [campus]);
  const sidewalks = useMemo(() => streetVertices(campus, SIDEWALK, 0.01), [campus]);
  if (!campus.streets) return null;
  return (
    <group name="tracado">
      <Strip name="calcadas" vertices={sidewalks} surface={resolved.sidewalks} quality={quality} fallback="#8d96a8" />
      <Strip name="ruas" vertices={streets} surface={resolved.streets} quality={quality} fallback="#4a505c" />
    </group>
  );
}

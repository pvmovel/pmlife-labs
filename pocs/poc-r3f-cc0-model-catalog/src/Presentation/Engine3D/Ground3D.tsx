// O chão da cidade (US90): uma malha para o mapa inteiro, na textura do chão, e uma malha por textura de quadra (as
// quadras com a mesma textura se juntam). As coordenadas de textura são em metros, então o desenho continua de uma
// quadra para a outra sem emenda. Na cor lisa, a grade de referência volta, como antes da US90.
import { useEffect, useMemo } from 'react';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { Campus, Footprint } from '../../Domain/Campus';
import { blocksByTexture, planarUVs, rectVertices, type ResolvedSurfaces, type Surface } from '../../Domain/Surfaces';
import { useSurfaceTexture, type TextureQuality } from './surfaceTextures';

/** Uma malha horizontal com as coordenadas de textura em metros e a normal para cima. */
export function flatGeometry(vertices: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  g.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: vertices.length / 3 }, () => [0, 1, 0]).flat(), 3));
  g.setAttribute('uv', new Float32BufferAttribute(planarUVs(vertices), 2));
  return g;
}

/** Uma malha de retângulos com a textura (ou a cor lisa, enquanto ela carrega ou quando não há arquivo). */
function Patch({ name, rects, y, surface, quality, fallback }: { name: string; rects: readonly Footprint[]; y: number; surface: Surface; quality: TextureQuality; fallback: string }) {
  const geometry = useMemo(() => flatGeometry(rectVertices(rects, y)), [rects, y]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const map = useSurfaceTexture(surface, quality, [1 / surface.tile, 1 / surface.tile]);
  return (
    <mesh name={name} geometry={geometry} receiveShadow>
      {/* A key troca o material quando a textura chega: o shader com e sem mapa são diferentes. */}
      <meshStandardMaterial key={map ? map.uuid : 'liso'} map={map} color={map ? '#ffffff' : (surface.color ?? fallback)} roughness={0.95} />
    </mesh>
  );
}

export function Ground3D({ campus, resolved, quality }: { campus: Campus; resolved: ResolvedSurfaces; quality: TextureQuality }) {
  const h = campus.halfSize;
  const whole = useMemo(() => [{ minX: -h, maxX: h, minZ: -h, maxZ: h }], [h]);
  const groups = useMemo(() => [...blocksByTexture(resolved)], [resolved]);
  const side = h * 2;
  return (
    <group name="terreno">
      <Patch name="chao" rects={whole} y={0} surface={resolved.ground} quality={quality} fallback="#3b4a63" />
      {groups.map(([surface, rects]) => (
        <Patch key={surface.id} name={`quadras:${surface.id}`} rects={rects} y={0.005} surface={surface} quality={quality} fallback="#3b4a63" />
      ))}
      {/* A grade de referência só no chão liso e sem ruas, como antes: com textura ou com ruas, ela brigaria com o desenho. */}
      {!resolved.ground.file && !campus.streets && <gridHelper name="grade" args={[side, side / 2, '#66d9e8', '#4c5d7a']} position={[0, 0.01, 0]} />}
    </group>
  );
}

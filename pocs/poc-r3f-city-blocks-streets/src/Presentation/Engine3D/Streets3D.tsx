// As ruas da cidade (US79): todas numa malha só, e as calçadas em outra, um pouco mais largas e mais baixas. Com 1 ou
// com 10 ruas, são 2 draw calls (o orçamento da US56 é de 100 no celular). Os vértices vêm do domínio (streetVertices).
import { useEffect, useMemo } from 'react';
import { BufferGeometry, DoubleSide, Float32BufferAttribute } from 'three';
import type { Campus } from '../../Domain/Campus';
import { streetVertices } from '../../Domain/Streets';

/** Largura a mais da calçada, de cada lado da rua. */
const SIDEWALK = 0.6;

function geometryOf(vertices: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  // Tudo é plano e horizontal: a normal aponta para cima em todos os vértices.
  g.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: vertices.length / 3 }, () => [0, 1, 0]).flat(), 3));
  return g;
}

export function Streets3D({ campus }: { campus: Campus }) {
  const streets = useMemo(() => geometryOf(streetVertices(campus, 0, 0.02)), [campus]);
  const sidewalks = useMemo(() => geometryOf(streetVertices(campus, SIDEWALK, 0.01)), [campus]);
  useEffect(
    () => () => {
      streets.dispose();
      sidewalks.dispose();
    },
    [streets, sidewalks],
  );
  if (!campus.streets) return null;
  return (
    <group name="tracado">
      <mesh name="calcadas" geometry={sidewalks} receiveShadow>
        <meshStandardMaterial color="#8d96a8" roughness={0.9} side={DoubleSide} />
      </mesh>
      <mesh name="ruas" geometry={streets} receiveShadow>
        <meshStandardMaterial color="#4a505c" roughness={0.95} side={DoubleSide} />
      </mesh>
    </group>
  );
}

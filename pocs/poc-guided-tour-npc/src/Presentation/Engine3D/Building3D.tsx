// Um prédio da cidade: a caixa, o nome na fachada da porta e, quando é a parada do tour, o marcador de destaque (um
// losango amarelo que gira em cima). Clicar ou tocar no prédio com sala entra nela (como o E). O texto usa a fonte Inter
// embutida no build: nada vem de outra origem.
import { useRef } from 'react';
import { Text } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import type { Mesh } from 'three';
import labelFont from '@fontsource/inter/files/inter-latin-600-normal.woff?url';
import type { CityBuilding } from '../../Domain/World';

export function Building3D({ building, label, focused, highlighted, onPick }: { building: CityBuilding; label: string; focused: boolean; highlighted: boolean; onPick: () => void }) {
  const [w, h, d] = building.size;
  const [x, z] = building.position;
  const marker = useRef<Mesh>(null);
  useFrame((_, dt) => {
    if (marker.current) marker.current.rotation.y += dt * 1.5;
  });
  const pick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onPick();
  };
  return (
    <group name={`predio:${building.id}`} position={[x, 0, z]}>
      <mesh
        name={`predio:${building.id}:caixa`}
        position={[0, h / 2, 0]}
        castShadow
        receiveShadow
        onClick={pick}
        onPointerOver={() => building.room && (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color={building.color} roughness={0.7} emissive={focused ? '#fab005' : '#000000'} emissiveIntensity={focused ? 0.25 : 0} />
      </mesh>
      {building.room && (
        <mesh position={[0, 1.1, d / 2 + 0.01]}>
          <planeGeometry args={[1.4, 2.2]} />
          <meshStandardMaterial color="#1b1c1f" />
        </mesh>
      )}
      <Text font={labelFont} position={[0, h - 0.5, d / 2 + 0.02]} fontSize={0.45} maxWidth={w - 0.4} anchorX="center" anchorY="middle" textAlign="center" color="#ffffff" outlineWidth={0.02} outlineColor="#000000">
        {label}
      </Text>
      {highlighted && (
        <mesh ref={marker} name={`predio:${building.id}:destaque`} position={[0, h + 1.2, 0]}>
          <octahedronGeometry args={[0.6]} />
          <meshStandardMaterial color="#fab005" emissive="#fab005" emissiveIntensity={0.6} />
        </mesh>
      )}
    </group>
  );
}

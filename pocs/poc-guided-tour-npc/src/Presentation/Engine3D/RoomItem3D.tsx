// Um objeto de parede da sala, só desenhado: o quadro (verde, com o nome) ou o totem (a tela escura com o play). Ele
// acende quando o avatar está no alcance ou quando é o recurso da parada do tour. A posição vem do domínio (wallAnchor).
import { Text } from '@react-three/drei';
import labelFont from '@fontsource/inter/files/inter-latin-600-normal.woff?url';
import { ITEM_DEPTH, WALL_THICKNESS, wallAnchor, type RoomItem } from '../../Domain/World';

const HEIGHT = 1.5;
const CENTER_Y = 1.6;

export function RoomItem3D({ item, halfSize, label, lit }: { item: RoomItem; halfSize: number; label: string; lit: boolean }) {
  const a = wallAnchor(halfSize, item.wall, item.offset, WALL_THICKNESS / 2 + ITEM_DEPTH / 2);
  const w = item.width;
  const front = ITEM_DEPTH / 2 + 0.005;
  return (
    <group name={`objeto:${item.id}`} position={[a.x, CENTER_Y, a.z]} rotation={[0, a.rotationY, 0]}>
      <mesh castShadow>
        <boxGeometry args={[w, HEIGHT, ITEM_DEPTH]} />
        <meshStandardMaterial color={lit ? '#fab005' : '#334155'} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.08, front]}>
        <planeGeometry args={[w - 0.2, HEIGHT - 0.46]} />
        <meshBasicMaterial color={item.kind === 'board' ? '#2b8a3e' : '#0b1120'} />
      </mesh>
      {item.kind === 'totem' && (
        <mesh position={[0, 0.08, front + 0.005]}>
          <circleGeometry args={[0.22, 32]} />
          <meshBasicMaterial color="#e03131" />
        </mesh>
      )}
      <Text font={labelFont} position={[0, -HEIGHT / 2 + 0.17, front]} fontSize={0.13} maxWidth={w - 0.2} anchorX="center" anchorY="middle" textAlign="center" color="#f8fafc">
        {label}
      </Text>
    </group>
  );
}

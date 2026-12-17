// Os objetos do andar em 3D (US76): o quadro de texto na parede, a mesa da estação e o elevador. O elevador é uma
// porta de metal numa parede, com o visor do andar em cima e o botão de chamar ao lado; clicar ou tocar nele abre o
// menu dos andares (como o E). A posição vem do wallAnchor, a mesma conta do editor do mundo. O texto usa a fonte
// Inter do build: nada vem de outra origem.
import { Billboard, Text } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import labelFont from '@fontsource/inter/files/inter-latin-600-normal.woff?url';
import { BOARD_DEPTH, ELEVATOR_DEPTH, ELEVATOR_HEIGHT, ELEVATOR_WIDTH, WALL_THICKNESS, wallAnchor, type Board, type Elevator, type Station } from '../../Domain/Room';

export function Board3D({ board, halfSize, text }: { board: Board; halfSize: number; text: string }) {
  const a = wallAnchor(halfSize, board.wall, board.offset, WALL_THICKNESS / 2 + BOARD_DEPTH / 2);
  return (
    <group name={`item:${board.id}`} position={[a.x, 1.6, a.z]} rotation={[0, a.rotationY, 0]}>
      <mesh castShadow>
        <boxGeometry args={[board.width, 1.2, BOARD_DEPTH]} />
        <meshStandardMaterial color="#f1f3f5" roughness={0.6} />
      </mesh>
      <Text font={labelFont} position={[0, 0, BOARD_DEPTH / 2 + 0.005]} fontSize={0.16} maxWidth={board.width - 0.25} anchorX="center" anchorY="middle" textAlign="center" color="#1b1c1f">
        {text}
      </Text>
    </group>
  );
}

/** A mesa de uma estação, com o nome por cima. */
export function Station3D({ station, label }: { station: Station; label: string }) {
  const [w, h, d] = station.size;
  return (
    <group name={`item:${station.id}`} position={[station.position[0], 0, station.position[1]]}>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color="#1971c2" roughness={0.6} />
      </mesh>
      {/* O nome sempre de frente para a câmera: chegando de elevador, o aluno vê a mesa pelo outro lado. */}
      <Billboard position={[0, h + 0.35, 0]}>
        <Text font={labelFont} fontSize={0.22} anchorX="center" anchorY="middle" color="#f8fafc" outlineWidth={0.02} outlineColor="#1b1c1f">
          {label}
        </Text>
      </Billboard>
    </group>
  );
}

/**
 * O elevador: a moldura, as duas folhas da porta, o visor com o andar atual e o botão de chamar. Destacado (o aviso de
 * proximidade aparece), a moldura acende.
 */
export function Elevator3D({ elevator, halfSize, floorLabel, highlighted, onPick }: { elevator: Elevator; halfSize: number; floorLabel: string; highlighted: boolean; onPick: () => void }) {
  const a = wallAnchor(halfSize, elevator.wall, elevator.offset, WALL_THICKNESS / 2 + ELEVATOR_DEPTH / 2);
  const front = ELEVATOR_DEPTH / 2 + 0.005;
  const leaf = (ELEVATOR_WIDTH - 0.3) / 2;
  const pick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onPick();
  };
  return (
    <group
      name="item:elevator"
      position={[a.x, 0, a.z]}
      rotation={[0, a.rotationY, 0]}
      onClick={pick}
      onPointerOver={() => (document.body.style.cursor = 'pointer')}
      onPointerOut={() => (document.body.style.cursor = '')}
    >
      <mesh position={[0, ELEVATOR_HEIGHT / 2, 0]} castShadow>
        <boxGeometry args={[ELEVATOR_WIDTH, ELEVATOR_HEIGHT, ELEVATOR_DEPTH]} />
        <meshStandardMaterial color={highlighted ? '#fab005' : '#495057'} metalness={0.4} roughness={0.4} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[(side * (leaf + 0.02)) / 2, (ELEVATOR_HEIGHT - 0.3) / 2, front]}>
          <planeGeometry args={[leaf, ELEVATOR_HEIGHT - 0.45]} />
          <meshStandardMaterial color="#ced4da" metalness={0.7} roughness={0.25} />
        </mesh>
      ))}
      <mesh position={[0, ELEVATOR_HEIGHT - 0.14, front + 0.002]}>
        <planeGeometry args={[0.9, 0.2]} />
        <meshBasicMaterial color="#0b1120" />
      </mesh>
      <Text font={labelFont} position={[0, ELEVATOR_HEIGHT - 0.14, front + 0.006]} fontSize={0.12} anchorX="center" anchorY="middle" color="#69db7c">
        {floorLabel}
      </Text>
      <mesh position={[ELEVATOR_WIDTH / 2 + 0.25, 1.2, -ELEVATOR_DEPTH / 2 + 0.03]}>
        <boxGeometry args={[0.18, 0.3, 0.06]} />
        <meshStandardMaterial color="#343a40" />
      </mesh>
      <mesh position={[ELEVATOR_WIDTH / 2 + 0.25, 1.2, -ELEVATOR_DEPTH / 2 + 0.065]}>
        <circleGeometry args={[0.045, 20]} />
        <meshBasicMaterial color={highlighted ? '#fab005' : '#e9ecef'} />
      </mesh>
    </group>
  );
}

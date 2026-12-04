// Os objetos da sala em 3D (US81): a placa de imagem e o quadro de texto, cada um na parede ou em pé no chão (a posição
// vem do wallAnchor ou do centro e da frente, como na US75). A placa mostra a imagem da biblioteca numa moldura, com a
// proporção da imagem; perto dela, a placa com ação ganha a moldura amarela. Clicar ou tocar na placa com ação faz o
// mesmo que o E. O texto usa a fonte Inter do build: nada vem de outra origem.
import { Text } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import labelFont from '@fontsource/inter/files/inter-latin-600-normal.woff?url';
import { FLOOR_DEPTH, facingRotation, isActionSign, placementOf, SIGN_DEPTH, WALL_THICKNESS, wallAnchor, type RoomItem, type Station } from '../../Domain/Room';
import { useSignTexture } from './useSignTexture';

const BOARD_DEPTH = 0.05;
/** A placa fica entre 0,3 m e 1,8 m de altura, com a proporção da imagem. */
export const signHeight = (width: number, aspect: number): number => Math.min(1.8, Math.max(0.3, width * aspect));

/** A face da placa (a moldura e a imagem), com a frente em +z. */
function SignFace({ width, height, url, highlighted }: { width: number; height: number; url?: string; highlighted: boolean }) {
  const texture = useSignTexture(url);
  const frame = 0.06;
  return (
    <>
      <mesh castShadow>
        <boxGeometry args={[width + frame * 2, height + frame * 2, SIGN_DEPTH]} />
        <meshStandardMaterial color={highlighted ? '#fab005' : '#334155'} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0, SIGN_DEPTH / 2 + 0.004]} name="sign-image">
        <planeGeometry args={[width, height]} />
        {/* A key troca o material inteiro: só mudar o map de um material já compilado deixa a placa preta (o shader não
            é recompilado com a textura). */}
        {texture ? <meshBasicMaterial key={texture.uuid} map={texture} transparent toneMapped={false} /> : <meshBasicMaterial key="vazia" color="#cbd5e1" />}
      </mesh>
    </>
  );
}

/** O quadro de texto (na parede) ou a face da placa de aviso (no chão), com a frente em +z. */
function BoardFace({ width, height, text }: { width: number; height: number; text: string }) {
  return (
    <>
      <mesh castShadow>
        <boxGeometry args={[width, height, BOARD_DEPTH]} />
        <meshStandardMaterial color="#f1f3f5" roughness={0.6} />
      </mesh>
      <Text font={labelFont} position={[0, 0, BOARD_DEPTH / 2 + 0.005]} fontSize={0.16} maxWidth={width - 0.25} anchorX="center" anchorY="middle" textAlign="center" color="#1b1c1f">
        {text}
      </Text>
    </>
  );
}

interface ItemProps {
  item: RoomItem;
  halfSize: number;
  /** O texto do quadro (a placa usa a imagem). */
  label: string;
  /** A imagem da placa: o endereço e a proporção altura/largura. */
  image?: { url: string; aspect: number };
  highlighted: boolean;
  onPick: () => void;
}

export function RoomItem3D({ item, halfSize, label, image, highlighted, onPick }: ItemProps) {
  const floor = placementOf(item) === 'floor';
  const sign = item.kind === 'sign';
  const pick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onPick();
  };
  const pointer = isActionSign(item) ? { onClick: pick, onPointerOver: () => (document.body.style.cursor = 'pointer'), onPointerOut: () => (document.body.style.cursor = '') } : {};
  const name = `item:${item.id}:${floor ? 'floor' : 'wall'}`;
  const height = sign ? signHeight(item.width, image?.aspect ?? 1) : 1.2;
  const face = sign ? <SignFace width={item.width} height={height} url={image?.url} highlighted={highlighted} /> : <BoardFace width={item.width} height={floor ? 0.8 : 1.2} text={label} />;
  if (!floor) {
    const inset = WALL_THICKNESS / 2 + (sign ? SIGN_DEPTH : BOARD_DEPTH) / 2;
    const a = wallAnchor(halfSize, item.wall ?? 'north', item.offset ?? 0, inset);
    return (
      <group name={name} position={[a.x, Math.max(1.6, height / 2 + 0.5), a.z]} rotation={[0, a.rotationY, 0]} {...pointer}>
        {face}
      </group>
    );
  }
  // No chão: o pedestal (o que o avatar não atravessa), o poste e, em cima, a placa.
  const top = 1.0 + height / 2;
  return (
    <group name={name} position={[item.x ?? 0, 0, item.z ?? 0]} rotation={[0, facingRotation(item.facing ?? 'south'), 0]} {...pointer}>
      <mesh position={[0, 0.05, 0]} receiveShadow castShadow>
        <boxGeometry args={[item.width, 0.1, FLOOR_DEPTH]} />
        <meshStandardMaterial color="#495057" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.5, 0]} castShadow>
        <cylinderGeometry args={[0.05, 0.05, 1.0, 12]} />
        <meshStandardMaterial color="#868e96" />
      </mesh>
      <group position={[0, top, 0.03]}>{face}</group>
    </group>
  );
}

/** A mesa de uma estação (o obstáculo e o alvo das missões, como no produto), com o nome por cima. */
export function Station3D({ station, label }: { station: Station; label: string }) {
  const [w, h, d] = station.size;
  return (
    <group name={`estacao:${station.id}`} position={[station.position[0], 0, station.position[1]]}>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color="#1971c2" roughness={0.6} />
      </mesh>
      <Text font={labelFont} position={[0, h + 0.35, 0]} fontSize={0.22} anchorX="center" anchorY="middle" color="#f8fafc" outlineWidth={0.02} outlineColor="#1b1c1f">
        {label}
      </Text>
    </group>
  );
}

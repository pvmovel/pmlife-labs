// O mundo 3D, carregado com React.lazy num chunk próprio: a cidade (o chão e os prédios) ou, dentro de um prédio, a
// sala (as paredes e os objetos). O avatar, a colisão, a proximidade e a câmera são os do campus do produto. O teleporte
// do tour troca o lugar e o `spawn`: o avatar e a câmera vão para lá sem recriar o Canvas (o contexto WebGL continua).
import { useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { KeyboardControls } from '@react-three/drei';
import { cameraTarget } from '../../Domain/FollowCamera';
import type { AvatarState, MoveInput } from '../../Domain/Movement';
import { buildingOf, cityAsCampus, cityOf, DOOR_HALF_WIDTH, roomAsCampus, WALL_THICKNESS, type Place, type Room, type World } from '../../Domain/World';
import { Building3D } from './Building3D';
import { KEY_MAP } from './controls';
import { KeyboardAvatar } from './KeyboardAvatar';
import { ProximityTrigger } from './ProximityTrigger';
import { RoomItem3D } from './RoomItem3D';
import { ThirdPersonCamera } from './ThirdPersonCamera';

const WALL_HEIGHT = 3;

/** Para onde o avatar vai: `key` muda a cada teleporte (o mesmo lugar duas vezes também conta). */
export interface Spawn {
  readonly at: AvatarState;
  readonly key: number;
}

interface Props {
  world: World;
  place: Place;
  spawn: Spawn;
  labelOf: (key: string) => string;
  ariaLabel: string;
  /** O prédio (na cidade) ou o objeto (na sala) que a parada do tour destaca. */
  highlightId: string | null;
  nearbyId: string | null;
  onNearbyChange: (id: string | null) => void;
  /** Clique ou toque num prédio. */
  onPick: (buildingId: string) => void;
  /** Durante o teleporte (e com a boas-vindas aberta) o avatar não anda. */
  active: boolean;
  touchInput?: () => MoveInput;
  onFrame?: () => void;
}

function FrameCounter({ onFrame }: { onFrame?: () => void }) {
  useFrame(() => onFrame?.());
  return null;
}

/** Leva o avatar e a câmera para o `spawn` a cada teleporte. */
function Spawner({ spawn, stateRef, bounds }: { spawn: Spawn; stateRef: MutableRefObject<AvatarState>; bounds?: number }) {
  const camera = useThree((s) => s.camera);
  // Antes do próximo quadro: o avatar nunca anda um passo no lugar novo com a posição do lugar de antes.
  useLayoutEffect(() => {
    stateRef.current = { ...spawn.at };
    const c = cameraTarget(spawn.at);
    const clamp = (v: number) => (bounds === undefined ? v : Math.max(-bounds, Math.min(bounds, v)));
    camera.position.set(clamp(c.x), c.y, clamp(c.z));
  }, [spawn, stateRef, camera, bounds]);
  return null;
}

function Walls({ room }: { room: Room }) {
  const h = room.halfSize;
  const side = h * 2;
  const leftLen = room.doorX - DOOR_HALF_WIDTH + h;
  const rightLen = h - (room.doorX + DOOR_HALF_WIDTH);
  const wall = (key: string, position: [number, number, number], size: [number, number, number]) => (
    <mesh key={key} name={`parede-${key}`} position={position} receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color="#e9ecef" roughness={0.9} />
    </mesh>
  );
  return (
    <>
      <mesh name="piso-da-sala" rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[side, side]} />
        <meshStandardMaterial color="#8d6e63" roughness={0.8} />
      </mesh>
      {wall('norte', [0, WALL_HEIGHT / 2, -h], [side, WALL_HEIGHT, WALL_THICKNESS])}
      {wall('oeste', [-h, WALL_HEIGHT / 2, 0], [WALL_THICKNESS, WALL_HEIGHT, side])}
      {wall('leste', [h, WALL_HEIGHT / 2, 0], [WALL_THICKNESS, WALL_HEIGHT, side])}
      {wall('sul-esquerda', [-h + leftLen / 2, WALL_HEIGHT / 2, h], [leftLen, WALL_HEIGHT, WALL_THICKNESS])}
      {wall('sul-direita', [h - rightLen / 2, WALL_HEIGHT / 2, h], [rightLen, WALL_HEIGHT, WALL_THICKNESS])}
    </>
  );
}

export default function WorldCanvas({ world, place, spawn, labelOf, ariaLabel, highlightId, nearbyId, onNearbyChange, onPick, active, touchInput, onFrame }: Props) {
  const city = cityOf(world, place.city)!;
  const room = buildingOf(city, place.room)?.room;
  const campus = useMemo(() => (room ? roomAsCampus(room) : cityAsCampus(city)), [room, city]);
  const stateRef = useRef<AvatarState>({ ...spawn.at });
  const bounds = room ? room.halfSize - 0.4 : undefined;
  const start = cameraTarget(spawn.at);
  return (
    <KeyboardControls map={KEY_MAP}>
      <Canvas data-testid="world-canvas" shadows dpr={[1, 2]} camera={{ position: [start.x, start.y, start.z], fov: 60 }} role="img" aria-label={ariaLabel}>
        <color attach="background" args={[room ? '#1b1c1f' : '#a5d8ff']} />
        <ambientLight intensity={0.8} />
        {room ? (
          <>
            <pointLight position={[0, WALL_HEIGHT - 0.3, 0]} intensity={30} distance={room.halfSize * 4} />
            <Walls room={room} />
            {room.items.map((it) => (
              <RoomItem3D key={it.id} item={it} halfSize={room.halfSize} label={labelOf(it.labelKey)} lit={it.id === nearbyId || it.id === highlightId} />
            ))}
          </>
        ) : (
          <>
            <directionalLight position={[10, 20, 10]} intensity={1.6} castShadow />
            <mesh name="chao" rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[city.halfSize * 2, city.halfSize * 2]} />
              <meshStandardMaterial color="#8ce99a" roughness={1} />
            </mesh>
            {city.buildings.map((b) => (
              <Building3D key={b.id} building={b} label={labelOf(b.labelKey)} focused={b.id === nearbyId && !!b.room} highlighted={b.id === highlightId} onPick={() => onPick(b.id)} />
            ))}
          </>
        )}
        <Spawner spawn={spawn} stateRef={stateRef} bounds={bounds} />
        <KeyboardAvatar campus={campus} active={active} stateRef={stateRef} touchInput={touchInput} />
        <ProximityTrigger campus={campus} stateRef={stateRef} onChange={onNearbyChange} />
        <ThirdPersonCamera stateRef={stateRef} bounds={bounds} />
        <FrameCounter onFrame={onFrame} />
      </Canvas>
    </KeyboardControls>
  );
}

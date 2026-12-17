// O andar em 3D (US76), carregado com React.lazy num chunk próprio. Só o andar atual é desenhado: trocar de andar troca
// a sala dentro do MESMO Canvas (sem recriar o WebGL) e põe o avatar na frente do elevador. O domínio converte a sala
// num mini-campus, e o avatar, a colisão, a proximidade e a câmera são os da sala do produto. Com o menu do elevador
// aberto, o Canvas para de desenhar (frameloop "never").
import { Suspense, useEffect, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Vector3 } from 'three';
import { KeyboardControls } from '@react-three/drei';
import { cameraTarget } from '../../Domain/FollowCamera';
import type { AvatarState, MoveInput } from '../../Domain/Movement';
import { DOOR_HALF_WIDTH, roomAsCampus, WALL_THICKNESS, type Elevator, type Room } from '../../Domain/Room';
import { KEY_MAP } from './controls';
import { KeyboardAvatar } from './KeyboardAvatar';
import { ProximityTrigger } from './ProximityTrigger';
import { ThirdPersonCamera } from './ThirdPersonCamera';
import { Board3D, Elevator3D, Station3D } from './RoomItems3D';

const WALL_HEIGHT = 3;

/** Onde o avatar aparece; um `seq` novo o põe lá de novo (a chegada pelo elevador). */
export interface Spawn {
  readonly at: { readonly x: number; readonly z: number; readonly heading: number };
  readonly seq: number;
}

interface Props {
  room: Room;
  elevator?: Elevator;
  spawn: Spawn;
  /** O nome do andar no visor do elevador. */
  floorLabel: string;
  labelOf: (key: string) => string;
  ariaLabel: string;
  /** Com o menu aberto, a cena não desenha nem anda. */
  paused: boolean;
  nearbyId: string | null;
  onNearbyChange: (id: string | null) => void;
  /** Clique ou toque no elevador. */
  onPickElevator: () => void;
  touchInput?: () => MoveInput;
  onFrame?: () => void;
}

declare global {
  interface Window {
    /** Os objetos DESENHADOS no andar (os quadros, as mesas e o elevador), lidos do grafo do three.js. */
    __items?: string[];
    /** O avatar no último quadro (o e2e confere a chegada na frente do elevador). */
    __avatar?: AvatarState;
    /** O centro da porta do elevador na tela, em pixels da janela (o e2e toca nele, como um dedo). */
    __elevatorAt?: { x: number; y: number } | null;
    /** Draw calls do último quadro (o orçamento da US56: até 100 no celular). */
    __drawCalls?: number;
  }
}

function FrameCounter({ onFrame }: { onFrame?: () => void }) {
  useFrame(() => onFrame?.());
  return null;
}

/** Publica os objetos que a cena montou, lendo o grafo do three.js, e a posição do avatar. */
function SceneProbe({ stateRef }: { stateRef: MutableRefObject<AvatarState> }) {
  const seen = useRef('');
  const point = useRef(new Vector3());
  useFrame(({ scene, camera, gl }) => {
    window.__avatar = stateRef.current;
    window.__drawCalls = gl.info.render.calls;
    const elevator = scene.getObjectByName('item:elevator');
    if (elevator) {
      const rect = gl.domElement.getBoundingClientRect();
      const p = elevator.localToWorld(point.current.set(0, 1.2, 0)).project(camera);
      window.__elevatorAt = { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
    } else window.__elevatorAt = null;
    const names: string[] = [];
    scene.traverse((o) => {
      if (o.name.startsWith('item:')) names.push(o.name.slice('item:'.length));
    });
    const key = names.sort().join(',');
    if (key !== seen.current) {
      seen.current = key;
      window.__items = names;
    }
  });
  useEffect(() => () => void (window.__items = []), []);
  return null;
}

/** A chegada: o avatar vai para o ponto, e a câmera vai junto, sem atravessar a sala (sem a suavização). */
function Spawner({ spawn, stateRef, bounds }: { spawn: Spawn; stateRef: MutableRefObject<AvatarState>; bounds: number }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    stateRef.current = { ...spawn.at };
    const c = cameraTarget(spawn.at);
    const clamp = (v: number) => Math.max(-bounds, Math.min(bounds, v));
    camera.position.set(clamp(c.x), c.y, clamp(c.z));
    camera.lookAt(spawn.at.x, 1.2, spawn.at.z);
  }, [spawn, stateRef, camera, bounds]);
  return null;
}

/** As paredes do andar: a sul tem o vão da porta só no térreo. */
function Walls({ room }: { room: Room }) {
  const h = room.halfSize;
  const side = h * 2;
  const wall = (key: string, position: [number, number, number], size: [number, number, number]) => (
    <mesh key={key} name={`parede-${key}`} position={position} receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color="#e9ecef" roughness={0.9} />
    </mesh>
  );
  const south =
    room.doorX === null
      ? [wall('sul', [0, WALL_HEIGHT / 2, h], [side, WALL_HEIGHT, WALL_THICKNESS])]
      : (() => {
          const leftLen = room.doorX - DOOR_HALF_WIDTH + h;
          const rightLen = h - (room.doorX + DOOR_HALF_WIDTH);
          return [wall('sul-esquerda', [-h + leftLen / 2, WALL_HEIGHT / 2, h], [leftLen, WALL_HEIGHT, WALL_THICKNESS]), wall('sul-direita', [h - rightLen / 2, WALL_HEIGHT / 2, h], [rightLen, WALL_HEIGHT, WALL_THICKNESS])];
        })();
  return (
    <>
      <mesh name="piso" rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[side, side]} />
        <meshStandardMaterial color="#8d6e63" roughness={0.8} />
      </mesh>
      {room.doorX !== null && (
        <mesh name="item:door" position={[room.doorX, 0.01, h - 0.3]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[DOOR_HALF_WIDTH * 2, 0.6]} />
          <meshBasicMaterial color="#1c7ed6" />
        </mesh>
      )}
      {wall('norte', [0, WALL_HEIGHT / 2, -h], [side, WALL_HEIGHT, WALL_THICKNESS])}
      {wall('oeste', [-h, WALL_HEIGHT / 2, 0], [WALL_THICKNESS, WALL_HEIGHT, side])}
      {wall('leste', [h, WALL_HEIGHT / 2, 0], [WALL_THICKNESS, WALL_HEIGHT, side])}
      {south}
    </>
  );
}

export default function RoomCanvas({ room, elevator, spawn, floorLabel, labelOf, ariaLabel, paused, nearbyId, onNearbyChange, onPickElevator, touchInput, onFrame }: Props) {
  const campus = roomAsCampus(room, elevator, spawn.at);
  const stateRef: MutableRefObject<AvatarState> = useRef<AvatarState>({ ...spawn.at });
  const start = cameraTarget(spawn.at);
  const bounds = room.halfSize - 0.4;
  return (
    <KeyboardControls map={KEY_MAP}>
      <Canvas
        data-testid="room-canvas"
        shadows
        dpr={[1, 2]}
        frameloop={paused ? 'never' : 'always'}
        camera={{ position: [start.x, start.y, Math.min(start.z, bounds)], fov: 60 }}
        role="img"
        aria-label={ariaLabel}
      >
        <color attach="background" args={['#1b1c1f']} />
        <ambientLight intensity={0.8} />
        <pointLight position={[0, WALL_HEIGHT - 0.3, 0]} intensity={30} distance={room.halfSize * 4} />
        <Walls room={room} />
        <Suspense fallback={null}>
          {room.stations.map((s) => (
            <Station3D key={s.id} station={s} label={labelOf(s.labelKey)} />
          ))}
          {room.boards.map((b) => (
            <Board3D key={b.id} board={b} halfSize={room.halfSize} text={labelOf(b.textKey)} />
          ))}
          {elevator && <Elevator3D elevator={elevator} halfSize={room.halfSize} floorLabel={floorLabel} highlighted={nearbyId !== null} onPick={onPickElevator} />}
        </Suspense>
        <Spawner spawn={spawn} stateRef={stateRef} bounds={bounds} />
        <KeyboardAvatar campus={campus} active={!paused} stateRef={stateRef} touchInput={touchInput} />
        {/* A cada chegada, o detector recomeça: ele guardava o "perto do elevador" do andar de antes e não avisava de novo (achado do e2e). */}
        <ProximityTrigger key={spawn.seq} campus={campus} stateRef={stateRef} onChange={onNearbyChange} />
        <ThirdPersonCamera stateRef={stateRef} bounds={bounds} />
        <FrameCounter onFrame={onFrame} />
        <SceneProbe stateRef={stateRef} />
      </Canvas>
    </KeyboardControls>
  );
}

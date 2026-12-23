// A sala, carregada com React.lazy (three + fiber + drei num chunk próprio): o chão, as paredes com o vão da porta, as
// estações, os objetos de aula, o elevador e, desde a US110, os móveis e os quadros da decoração. As paredes são planos
// de uma face só, voltados para dentro: vistos de fora somem, e a câmera atrás do avatar enxerga a sala inteira (a "casa
// de bonecas"). A cena publica os draw calls e os triângulos de cada quadro, lidos do renderizador, e os móveis que
// desenhou, lidos do grafo, para o e2e conferir o 3D de verdade.
import { useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { KeyboardControls, useKeyboardControls } from '@react-three/drei';
import type { Group } from 'three';
import type { FurnitureCatalog } from '../../Domain/Furniture';
import { cameraTarget, type FollowConfig } from '../../Domain/FollowCamera';
import { step, type AvatarState, type MoveInput, type MovementConfig } from '../../Domain/Movement';
import { DOOR_HALF_WIDTH, ELEVATOR_HALF_WIDTH, FLOOR_DEPTH, WALL_ITEM_DEPTH, WALL_THICKNESS, wallAnchor, wallHeightOf, type Footprint, type Room, type Wall } from '../../Domain/Room';
import type { Instance } from '../../Domain/RoomDecor';
import { combineInputs, STILL } from '../../Domain/TouchJoystick';
import { KEY_MAP, type Control } from './controls';
import { Furniture3D } from './Furniture3D';
import type { AtlasQuality } from './furnitureAssets';
import { ThirdPersonCamera } from './ThirdPersonCamera';

declare global {
  interface Window {
    /** Quadros desenhados pela cena (o e2e confere que ela anda). */
    __frames?: number;
    /** Draw calls do último quadro desenhado, lidos do renderizador (`gl.info.render.calls`). */
    __drawCalls?: number;
    /** Triângulos do último quadro desenhado (`gl.info.render.triangles`). */
    __triangles?: number;
    /** Os móveis desenhados, lidos do grafo: por modelo, quantas malhas e quantas cópias; os que ainda estão chegando. */
    __drawnFurniture?: { meshes: Record<string, { meshes: number; copies: number; instanced: boolean }>; loading: string[] };
  }
}

interface Props {
  room: Room;
  ariaLabel: string;
  start: AvatarState;
  onMove?: (state: AvatarState) => void;
  /** A cada meio segundo: os draw calls e os triângulos do último quadro e os quadros por segundo medidos no intervalo. */
  onStats?: (calls: number, triangles: number, fps: number) => void;
  movement: MovementConfig;
  follow: FollowConfig;
  touchInput?: () => MoveInput;
  catalog: FurnitureCatalog;
  groups: Map<string, Instance[]>;
  atlas: AtlasQuality;
  instanced: boolean;
  /** Tudo em que o avatar esbarra: as estações, os objetos de aula e os móveis sólidos. */
  obstacles: readonly Footprint[];
}

/** Conta os quadros e lê, do grafo e do renderizador, o que a cena desenhou de fato. */
function Probe({ onStats }: { onStats?: (calls: number, triangles: number, fps: number) => void }) {
  const last = useRef(0);
  const framesAtLast = useRef(0);
  useFrame(({ gl, scene }) => {
    window.__frames = (window.__frames ?? 0) + 1;
    // O renderizador zera a conta no começo de cada render: aqui, antes do próximo, ela é a do quadro anterior inteiro.
    window.__drawCalls = gl.info.render.calls;
    window.__triangles = gl.info.render.triangles;
    const meshes: Record<string, { meshes: number; copies: number; instanced: boolean }> = {};
    const loading: string[] = [];
    scene.getObjectByName('moveis')?.children.forEach((o) => {
      if (o.name.startsWith('carregando:')) return loading.push(o.name.slice(11));
      const id = o.name.slice(6);
      const inst = o as unknown as { isInstancedMesh?: boolean; count?: number };
      meshes[id] = inst.isInstancedMesh ? { meshes: 1, copies: inst.count ?? 0, instanced: true } : { meshes: o.children.length, copies: o.children.length, instanced: false };
    });
    window.__drawnFurniture = { meshes, loading };
    const now = performance.now();
    if (onStats && now - last.current > 500) {
      const fps = last.current ? ((window.__frames - framesAtLast.current) * 1000) / (now - last.current) : 0;
      last.current = now;
      framesAtLast.current = window.__frames;
      onStats(gl.info.render.calls, gl.info.render.triangles, Math.round(fps));
    }
  });
  return null;
}

/** Um trecho de parede: um plano voltado para dentro da sala, de `from` a `to` ao longo dela, entre `bottom` e `top`. */
function WallPiece({ halfSize, wall, from, to, bottom, top, color }: { halfSize: number; wall: Wall; from: number; to: number; bottom: number; top: number; color: string }) {
  if (to - from < 0.01 || top - bottom < 0.01) return null;
  const a = wallAnchor(halfSize, wall, (from + to) / 2);
  return (
    <mesh position={[a.x, (bottom + top) / 2, a.z]} rotation={[0, a.rotationY, 0]} receiveShadow>
      <planeGeometry args={[to - from, top - bottom]} />
      <meshStandardMaterial color={color} roughness={0.9} />
    </mesh>
  );
}

/** As quatro paredes, com o vão da porta (2 m de largura por 2,2 m de altura) na parede sul. */
function Walls({ room }: { room: Room }) {
  const h = room.halfSize;
  const top = wallHeightOf(room);
  const end = h - WALL_THICKNESS / 2;
  const pieces: { wall: Wall; from: number; to: number; bottom: number; top: number }[] = [];
  for (const wall of ['north', 'east', 'west'] as const) pieces.push({ wall, from: -end, to: end, bottom: 0, top });
  if (room.doorX === undefined) pieces.push({ wall: 'south', from: -end, to: end, bottom: 0, top });
  else {
    const [l, r] = [room.doorX - DOOR_HALF_WIDTH, room.doorX + DOOR_HALF_WIDTH];
    pieces.push({ wall: 'south', from: -end, to: l, bottom: 0, top }, { wall: 'south', from: r, to: end, bottom: 0, top }, { wall: 'south', from: l, to: r, bottom: 2.2, top });
  }
  return (
    <group name="paredes">
      {pieces.map((p, i) => (
        <WallPiece key={i} halfSize={h} {...p} color="#e9e4d8" />
      ))}
    </group>
  );
}

/** Um painel plano numa parede (o quadro de aula, o totem, a porta do elevador). */
function WallPanel({ halfSize, wall, offset, width, bottom, height, color, name }: { halfSize: number; wall: Wall; offset: number; width: number; bottom: number; height: number; color: string; name: string }) {
  const a = wallAnchor(halfSize, wall, offset, WALL_THICKNESS / 2 + WALL_ITEM_DEPTH / 2);
  return (
    <mesh name={name} position={[a.x, bottom + height / 2, a.z]} rotation={[0, a.rotationY, 0]}>
      <boxGeometry args={[width, height, WALL_ITEM_DEPTH]} />
      <meshStandardMaterial color={color} roughness={0.6} />
    </mesh>
  );
}

const FACING_Y: Record<Wall, number> = { north: Math.PI, south: 0, east: Math.PI / 2, west: -Math.PI / 2 };

/** O que a sala já tinha: as estações, os objetos de aula na parede e no chão e o elevador. */
function Lesson({ room }: { room: Room }) {
  const h = room.halfSize;
  return (
    <group name="aula">
      {room.stations.map((s) => (
        <mesh key={s.id} name={`estacao:${s.id}`} position={[s.position[0], s.size[1] / 2, s.position[1]]} castShadow receiveShadow>
          <boxGeometry args={[s.size[0], s.size[1], s.size[2]]} />
          <meshStandardMaterial color={s.color} roughness={0.5} />
        </mesh>
      ))}
      {room.wallItems.map((i) => (
        <WallPanel key={i.id} name={`objeto:${i.id}`} halfSize={h} wall={i.wall} offset={i.offset} width={i.width} bottom={0.85} height={1.5} color={i.kind === 'board' ? '#1f3b2d' : '#24324f'} />
      ))}
      {room.floorItems.map((i) => (
        <mesh key={i.id} name={`objeto:${i.id}`} position={[i.x, 0.9, i.z]} rotation={[0, FACING_Y[i.facing], 0]} castShadow>
          <boxGeometry args={[i.width, 1.8, FLOOR_DEPTH]} />
          <meshStandardMaterial color="#24324f" roughness={0.6} />
        </mesh>
      ))}
      {room.elevator && <WallPanel name="elevador" halfSize={h} wall={room.elevator.wall} offset={room.elevator.offset} width={2 * ELEVATOR_HALF_WIDTH} bottom={0} height={2.4} color="#8a929e" />}
    </group>
  );
}

/** O avatar: a cada quadro lê a entrada, pede o próximo passo ao domínio (Movement.step) e aplica no objeto 3D. */
function Avatar({ room, stateRef, onMove, touchInput, movement, obstacles }: { room: Room; stateRef: MutableRefObject<AvatarState>; onMove?: (s: AvatarState) => void; touchInput: () => MoveInput; movement: MovementConfig; obstacles: readonly Footprint[] }) {
  const ref = useRef<Group>(null);
  const [, get] = useKeyboardControls<Control>();
  useFrame((_, dt) => {
    const next = step(stateRef.current, combineInputs(get() as MoveInput, touchInput()), dt, room.halfSize, obstacles, movement);
    stateRef.current = next;
    ref.current?.position.set(next.x, 0, next.z);
    ref.current?.rotation.set(0, next.heading, 0);
    onMove?.(next);
  });
  const { x, z, heading } = stateRef.current;
  return (
    <group ref={ref} name="avatar" position={[x, 0, z]} rotation={[0, heading, 0]}>
      {/* Corpo e cabeça simples, sem modelo externo: nada a baixar e nada a cachear. */}
      <mesh position={[0, 0.8, 0]} castShadow>
        <capsuleGeometry args={[0.35, 0.8, 6, 16]} />
        <meshStandardMaterial color="#fab005" roughness={0.5} />
      </mesh>
      <mesh position={[0, 1.55, 0]} castShadow>
        <sphereGeometry args={[0.26, 20, 16]} />
        <meshStandardMaterial color="#ffe8a3" roughness={0.6} />
      </mesh>
      <mesh position={[0, 1.05, 0.4]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.13, 0.3, 12]} />
        <meshStandardMaterial color="#e8590c" />
      </mesh>
    </group>
  );
}

const noTouch = () => STILL;

export default function RoomCanvas({ room, ariaLabel, start, onMove, onStats, movement, follow, touchInput = noTouch, catalog, groups, atlas, instanced, obstacles }: Props) {
  const stateRef = useRef<AvatarState>({ ...start });
  const cam = cameraTarget(start, follow);
  const h = room.halfSize;
  return (
    <KeyboardControls map={KEY_MAP}>
      <Canvas data-testid="room-canvas" shadows dpr={[1, 2]} camera={{ position: [cam.x, cam.y, cam.z], fov: 55 }} role="img" aria-label={ariaLabel}>
        <color attach="background" args={['#0b1120']} />
        <ambientLight intensity={0.9} />
        <directionalLight position={[h * 0.6, 12, h * 0.4]} intensity={1.4} castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-h} shadow-camera-right={h} shadow-camera-top={h} shadow-camera-bottom={-h} />
        <mesh name="chao" rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[2 * h, 2 * h]} />
          <meshStandardMaterial color="#c9b79c" roughness={0.95} />
        </mesh>
        <Walls room={room} />
        <Lesson room={room} />
        <Furniture3D groups={groups} catalog={catalog} quality={atlas} instanced={instanced} />
        <Avatar room={room} stateRef={stateRef} onMove={onMove} touchInput={touchInput} movement={movement} obstacles={obstacles} />
        <ThirdPersonCamera stateRef={stateRef} follow={follow} />
        <Probe onStats={onStats} />
      </Canvas>
    </KeyboardControls>
  );
}

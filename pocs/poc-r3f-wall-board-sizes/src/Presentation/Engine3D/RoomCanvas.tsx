// A sala 3D com os objetos na parede ou no chão (US75) e as paredes na altura do quadro mais alto (US82), carregada com React.lazy num chunk próprio. A câmera do avatar se adapta à altura da parede (complemento, 2026-12-06). A sala vem do dado
// (src/Content/room.json) e do editor: o domínio a converte num mini-campus, e o avatar, a colisão, a proximidade e a
// câmera são os da sala do produto. Com o vídeo aberto, o Canvas para de desenhar (frameloop "never"): o vídeo usa a CPU e a bateria
// sozinho, e o avatar volta no mesmo lugar.
import { Suspense, useEffect, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { KeyboardControls } from '@react-three/drei';
import { cameraTarget, frontWallDistance, ROOM_FOV } from '../../Domain/FollowCamera';
import type { AvatarState, MoveInput } from '../../Domain/Movement';
import { Box3, Vector3, type Mesh, type BoxGeometry, type PlaneGeometry } from 'three';
import { DOOR_HALF_WIDTH, roomAsCampus, WALL_HEIGHT_MIN, WALL_THICKNESS, wallHeight, type Room } from '../../Domain/Room';
import { KEY_MAP } from './controls';
import { KeyboardAvatar } from './KeyboardAvatar';
import { ProximityTrigger } from './ProximityTrigger';
import { ThirdPersonCamera } from './ThirdPersonCamera';
import { RoomItem3D, Station3D } from './RoomItems3D';

interface Props {
  room: Room;
  labelOf: (key: string) => string;
  ariaLabel: string;
  /** Com o vídeo aberto, a cena não desenha nem anda. */
  paused: boolean;
  nearbyId: string | null;
  onNearbyChange: (totemId: string | null) => void;
  /** Clique ou toque num totem. */
  onPick: (totemId: string) => void;
  touchInput?: () => MoveInput;
  /** A cada quadro desenhado (o e2e confere que a cena para com o vídeo aberto). */
  onFrame?: () => void;
}

declare global {
  interface Window {
    /** Os objetos DESENHADOS na cena, como "id:wall:tamanho" ou "id:floor" (o e2e confere o 3D, não só o editor). */
    __items?: string[];
    /** A altura da parede norte desenhada (US82). */
    __wallHeight?: number;
    /** A caixa de cada objeto de parede desenhado: o pé, o topo e a largura ao longo da parede (US82). */
    __boxes?: Record<string, { minY: number; maxY: number; width: number }>;
    /** O avatar no último quadro (o e2e usa para virar na direção de um alvo). */
    __avatar?: AvatarState;
    /**
     * Onde aparecem na tela (de −1, embaixo, a 1, em cima) o topo e a base da parede da frente do avatar e os pés e a
     * cabeça dele, a cada quadro: o e2e confere que a parede alta cabe inteira na câmera (complemento da US82).
     */
    __view?: { wallTop: number; wallBottom: number; feet: number; head: number; toWall: number };
    /** A imagem de cada placa desenhada: a proporção desenhada (altura/largura), a do arquivo e a moldura. */
    __signs?: Record<string, { drawnAspect: number; imageAspect: number; width: number; height: number; frameHeight: number; minY: number; maxY: number }>;
  }
}

function FrameCounter({ onFrame }: { onFrame?: () => void }) {
  useFrame(() => onFrame?.());
  return null;
}

/** Publica os objetos que a cena montou, lendo o grafo do three.js, e a posição do avatar. */
function SceneProbe({ stateRef, room }: { stateRef: MutableRefObject<AvatarState>; room: Room }) {
  const seen = useRef('');
  useFrame(({ scene, camera }) => {
    window.__avatar = stateRef.current;
    const a = stateRef.current;
    const toWall = frontWallDistance(a, room.halfSize - WALL_THICKNESS / 2);
    const wx = a.x + Math.sin(a.heading) * toWall;
    const wz = a.z + Math.cos(a.heading) * toWall;
    const y = (x: number, h: number, z: number) => new Vector3(x, h, z).project(camera).y;
    window.__view = { wallTop: y(wx, wallHeight(room), wz), wallBottom: y(wx, 0, wz), feet: y(a.x, 0, a.z), head: y(a.x, 1.8, a.z), toWall };
    // As placas, a cada quadro: a imagem carrega depois, e a altura muda no editor sem mudar o nome do objeto.
    const signs: NonNullable<Window['__signs']> = {};
    for (const it of room.items.filter((i) => i.kind === 'sign')) {
      const g = scene.getObjectByName(`item:${it.id}:${(it.placement ?? 'wall') === 'floor' ? 'floor' : `wall:${it.size ?? 'small'}`}`);
      const img = g?.getObjectByName('imagem') as Mesh<PlaneGeometry> | undefined;
      const frame = g?.getObjectByName('painel') as Mesh<BoxGeometry> | undefined;
      if (!img || !frame) continue;
      g!.updateWorldMatrix(true, true);
      const box = new Box3().setFromObject(frame);
      const { width, height } = img.geometry.parameters;
      signs[it.id] = { drawnAspect: height / width, imageAspect: frame.userData.imageAspect as number, width, height, frameHeight: frame.geometry.parameters.height, minY: box.min.y, maxY: box.max.y };
    }
    window.__signs = signs;
    const names: string[] = [];
    scene.traverse((o) => {
      if (o.name.startsWith('item:')) names.push(o.name.slice('item:'.length));
    });
    // O e2e confere o 3D de verdade (US82): a altura da parede e a caixa de cada objeto, lidas do grafo do three.js. A
    // altura entra na chave: escolhida no editor, ela muda sem mudar o nome de nenhum objeto.
    const north = scene.getObjectByName('parede-norte') as Mesh<BoxGeometry> | undefined;
    const key = `${names.sort().join(',')}|${north?.geometry.parameters.height ?? 0}`;
    if (key !== seen.current) {
      seen.current = key;
      window.__items = names;
      window.__wallHeight = north?.geometry.parameters.height ?? 0;
      const boxes: Record<string, { minY: number; maxY: number; width: number }> = {};
      scene.traverse((o) => {
        if (!o.name.startsWith('item:') || !o.name.includes(':wall')) return;
        // Só o painel: o texto (troika) refaz a geometria depois, e a caixa dele não é o tamanho do quadro.
        // As matrizes de mundo do quadro em que o objeto mudou ainda são as de antes: atualizar antes de medir.
        o.updateWorldMatrix(true, true);
        const b = new Box3().setFromObject(o.getObjectByName('painel') ?? o);
        const horizontal = Math.abs(b.max.x - b.min.x) > Math.abs(b.max.z - b.min.z);
        boxes[o.name.split(':')[1]] = { minY: b.min.y, maxY: b.max.y, width: horizontal ? b.max.x - b.min.x : b.max.z - b.min.z };
      });
      window.__boxes = boxes;
    }
  });
  useEffect(() => () => void (window.__items = []), []);
  return null;
}

function Walls({ room }: { room: Room }) {
  const WALL_HEIGHT = wallHeight(room);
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
      <mesh name="piso" rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[side, side]} />
        <meshStandardMaterial color="#8d6e63" roughness={0.8} />
      </mesh>
      {wall('norte', [0, WALL_HEIGHT / 2, -h], [side, WALL_HEIGHT, WALL_THICKNESS])}
      {wall('oeste', [-h, WALL_HEIGHT / 2, 0], [WALL_THICKNESS, WALL_HEIGHT, side])}
      {wall('leste', [h, WALL_HEIGHT / 2, 0], [WALL_THICKNESS, WALL_HEIGHT, side])}
      {wall('sul-esquerda', [-h + leftLen / 2, WALL_HEIGHT / 2, h], [leftLen, WALL_HEIGHT, WALL_THICKNESS])}
      {wall('sul-direita', [h - rightLen / 2, WALL_HEIGHT / 2, h], [rightLen, WALL_HEIGHT, WALL_THICKNESS])}
      {/* A parede alta (US82) fecha por cima da porta: o vão continua com a altura de sempre. */}
      {WALL_HEIGHT > WALL_HEIGHT_MIN && wall('sul-verga', [room.doorX, (WALL_HEIGHT + WALL_HEIGHT_MIN) / 2, h], [2 * DOOR_HALF_WIDTH, WALL_HEIGHT - WALL_HEIGHT_MIN, WALL_THICKNESS])}
    </>
  );
}

export default function RoomCanvas({ room, labelOf, ariaLabel, paused, nearbyId, onNearbyChange, onPick, touchInput, onFrame }: Props) {
  const campus = roomAsCampus(room);
  const stateRef: MutableRefObject<AvatarState> = useRef<AvatarState>({ ...campus.start });
  const start = cameraTarget(campus.start);
  const bounds = room.halfSize - 0.4;
  return (
    <KeyboardControls map={KEY_MAP}>
      <Canvas
        data-testid="room-canvas"
        shadows
        dpr={[1, 2]}
        frameloop={paused ? 'never' : 'always'}
        camera={{ position: [start.x, start.y, Math.min(start.z, bounds)], fov: ROOM_FOV }}
        role="img"
        aria-label={ariaLabel}
      >
        <color attach="background" args={['#1b1c1f']} />
        <ambientLight intensity={0.8} />
        <pointLight position={[0, wallHeight(room) - 0.3, 0]} intensity={30 * (wallHeight(room) / WALL_HEIGHT_MIN) ** 2} distance={room.halfSize * 4 + wallHeight(room)} />
        <Walls room={room} />
        <Suspense fallback={null}>
          {room.stations.map((s) => (
            <Station3D key={s.id} station={s} label={labelOf(s.labelKey)} />
          ))}
          {room.items.map((it) => (
            <RoomItem3D key={`${it.id}:${it.placement ?? 'wall'}`} item={it} halfSize={room.halfSize} label={labelOf(it.textKey)} highlighted={it.id === nearbyId} onPick={() => onPick(it.id)} />
          ))}
        </Suspense>
        <KeyboardAvatar campus={campus} active={!paused} stateRef={stateRef} touchInput={touchInput} />
        <ProximityTrigger campus={campus} stateRef={stateRef} onChange={onNearbyChange} />
        <ThirdPersonCamera stateRef={stateRef} bounds={bounds} wallHeight={wallHeight(room)} halfSize={room.halfSize} />
        <FrameCounter onFrame={onFrame} />
        <SceneProbe stateRef={stateRef} room={room} />
      </Canvas>
    </KeyboardControls>
  );
}

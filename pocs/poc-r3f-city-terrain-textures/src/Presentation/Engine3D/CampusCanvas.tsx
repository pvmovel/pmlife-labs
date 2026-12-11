// A cidade, carregada com React.lazy (three + fiber + drei num chunk próprio): os prédios, as ruas e as texturas vêm do
// dado; o avatar, a colisão, a proximidade e a câmera são os do campus do produto (US79). A cena publica os draw calls de
// cada quadro, lidos do renderizador, e a textura de cada parte, lida do grafo, para o e2e conferir o 3D de verdade.
import { Suspense, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { KeyboardControls } from '@react-three/drei';
import type { Campus } from '../../Domain/Campus';
import type { ResolvedSurfaces } from '../../Domain/Surfaces';
import { cameraTarget, type FollowConfig } from '../../Domain/FollowCamera';
import type { AvatarState, MoveInput, MovementConfig } from '../../Domain/Movement';
import { Building3D } from './Building3D';
import { Ground3D } from './Ground3D';
import { KEY_MAP } from './controls';
import { KeyboardAvatar } from './KeyboardAvatar';
import { ProximityTrigger } from './ProximityTrigger';
import { Streets3D } from './Streets3D';
import { ThirdPersonCamera } from './ThirdPersonCamera';
import type { TextureQuality } from './surfaceTextures';

declare global {
  interface Window {
    /** Quadros desenhados pela cena (o e2e confere que ela anda). */
    __frames?: number;
    /** Draw calls do último quadro desenhado, lidos do renderizador (`gl.info.render.calls`). */
    __drawCalls?: number;
    /** A escala do corpo do avatar DESENHADO na cena (o e2e confere o 3D, não só o HUD). */
    __avatarScale?: number;
    /** Os trechos de rua desenhados: vértices da malha das ruas ÷ 6 (o e2e confere o 3D). */
    __streetSegments?: number;
    /** Esconde ou mostra o traçado (o e2e mede quantos draw calls as ruas custam, na mesma pose da câmera). */
    __showStreets?: (visible: boolean) => void;
    /** A textura desenhada em cada parte (o nome do mapa do material, ou "liso"), lida do grafo da cena. */
    __drawnSurfaces?: { ground: string; streets: string; sidewalks: string; facades: Record<string, string>; blocks: string[]; grid: boolean; groundPx: number };
  }
}

interface Props {
  campus: Campus;
  labelOf: (key: string) => string;
  ariaLabel: string;
  nearbyId: string | null;
  onNearbyChange: (buildingId: string | null) => void;
  onMove?: (state: AvatarState) => void;
  /** Os draw calls, no máximo 2 vezes por segundo (o HUD mostra a medida). */
  onDrawCalls?: (calls: number) => void;
  scale: number;
  movement: MovementConfig;
  follow: FollowConfig;
  touchInput?: () => MoveInput;
  /** As texturas de cada parte, já resolvidas (o padrão quando o documento não escolhe). */
  resolved: ResolvedSurfaces;
  quality: TextureQuality;
}

type Drawn = { material?: { map?: { name?: string; image?: { width?: number } } | null } };
const mapName = (o: unknown) => (o as Drawn | undefined)?.material?.map?.name || 'liso';

/** Conta os quadros e lê, do grafo e do renderizador, o que a cena desenhou de fato. */
function Probe({ onDrawCalls, campus }: { onDrawCalls?: (calls: number) => void; campus: Campus }) {
  const last = useRef(0);
  useFrame(({ gl, scene }) => {
    window.__frames = (window.__frames ?? 0) + 1;
    // O renderizador zera a conta no começo de cada render: aqui, antes do próximo, ela é a do quadro anterior inteiro.
    window.__drawCalls = gl.info.render.calls;
    window.__avatarScale = scene.getObjectByName('avatar:corpo')?.scale.x;
    window.__showStreets = (visible) => {
      const t = scene.getObjectByName('tracado');
      if (t) t.visible = visible;
    };
    const streets = scene.getObjectByName('ruas') as { geometry?: { attributes: { position: { count: number } } } } | undefined;
    window.__streetSegments = streets?.geometry ? streets.geometry.attributes.position.count / 6 : 0;
    const blocks: string[] = [];
    scene.getObjectByName('terreno')?.children.forEach((o) => {
      if (o.name.startsWith('quadras:')) blocks.push(`${o.name.slice(8)}=${mapName(o)}`);
    });
    window.__drawnSurfaces = {
      ground: mapName(scene.getObjectByName('chao')),
      streets: mapName(scene.getObjectByName('ruas')),
      sidewalks: mapName(scene.getObjectByName('calcadas')),
      facades: Object.fromEntries(campus.buildings.map((b) => [b.id, mapName(scene.getObjectByName(`${b.id}:corpo`))])),
      blocks,
      grid: !!scene.getObjectByName('grade'),
      groundPx: (scene.getObjectByName('chao') as Drawn | undefined)?.material?.map?.image?.width ?? 0,
    };
    const now = performance.now();
    if (onDrawCalls && now - last.current > 500) {
      last.current = now;
      onDrawCalls(gl.info.render.calls);
    }
  });
  return null;
}

export default function CampusCanvas({ campus, labelOf, ariaLabel, nearbyId, onNearbyChange, onMove, onDrawCalls, scale, movement, follow, touchInput, resolved, quality }: Props) {
  const stateRef = useRef<AvatarState>({ ...campus.start });
  const start = cameraTarget(campus.start, follow);
  return (
    <KeyboardControls map={KEY_MAP}>
      <Canvas data-testid="campus-canvas" shadows dpr={[1, 2]} camera={{ position: [start.x, start.y, start.z], fov: 50 }} role="img" aria-label={ariaLabel}>
        <color attach="background" args={['#0b1120']} />
        <ambientLight intensity={0.7} />
        <directionalLight
          position={[12, 22, 10]}
          intensity={1.6}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-campus.halfSize}
          shadow-camera-right={campus.halfSize}
          shadow-camera-top={campus.halfSize}
          shadow-camera-bottom={-campus.halfSize}
        />
        <Ground3D campus={campus} resolved={resolved} quality={quality} />
        <Streets3D campus={campus} resolved={resolved} quality={quality} />
        <Suspense fallback={null}>
          {campus.buildings.map((b) => (
            <Building3D key={b.id} building={b} label={labelOf(b.labelKey)} facade={resolved.facades[b.id]} quality={quality} highlighted={b.id === nearbyId} />
          ))}
        </Suspense>
        <KeyboardAvatar campus={campus} active stateRef={stateRef} onMove={onMove} touchInput={touchInput} scale={scale} movement={movement} />
        <ProximityTrigger campus={campus} stateRef={stateRef} onChange={onNearbyChange} />
        <ThirdPersonCamera stateRef={stateRef} follow={follow} />
        <Probe onDrawCalls={onDrawCalls} campus={campus} />
      </Canvas>
    </KeyboardControls>
  );
}

// A cidade, carregada com React.lazy (three + fiber + drei num chunk próprio): os prédios e as ruas vêm do dado; o avatar,
// a colisão, a proximidade e a câmera são os do campus do produto, na escala escolhida (US79). A cena publica os draw
// calls de cada quadro, lidos do renderizador, para medir o traçado contra o orçamento da US56.
import { Suspense, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { KeyboardControls } from '@react-three/drei';
import type { Campus } from '../../Domain/Campus';
import { cameraTarget, type FollowConfig } from '../../Domain/FollowCamera';
import type { AvatarState, MoveInput, MovementConfig } from '../../Domain/Movement';
import { Building3D } from './Building3D';
import { KEY_MAP } from './controls';
import { KeyboardAvatar } from './KeyboardAvatar';
import { ProximityTrigger } from './ProximityTrigger';
import { Streets3D } from './Streets3D';
import { ThirdPersonCamera } from './ThirdPersonCamera';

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
}

/** Conta os quadros e lê, do grafo e do renderizador, o que a cena desenhou de fato. */
function Probe({ onDrawCalls }: { onDrawCalls?: (calls: number) => void }) {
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
    const now = performance.now();
    if (onDrawCalls && now - last.current > 500) {
      last.current = now;
      onDrawCalls(gl.info.render.calls);
    }
  });
  return null;
}

export default function CampusCanvas({ campus, labelOf, ariaLabel, nearbyId, onNearbyChange, onMove, onDrawCalls, scale, movement, follow, touchInput }: Props) {
  const stateRef = useRef<AvatarState>({ ...campus.start });
  const start = cameraTarget(campus.start, follow);
  const side = campus.halfSize * 2;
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
        <mesh name="chao" rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[side, side]} />
          <meshStandardMaterial color="#3b4a63" />
        </mesh>
        {/* A grade de referência só na cidade sem ruas, como antes: com ruas, ela brigaria com o traçado. */}
        {!campus.streets && <gridHelper args={[side, side / 2, '#66d9e8', '#4c5d7a']} position={[0, 0.01, 0]} />}
        <Streets3D campus={campus} />
        <Suspense fallback={null}>
          {campus.buildings.map((b) => (
            <Building3D key={b.id} building={b} label={labelOf(b.labelKey)} highlighted={b.id === nearbyId} />
          ))}
        </Suspense>
        <KeyboardAvatar campus={campus} active stateRef={stateRef} onMove={onMove} touchInput={touchInput} scale={scale} movement={movement} />
        <ProximityTrigger campus={campus} stateRef={stateRef} onChange={onNearbyChange} />
        <ThirdPersonCamera stateRef={stateRef} follow={follow} />
        <Probe onDrawCalls={onDrawCalls} />
      </Canvas>
    </KeyboardControls>
  );
}

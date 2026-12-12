// A praça da PoC (US65), carregada com React.lazy (three + fiber + drei num chunk próprio): o avatar do aluno, os
// colegas simulados e a câmera em 3ª pessoa. A cena publica, lidos do grafo e do renderizador, os draw calls de cada
// quadro e os avatares desenhados (o personagem, as cores e a animação), para o e2e conferir o 3D de verdade.
import { useCallback, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Grid, KeyboardControls } from '@react-three/drei';
import type { AvatarLook } from '../../Domain/AvatarLook';
import type { CrowdState } from '../../Domain/Crowd';
import { cameraTarget, type FollowConfig } from '../../Domain/FollowCamera';
import type { Arena, AvatarState, MoveInput, MovementConfig } from '../../Domain/Movement';
import { loadedTextures, type TextureQuality } from './avatarAssets';
import { KEY_MAP } from './controls';
import { Crowd3D } from './Crowd3D';
import { KeyboardAvatar } from './KeyboardAvatar';
import { ThirdPersonCamera } from './ThirdPersonCamera';

/** Um avatar desenhado, lido do grafo da cena. */
export interface DrawnAvatar {
  readonly name: string;
  readonly model: string;
  readonly look: AvatarLook | null;
  readonly motion: string | null;
  /** Onde está no chão, e se aparece (com a janela aberta, os colegas perto do avatar somem). */
  readonly x: number;
  readonly z: number;
  readonly visible: boolean;
}

declare global {
  interface Window {
    __frames?: number;
    __drawCalls?: number;
    __triangles?: number;
    /** Os avatares desenhados (o próprio e os colegas que já carregaram), lidos do grafo. */
    __drawnAvatars?: DrawnAvatar[];
    /** Quantos ainda aparecem como cápsula (o GLB não chegou). */
    __placeholders?: number;
    /** A memória das paletas na GPU (largura × altura × 4 bytes, mais 1/3 dos mipmaps). */
    __textureBytes?: number;
  }
}

export interface SceneStats {
  drawCalls: number;
  triangles: number;
  fps: number;
  models: string[];
  textureBytes: number;
}

function Probe({ onStats }: { onStats?: (s: SceneStats) => void }) {
  const last = useRef({ t: 0, frames: 0 });
  useFrame(({ gl, scene }) => {
    window.__frames = (window.__frames ?? 0) + 1;
    window.__drawCalls = gl.info.render.calls;
    window.__triangles = gl.info.render.triangles;
    const drawn: DrawnAvatar[] = [];
    let placeholders = 0;
    scene.traverse((o) => {
      if (o.name.startsWith('modelo:')) {
        let owner = o.parent;
        while (owner && owner.name !== 'avatar' && !owner.name.startsWith('colega:')) owner = owner.parent;
        drawn.push({ name: owner?.name ?? '?', model: o.name.slice(7), look: (o.userData.look as AvatarLook) ?? null, motion: (o.userData.motion as string) ?? null, x: owner?.position.x ?? 0, z: owner?.position.z ?? 0, visible: owner?.visible ?? true });
      }
      if (o.name === 'avatar:capsula') placeholders++;
    });
    window.__drawnAvatars = drawn;
    window.__placeholders = placeholders;
    const bytes = loadedTextures().reduce((s, t) => {
      const img = t.image as { width?: number; height?: number } | undefined;
      return s + (img?.width ? img.width * (img.height ?? img.width) * 4 * (4 / 3) : 0);
    }, 0);
    window.__textureBytes = bytes;
    const now = performance.now();
    last.current.frames++;
    if (onStats && now - last.current.t > 500) {
      const fps = last.current.t ? (last.current.frames * 1000) / (now - last.current.t) : 0;
      last.current = { t: now, frames: 0 };
      onStats({ drawCalls: gl.info.render.calls, triangles: gl.info.render.triangles, fps, models: [...new Set(drawn.map((d) => d.model))], textureBytes: bytes });
    }
  });
  return null;
}

interface Props {
  arena: Arena;
  ariaLabel: string;
  look: AvatarLook;
  colleagues: readonly AvatarLook[];
  crowdRef: MutableRefObject<CrowdState>;
  pickerOpen: boolean;
  scale: number;
  movement: MovementConfig;
  follow: FollowConfig;
  quality: TextureQuality;
  showParts: boolean;
  /** O mostruário: os colegas viram todos os personagens liberados, em fileiras. */
  lineup: boolean;
  touchInput?: () => MoveInput;
  onStats?: (s: SceneStats) => void;
  /** No modo celular, a resolução da tela fica em 1 (como a qualidade adaptativa da US56). */
  dpr: number | [number, number];
}

export default function SceneCanvas({ arena, ariaLabel, look, colleagues, crowdRef, pickerOpen, scale, movement, follow, quality, showParts, lineup, touchInput, onStats, dpr }: Props) {
  const stateRef = useRef<AvatarState>({ x: 0, z: 4, heading: Math.PI });
  const start = cameraTarget(stateRef.current, follow);
  // Com a janela aberta, a câmera fica de frente, a 55% da distância de sempre: os colegas nesse raio (mais uma folga) somem.
  const clearAround = useCallback(() => ({ x: stateRef.current.x, z: stateRef.current.z, radius: follow.distance * 0.55 + 1 }), [follow.distance]);
  return (
    <KeyboardControls map={KEY_MAP}>
      <Canvas data-testid="avatar-canvas" shadows dpr={dpr} camera={{ position: [start.x, start.y, start.z], fov: 50 }} role="img" aria-label={ariaLabel}>
        <color attach="background" args={['#0b1120']} />
        <hemisphereLight args={['#e0f2fe', '#475569', 1.4]} />
        <directionalLight position={[8, 16, 6]} intensity={1.8} castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-arena.halfSize} shadow-camera-right={arena.halfSize} shadow-camera-top={arena.halfSize} shadow-camera-bottom={-arena.halfSize} />
        <mesh name="chao" rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[arena.halfSize * 2, arena.halfSize * 2]} />
          <meshStandardMaterial color="#3f6212" roughness={1} />
        </mesh>
        <Grid name="grade" position-y={0.01} args={[arena.halfSize * 2, arena.halfSize * 2]} cellSize={1} sectionSize={5} cellColor="#4d7c0f" sectionColor="#65a30d" fadeDistance={40} infiniteGrid={false} />
        <KeyboardAvatar arena={arena} active={!pickerOpen} stateRef={stateRef} touchInput={touchInput} scale={scale} movement={movement} look={look} quality={quality} showParts={showParts} />
        <Crowd3D crowdRef={crowdRef} looks={colleagues} halfSize={arena.halfSize} scale={scale} quality={quality} showParts={showParts} lineup={lineup} clearAround={pickerOpen ? clearAround : null} />
        <ThirdPersonCamera stateRef={stateRef} follow={follow} front={pickerOpen} />
        <Probe onStats={onStats} />
      </Canvas>
    </KeyboardControls>
  );
}

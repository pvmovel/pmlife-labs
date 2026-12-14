// A cidade, carregada com React.lazy (three + fiber + drei num chunk próprio): os prédios, as ruas, as texturas e, desde a
// US68, os modelos do catálogo e a decoração vêm do dado; o avatar, a colisão, a proximidade e a câmera são os do campus
// do produto (US79). A cena publica os draw calls de cada quadro, lidos do renderizador, e o que ela desenhou (as malhas
// de cada modelo, quantas cópias, se instanciadas), lido do grafo, para o e2e conferir o 3D de verdade.
import { Suspense, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { KeyboardControls } from '@react-three/drei';
import type { Campus, Footprint } from '../../Domain/Campus';
import type { Instance, ModelCatalog } from '../../Domain/Models';
import type { ResolvedSurfaces } from '../../Domain/Surfaces';
import { cameraTarget, type FollowConfig } from '../../Domain/FollowCamera';
import type { AvatarState, MoveInput, MovementConfig } from '../../Domain/Movement';
import { Building3D } from './Building3D';
import { Ground3D } from './Ground3D';
import { KEY_MAP } from './controls';
import { KeyboardAvatar } from './KeyboardAvatar';
import { Models3D } from './Models3D';
import type { AtlasQuality } from './modelAssets';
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
    /** Os modelos desenhados, lidos do grafo: por modelo, quantas malhas e quantas cópias; as caixas de prédio que restam. */
    __drawnModels?: { meshes: Record<string, { meshes: number; copies: number; instanced: boolean }>; boxes: string[]; loading: string[]; buildings: { drawn: number; total: number } };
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
  /** A cada meio segundo: os draw calls do último quadro e os quadros por segundo medidos no intervalo. */
  onDrawCalls?: (calls: number, fps: number) => void;
  scale: number;
  movement: MovementConfig;
  follow: FollowConfig;
  touchInput?: () => MoveInput;
  /** As texturas de cada parte, já resolvidas (o padrão quando o documento não escolhe). */
  resolved: ResolvedSurfaces;
  quality: TextureQuality;
  /** O catálogo de modelos e as cópias de cada modelo (US68). */
  catalog: ModelCatalog;
  groups: Map<string, Instance[]>;
  atlas: AtlasQuality;
  instanced: boolean;
  /** Os objetos sólidos da decoração, para a colisão. */
  obstacles: readonly Footprint[];
  /** Os prédios desenhados com modelo (sem a caixa). */
  modeled: ReadonlySet<string>;
}

type Drawn = { material?: { map?: { name?: string; image?: { width?: number } } | null } };
const mapName = (o: unknown) => (o as Drawn | undefined)?.material?.map?.name || 'liso';

/** Conta os quadros e lê, do grafo e do renderizador, o que a cena desenhou de fato. */
function Probe({ onDrawCalls, campus }: { onDrawCalls?: (calls: number, fps: number) => void; campus: Campus }) {
  const last = useRef(0);
  const framesAtLast = useRef(0);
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
    const meshes: Record<string, { meshes: number; copies: number; instanced: boolean }> = {};
    const loading: string[] = [];
    scene.getObjectByName('modelos')?.children.forEach((o) => {
      if (o.name.startsWith('carregando:')) return loading.push(o.name.slice(11));
      const id = o.name.slice(7);
      const inst = o as unknown as { isInstancedMesh?: boolean; count?: number };
      meshes[id] = inst.isInstancedMesh ? { meshes: 1, copies: inst.count ?? 0, instanced: true } : { meshes: o.children.length, copies: o.children.length, instanced: false };
    });
    // `buildings`: quantos prédios já estão na cena (o grupo deles espera a textura da fachada e a fonte do rótulo).
    window.__drawnModels = {
      meshes,
      boxes: campus.buildings.filter((b) => scene.getObjectByName(`${b.id}:corpo`)).map((b) => b.id),
      loading,
      buildings: { drawn: campus.buildings.filter((b) => scene.getObjectByName(b.id)).length, total: campus.buildings.length },
    };
    const now = performance.now();
    if (onDrawCalls && now - last.current > 500) {
      const fps = last.current ? ((window.__frames - framesAtLast.current) * 1000) / (now - last.current) : 0;
      last.current = now;
      framesAtLast.current = window.__frames;
      onDrawCalls(gl.info.render.calls, Math.round(fps));
    }
  });
  return null;
}

export default function CampusCanvas({ campus, labelOf, ariaLabel, nearbyId, onNearbyChange, onMove, onDrawCalls, scale, movement, follow, touchInput, resolved, quality, catalog, groups, atlas, instanced, obstacles, modeled }: Props) {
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
            <Building3D key={b.id} building={b} label={labelOf(b.labelKey)} facade={resolved.facades[b.id]} quality={quality} highlighted={b.id === nearbyId} body={!modeled.has(b.id)} />
          ))}
        </Suspense>
        <Models3D groups={groups} catalog={catalog} quality={atlas} instanced={instanced} />
        <KeyboardAvatar campus={campus} active stateRef={stateRef} onMove={onMove} touchInput={touchInput} scale={scale} movement={movement} obstacles={obstacles} />
        <ProximityTrigger campus={campus} stateRef={stateRef} onChange={onNearbyChange} />
        <ThirdPersonCamera stateRef={stateRef} follow={follow} />
        <Probe onDrawCalls={onDrawCalls} campus={campus} />
      </Canvas>
    </KeyboardControls>
  );
}

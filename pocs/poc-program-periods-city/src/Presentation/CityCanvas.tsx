// A cena 3D da cidade do programa, carregada com React.lazy num chunk próprio: o chão de cada bairro com a placa do
// período, e um prédio por disciplina (a optativa menor e mais clara; a cor pela situação; o cadeado em cima da
// disciplina travada; o losango no prédio selecionado). Clicar ou tocar num prédio o seleciona, como as setas do mapa.
// A cena só lê o layout do Domain: nada nela é desenhado à mão. O texto usa a fonte Inter do build (nada de outra origem).
import { useLayoutEffect, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import { MathUtils, type Mesh, type PerspectiveCamera } from 'three';
import labelFont from '@fontsource/inter/files/inter-latin-600-normal.woff?url';
import type { CityBuilding, CityLayout } from '../Domain/City';
import type { DisciplineState } from '../Domain/Program';

const COLORS: Record<DisciplineState, { required: string; elective: string }> = {
  done: { required: '#2f9e44', elective: '#8ce99a' },
  available: { required: '#1c7ed6', elective: '#74c0fc' },
  locked: { required: '#868e96', elective: '#ced4da' },
  enroll: { required: '#5c7cfa', elective: '#bac8ff' },
};

interface Props {
  layout: CityLayout;
  states: Readonly<Record<string, DisciplineState>>;
  labelOf: (courseId: string) => string;
  periodLabelOf: (periodId: string) => string;
  kindLabel: (kind: CityBuilding['kind']) => string;
  selected: string | null;
  onPick: (courseId: string) => void;
  ariaLabel: string;
}

/** A câmera do alto, a 50° do chão, na distância em que a cidade inteira cabe na tela (larga ou de celular). */
function CameraRig({ width, depth }: { width: number; depth: number }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  useLayoutEffect(() => {
    const vfov = MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * (size.width / Math.max(1, size.height)));
    const dist = 1.08 * Math.max(width / 2 / Math.tan(hfov / 2), depth / 2 / Math.tan(vfov / 2)) + depth / 4;
    const angle = MathUtils.degToRad(50);
    camera.position.set(0, dist * Math.sin(angle), dist * Math.cos(angle));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }, [camera, size, width, depth]);
  return null;
}

function Marker({ height }: { height: number }) {
  const ref = useRef<Mesh>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 1.5;
  });
  return (
    <mesh ref={ref} name="destaque" position={[0, height + 1.4, 0]}>
      <octahedronGeometry args={[0.6]} />
      <meshStandardMaterial color="#fab005" emissive="#fab005" emissiveIntensity={0.6} />
    </mesh>
  );
}

/** O cadeado: o corpo e a alça, em cima do prédio. */
function Padlock({ height }: { height: number }) {
  return (
    <group name="cadeado" position={[0, height + 0.6, 0]}>
      <mesh>
        <boxGeometry args={[0.8, 0.6, 0.3]} />
        <meshStandardMaterial color="#343a40" />
      </mesh>
      <mesh position={[0, 0.4, 0]}>
        <torusGeometry args={[0.25, 0.07, 8, 16, Math.PI]} />
        <meshStandardMaterial color="#343a40" />
      </mesh>
    </group>
  );
}

function Building({ b, state, label, kind, selected, onPick }: { b: CityBuilding; state: DisciplineState; label: string; kind: string; selected: boolean; onPick: () => void }) {
  const [w, h, d] = b.size;
  const pick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onPick();
  };
  return (
    <group name={`predio:${b.courseId}`} position={[b.position[0], 0, b.position[1]]}>
      <mesh
        position={[0, h / 2, 0]}
        castShadow
        onClick={pick}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color={COLORS[state][b.kind]} roughness={0.7} emissive={selected ? '#fab005' : '#000000'} emissiveIntensity={selected ? 0.3 : 0} />
      </mesh>
      <Text font={labelFont} position={[0, h * 0.62, d / 2 + 0.02]} fontSize={0.34} maxWidth={w - 0.2} anchorX="center" anchorY="middle" textAlign="center" color="#ffffff" outlineWidth={0.02} outlineColor="#000000">
        {label}
      </Text>
      <Text font={labelFont} position={[0, 0.4, d / 2 + 0.02]} fontSize={0.24} anchorX="center" anchorY="middle" color="#ffffff" outlineWidth={0.015} outlineColor="#000000">
        {kind}
      </Text>
      {state === 'locked' && <Padlock height={h} />}
      {selected && <Marker height={h} />}
    </group>
  );
}

export default function CityCanvas({ layout, states, labelOf, periodLabelOf, kindLabel, selected, onPick, ariaLabel }: Props) {
  const [sx, sz] = layout.size;
  return (
    <Canvas data-testid="city-canvas" shadows dpr={[1, 2]} camera={{ position: [0, 40, 40], fov: 45 }} role="img" aria-label={ariaLabel}>
      <CameraRig width={sx + 4} depth={sz + 4} />
      <color attach="background" args={['#a5d8ff']} />
      <ambientLight intensity={0.8} />
      <directionalLight position={[10, 25, 15]} intensity={1.6} castShadow />
      <mesh name="avenida" rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[sx + 4, sz + 4]} />
        <meshStandardMaterial color="#495057" roughness={1} />
      </mesh>
      {layout.neighborhoods.map((n) => (
        <group key={n.periodId} name={`bairro:${n.periodId}`} position={[n.center[0], 0, n.center[1]]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[n.size[0], n.size[1]]} />
            <meshStandardMaterial color={n.index % 2 ? '#8ce99a' : '#b2f2bb'} roughness={1} />
          </mesh>
          <Text font={labelFont} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, n.size[1] / 2 - 1.2]} fontSize={0.7} maxWidth={n.size[0] - 0.6} anchorX="center" anchorY="middle" textAlign="center" color="#1b2430">
            {periodLabelOf(n.periodId)}
          </Text>
        </group>
      ))}
      {layout.buildings.map((b) => (
        <Building key={b.courseId} b={b} state={states[b.courseId] ?? 'enroll'} label={labelOf(b.courseId)} kind={kindLabel(b.kind)} selected={b.courseId === selected} onPick={() => onPick(b.courseId)} />
      ))}
    </Canvas>
  );
}

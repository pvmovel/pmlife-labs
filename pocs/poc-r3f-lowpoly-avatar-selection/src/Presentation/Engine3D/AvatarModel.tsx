// Um avatar animado (US65): o GLB do personagem (baixado uma vez e clonado com o esqueleto por instância), o material
// próprio com as cores da escolha e a animação pelo movimento, com uma transição curta entre parado, andando e
// correndo. Enquanto o GLB chega, quem chama mostra a cápsula de antes (Suspense).
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { AnimationMixer, type AnimationAction, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AvatarLook, Motion } from '../../Domain/AvatarLook';
import { applyLook, avatarMaterial, CATALOG, modelUrl, type PartUniforms, type TextureQuality } from './avatarAssets';

/** Todos os personagens são desenhados com a mesma altura (os pacotes vêm em escalas diferentes). */
export const AVATAR_HEIGHT = 1.8;
const FADE = 0.2;

export function AvatarModel({ look, motion, quality, showParts = false }: { look: AvatarLook; motion: () => Motion; quality: TextureQuality; showParts?: boolean }) {
  const model = CATALOG.models.find((m) => m.id === look.model)!;
  const gltf = useLoader(GLTFLoader, modelUrl(model), (l) => {
    (l as GLTFLoader).setMeshoptDecoder(MeshoptDecoder);
  });

  const { root, mixer, actions, uniforms, materials } = useMemo(() => {
    const root: Object3D = cloneSkinned(gltf.scene);
    const uniforms: PartUniforms[] = [];
    const materials: MeshStandardMaterial[] = [];
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      if (mesh.geometry.getAttribute('_part')) {
        const made = avatarMaterial(mesh.material as MeshStandardMaterial, model, quality);
        mesh.material = made.material;
        uniforms.push(made.uniforms);
        materials.push(made.material);
      }
    });
    root.name = `modelo:${model.id}`;
    const mixer = new AnimationMixer(root);
    const actions = Object.fromEntries(gltf.animations.map((c) => [c.name, mixer.clipAction(c)])) as Record<string, AnimationAction>;
    return { root, mixer, actions, uniforms, materials };
  }, [gltf, model, quality]);

  useEffect(() => {
    for (const u of uniforms) {
      applyLook(u, look);
      u.uShowParts.value = showParts ? 1 : 0;
    }
    root.userData.look = look;
  }, [look, showParts, uniforms, root]);

  useEffect(
    () => () => {
      mixer.stopAllAction();
      for (const m of materials) m.dispose();
    },
    [mixer, materials],
  );

  // A animação em andamento, por mixer: ao trocar de personagem (outro GLB, outro mixer), a nova começa do zero.
  const current = useRef<{ mixer: AnimationMixer | null; motion: Motion | null }>({ mixer: null, motion: null });
  useFrame((_, dt) => {
    if (current.current.mixer !== mixer) current.current = { mixer, motion: null };
    const next = motion();
    if (next !== current.current.motion) {
      const from = current.current.motion ? actions[current.current.motion] : null;
      const to = actions[next];
      to.reset().play();
      // A primeira animação entra direto (um fadeIn de 0 s deixaria o peso inválido); as outras cruzam em 0,2 s.
      if (from) to.crossFadeFrom(from, FADE, false);
      current.current.motion = next;
      root.userData.motion = next;
    }
    mixer.update(Math.min(dt, 0.1));
  });

  const scale = AVATAR_HEIGHT / model.height;
  return <primitive object={root} scale={scale} position-y={-model.minY * scale} />;
}

/** A cápsula de antes: aparece enquanto o GLB do personagem chega (a tela nunca fica vazia). */
export function AvatarPlaceholder({ color = '#94a3b8' }: { color?: string }) {
  return (
    <group name="avatar:capsula">
      <mesh position={[0, 0.9, 0]} castShadow>
        <capsuleGeometry args={[0.35, 0.9, 6, 12]} />
        <meshStandardMaterial color={color} roughness={0.6} />
      </mesh>
    </group>
  );
}

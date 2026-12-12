// Os colegas da turma, simulados (US65): até 24 andando pela praça, cada um com o personagem e as cores dele. A escolha
// de cada um chega como o texto curto (como viria da presença) e passa pelo domínio com a lista liberada pela
// instituição: o personagem que a instituição tirou da lista vira o padrão, com as mesmas cores. No mostruário (M),
// todos os personagens liberados ficam em fileiras, parados, para comparar.
import { Suspense, useCallback, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import { motionFor, type AvatarLook, type Motion } from '../../Domain/AvatarLook';
import { stepCrowd, WALK_SPEED, RUN_SPEED, type CrowdState } from '../../Domain/Crowd';
import { AvatarModel, AvatarPlaceholder } from './AvatarModel';
import type { TextureQuality } from './avatarAssets';

/** O mostruário: todos os personagens liberados em fileiras, de frente para o avatar, parados. */
export function lineupSpot(i: number, total: number, cols = 11, spacing = 1.1): { x: number; z: number } {
  const rows = Math.ceil(total / cols);
  const row = Math.floor(i / cols), col = i % cols, inRow = Math.min(cols, total - row * cols);
  return { x: (col - (inRow - 1) / 2) * spacing, z: -1 - (rows - 1 - row) * spacing * 1.3 };
}

/**
 * Os colegas e, com a janela "Meu avatar" aberta, o círculo em volta do avatar onde eles somem: a câmera vira de frente
 * para o avatar, e um colega que passasse entre os dois taparia a prévia.
 */
export function Crowd3D({ crowdRef, looks, halfSize, scale, quality, showParts, lineup, clearAround }: { crowdRef: MutableRefObject<CrowdState>; looks: readonly AvatarLook[]; halfSize: number; scale: number; quality: TextureQuality; showParts: boolean; lineup: boolean; clearAround: (() => { x: number; z: number; radius: number }) | null }) {
  const groups = useRef<(Group | null)[]>([]);
  useFrame((_, dt) => {
    const clear = clearAround?.();
    const hide = (g: Group) => {
      g.visible = !clear || Math.hypot(g.position.x - clear.x, g.position.z - clear.z) > clear.radius;
    };
    if (lineup) {
      groups.current.forEach((g, i) => {
        if (!g) return;
        const p = lineupSpot(i, looks.length);
        g.position.set(p.x, 0, p.z);
        g.rotation.set(0, 0, 0);
        hide(g);
      });
      return;
    }
    crowdRef.current = stepCrowd(crowdRef.current, dt, halfSize);
    crowdRef.current.walkers.forEach((w, i) => {
      const g = groups.current[i];
      if (!g) return;
      g.position.set(w.x, 0, w.z);
      g.rotation.set(0, w.heading, 0);
      hide(g);
    });
  });
  return (
    <group name="colegas">
      {looks.map((look, i) => (
        <group key={i} ref={(g) => { groups.current[i] = g; }} name={`colega:${i}`}>
          <group scale={scale}>
            <Suspense fallback={<AvatarPlaceholder />}>
              <Colleague crowdRef={crowdRef} index={i} look={look} quality={quality} showParts={showParts} still={lineup} />
            </Suspense>
          </group>
        </group>
      ))}
    </group>
  );
}

const RUN_FROM = (WALK_SPEED + RUN_SPEED) / 2;

function Colleague({ crowdRef, index, look, quality, showParts, still }: { crowdRef: MutableRefObject<CrowdState>; index: number; look: AvatarLook; quality: TextureQuality; showParts: boolean; still: boolean }) {
  const motion = useCallback((): Motion => (still ? 'idle' : motionFor(crowdRef.current.walkers[index]?.speed ?? 0, RUN_FROM)), [crowdRef, index, still]);
  return <AvatarModel look={look} motion={motion} quality={quality} showParts={showParts} />;
}

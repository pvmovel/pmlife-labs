// O avatar do aluno: a cada quadro lê a entrada, pede o próximo passo ao domínio (Movement.step) e aplica no objeto 3D.
// A animação segue a velocidade (parado, andando ou correndo). O corpo é desenhado na escala do produto (US79).
import { Suspense, useCallback, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import { motionFor, type AvatarLook, type Motion } from '../../Domain/AvatarLook';
import { step, type Arena, type AvatarState, type MoveInput, type MovementConfig } from '../../Domain/Movement';
import { AvatarModel, AvatarPlaceholder } from './AvatarModel';
import type { TextureQuality } from './avatarAssets';

const STILL: MoveInput = { forward: false, backward: false, left: false, right: false };

export function AvatarController({
  arena,
  active,
  stateRef,
  readInput,
  scale,
  movement,
  look,
  quality,
  showParts,
}: {
  arena: Arena;
  /** Com a janela "Meu avatar" aberta, as setas escolhem e o avatar não anda. */
  active: boolean;
  /** Estado compartilhado com a câmera em 3ª pessoa (sem re-render do React a cada quadro). */
  stateRef: MutableRefObject<AvatarState>;
  readInput: () => MoveInput;
  scale: number;
  movement: MovementConfig;
  look: AvatarLook;
  quality: TextureQuality;
  showParts: boolean;
}) {
  const avatar = useRef<Group>(null);
  const speed = useRef(0);

  useFrame((_, dt) => {
    const next = step(stateRef.current, active ? readInput() : STILL, dt, arena, movement);
    speed.current = next.speed;
    stateRef.current = { x: next.x, z: next.z, heading: next.heading };
    avatar.current?.position.set(next.x, 0, next.z);
    avatar.current?.rotation.set(0, next.heading, 0);
  });
  // A animação pela velocidade sem a escala: correr (Shift) é "run" em qualquer tamanho de avatar.
  const motion = useCallback((): Motion => motionFor(speed.current / Math.sqrt(scale), movement.speed * 1.5), [scale, movement.speed]);

  const { x, z, heading } = stateRef.current;
  return (
    <group ref={avatar} name="avatar" position={[x, 0, z]} rotation={[0, heading, 0]}>
      <group name="avatar:corpo" scale={scale}>
        <Suspense fallback={<AvatarPlaceholder color="#fab005" />}>
          <AvatarModel look={look} motion={motion} quality={quality} showParts={showParts} />
        </Suspense>
      </group>
    </group>
  );
}

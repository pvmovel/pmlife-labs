// Câmera em 3ª pessoa: persegue o ponto atrás do avatar com suavização independente do FPS (FollowCamera.damp). A
// distância, a altura e o ponto para onde ela olha vêm da escala do avatar (Domain/Scale.ts: followAt).
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { cameraTarget, damp, type FollowConfig } from '../../Domain/FollowCamera';
import type { AvatarState } from '../../Domain/Movement';

export function ThirdPersonCamera({ stateRef, follow }: { stateRef: MutableRefObject<AvatarState>; follow: FollowConfig }) {
  useFrame(({ camera }, dt) => {
    const avatar = stateRef.current;
    const p = damp(camera.position, cameraTarget(avatar, follow), follow.stiffness, dt);
    camera.position.set(p.x, p.y, p.z);
    camera.lookAt(avatar.x, follow.lookHeight, avatar.z);
  });
  return null;
}

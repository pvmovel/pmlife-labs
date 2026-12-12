// Câmera em 3ª pessoa: persegue o ponto atrás do avatar com suavização independente do FPS (FollowCamera.damp). Com a
// janela "Meu avatar" aberta, ela dá a volta e mostra o avatar de frente, mais perto: a prévia é o próprio avatar na
// cena, sem um segundo Canvas.
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { cameraTarget, damp, type FollowConfig } from '../../Domain/FollowCamera';
import type { AvatarState } from '../../Domain/Movement';

export function ThirdPersonCamera({ stateRef, follow, front }: { stateRef: MutableRefObject<AvatarState>; follow: FollowConfig; front: boolean }) {
  useFrame(({ camera }, dt) => {
    const avatar = stateRef.current;
    const cfg = front ? { ...follow, distance: -follow.distance * 0.55, height: follow.height * 0.45, lookHeight: follow.lookHeight * 0.45 } : follow;
    const p = damp(camera.position, cameraTarget(avatar, cfg), follow.stiffness, dt);
    camera.position.set(p.x, p.y, p.z);
    camera.lookAt(avatar.x, cfg.lookHeight, avatar.z);
  });
  return null;
}

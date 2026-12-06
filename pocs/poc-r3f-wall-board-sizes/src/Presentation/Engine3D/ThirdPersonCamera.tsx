// Câmera em 3ª pessoa: persegue o ponto atrás do avatar com suavização independente do FPS (FollowCamera.damp).
// Na sala interna (US32), `bounds` mantém a câmera dentro das paredes: atrás do avatar, ela ficaria do lado de fora, e a
// parede taparia a cena. Com a parede alta (complemento da US82, 2026-12-06), a distância e a altura vêm do roomFollow,
// e o ponto para onde ela olha, do roomLook, pela distância de verdade (depois de presa nas paredes) até o avatar e até
// a parede da frente: a parede inteira cabe na tela. Presa perto da parede de trás, a câmera desce por cima do ombro
// (roomCameraHeight), e a cabeça do avatar continua na tela.
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { cameraTarget, damp, frontWallDistance, roomCameraHeight, roomFollow, roomLook } from '../../Domain/FollowCamera';
import type { AvatarState } from '../../Domain/Movement';

export function ThirdPersonCamera({ stateRef, bounds, wallHeight = 3, halfSize }: { stateRef: MutableRefObject<AvatarState>; bounds?: number; wallHeight?: number; halfSize?: number }) {
  useFrame(({ camera }, dt) => {
    const avatar = stateRef.current;
    const cfg = halfSize === undefined ? roomFollow(3, 9) : roomFollow(wallHeight, halfSize);
    const clamp = (v: number) => (bounds === undefined ? v : Math.max(-bounds, Math.min(bounds, v)));
    let target = cameraTarget(avatar, cfg);
    if (halfSize !== undefined) {
      // A altura que a câmera busca vem de onde ela vai ficar de verdade (presa nas paredes), não de onde queria ficar.
      const toAvatar = Math.hypot(clamp(target.x) - avatar.x, clamp(target.z) - avatar.z);
      target = { ...target, y: roomCameraHeight(wallHeight, cfg.height, toAvatar, toAvatar + frontWallDistance(avatar, halfSize)) };
    }
    const p = damp(camera.position, target, cfg.stiffness, dt);
    camera.position.set(clamp(p.x), p.y, clamp(p.z));
    const toAvatar = Math.hypot(camera.position.x - avatar.x, camera.position.z - avatar.z);
    const toWall = toAvatar + (halfSize === undefined ? 0 : frontWallDistance(avatar, halfSize));
    camera.lookAt(avatar.x, halfSize === undefined ? cfg.lookHeight : roomLook(wallHeight, camera.position.y, toAvatar, toWall), avatar.z);
  });
  return null;
}

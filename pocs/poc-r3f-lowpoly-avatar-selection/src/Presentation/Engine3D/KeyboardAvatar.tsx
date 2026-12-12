// Liga o teclado (KeyboardControls) e o joystick de toque ao avatar, na escala escolhida (US79).
import type { ComponentProps } from 'react';
import { useKeyboardControls } from '@react-three/drei';
import type { MoveInput } from '../../Domain/Movement';
import { combineInputs, STILL } from '../../Domain/TouchJoystick';
import { AvatarController } from './AvatarController';
import type { Control } from './controls';

const noTouch = () => STILL;

type Props = Omit<ComponentProps<typeof AvatarController>, 'readInput'> & { touchInput?: () => MoveInput };

export function KeyboardAvatar({ touchInput = noTouch, ...props }: Props) {
  const [, get] = useKeyboardControls<Control>();
  const readInput = () => combineInputs(get() as MoveInput, touchInput());
  return <AvatarController {...props} readInput={readInput} />;
}

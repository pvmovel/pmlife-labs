// Domain: a escala do avatar (US79). Um número só muda, juntos, o corpo do avatar, a caixa de colisão, a velocidade e a
// câmera. O mapa e os prédios não mudam: com o avatar menor, a mesma cidade parece maior e cabem ruas e quadras.
import type { FollowConfig } from './FollowCamera';
import { DEFAULT_FOLLOW } from './FollowCamera';
import type { MovementConfig } from './Movement';
import { DEFAULT_MOVEMENT } from './Movement';

/** A escala de antes da US79: o avatar de 2 m de altura. */
export const LEGACY_SCALE = 1;
/** A escala nova: o avatar com 60% do tamanho (cerca de 1,2 m diante de prédios de 3 a 6 m). */
export const AVATAR_SCALE = 0.6;

/**
 * O movimento na escala.
 *
 * @remarks
 * A caixa de colisão acompanha o corpo (`radius × escala`). A velocidade cai com a raiz da escala, como o passo de
 * quem é menor (o número de Froude): na escala 0,6, 4,6 m/s em vez de 6. Assim o avatar não parece correr, e a
 * travessia do mapa demora só 29% a mais. O giro não muda.
 */
export function movementAt(scale: number, base: MovementConfig = DEFAULT_MOVEMENT): MovementConfig {
  return { ...base, speed: base.speed * Math.sqrt(scale), radius: base.radius * scale };
}

/**
 * A câmera em 3ª pessoa na escala.
 *
 * @remarks
 * A distância, a altura e o ponto para onde ela olha encolhem com a raiz da escala, não na mesma proporção do corpo:
 * na escala 0,6, a câmera fica a 5,4 m e a 3,5 m de altura (antes, 7 m e 4,5 m). O avatar continua grande na tela,
 * e a câmera ainda passa por cima dos prédios baixos e mostra a rua à frente. A rapidez da perseguição não muda.
 */
export function followAt(scale: number, base: FollowConfig = DEFAULT_FOLLOW): FollowConfig {
  const k = Math.sqrt(scale);
  return { ...base, distance: base.distance * k, height: base.height * k, lookHeight: base.lookHeight * k };
}

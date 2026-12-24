// Domain: o que está aberto por cima da sala (US120), como uma máquina de estados pura (a Presentation só despacha
// eventos e desenha):
// - nada (a sala);
// - o menu dos vídeos de um totem com mais de um vídeo;
// - o player de um vídeo, que lembra se veio do menu (o Esc volta para ele) ou direto do totem (o Esc volta à sala).
// O estado do player (carregando, tocando, com o aviso) é o mesmo da US46, sem saber de plataforma. TypeScript puro.
import { LOADING, playbackReducer, type PlaybackEvent, type PlaybackState } from './Playback';

export type ScreenState =
  | { readonly status: 'closed' }
  | { readonly status: 'menu'; readonly totemId: string; readonly last: number | null }
  | { readonly status: 'video'; readonly totemId: string; readonly index: number; readonly fromMenu: boolean; readonly playback: PlaybackState };

export type ScreenEvent =
  /** O aluno usou o totem (E, clique ou toque): `count` é quantos vídeos ele tem. */
  | { readonly type: 'open'; readonly totemId: string; readonly count: number }
  /** Escolheu o vídeo no menu. */
  | { readonly type: 'pick'; readonly index: number }
  /** Um sinal do player, ou o prazo vencido. */
  | { readonly type: 'playback'; readonly event: PlaybackEvent }
  /** O Esc ou o botão "Voltar": do player vindo do menu, volta ao menu; do resto, à sala. */
  | { readonly type: 'back' }
  /** Fecha tudo e volta à sala. */
  | { readonly type: 'close' };

export const CLOSED: ScreenState = { status: 'closed' };

/**
 * O próximo estado. Um sinal do player que chega depois de fechar (ou de trocar de vídeo) não muda nada.
 *
 * @returns O estado novo (o mesmo objeto se nada muda).
 */
export function screenReducer(state: ScreenState, event: ScreenEvent): ScreenState {
  switch (event.type) {
    case 'open':
      if (event.count <= 0) return state;
      return event.count === 1
        ? { status: 'video', totemId: event.totemId, index: 0, fromMenu: false, playback: LOADING }
        : { status: 'menu', totemId: event.totemId, last: null };
    case 'pick':
      return state.status === 'menu' ? { status: 'video', totemId: state.totemId, index: event.index, fromMenu: true, playback: LOADING } : state;
    case 'playback': {
      if (state.status !== 'video') return state;
      const playback = playbackReducer(state.playback, event.event);
      return playback === state.playback ? state : { ...state, playback };
    }
    case 'back':
      if (state.status === 'video' && state.fromMenu) return { status: 'menu', totemId: state.totemId, last: state.index };
      return state.status === 'closed' ? state : CLOSED;
    case 'close':
      return state.status === 'closed' ? state : CLOSED;
  }
}

/** A cena 3D para de redesenhar com o menu ou o vídeo abertos (o vídeo usa a CPU e a bateria sozinho). */
export const scenePaused = (state: ScreenState): boolean => state.status !== 'closed';

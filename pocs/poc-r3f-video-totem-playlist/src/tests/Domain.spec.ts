// O domínio do totem com vários vídeos (US120): o formato da lista e os problemas com o caminho do campo (os mesmos
// códigos dos validadores do produto), os vídeos na ordem do menu, a tecla de cada vídeo, o editor (publicar a lista,
// subir e descer) e a máquina de estados do menu e do player. A parede e a proximidade continuam as da US38.
import { describe, expect, it } from 'vitest';
import { CLOSED, scenePaused, screenReducer, type ScreenState } from '../Domain/Player';
import { digitOf, indexOfDigit, MAX_VIDEOS, moveItem, totemChoices, totemVideoProblems, videoFieldsOf, type Texts } from '../Domain/Playlist';
import { nearestInteractable } from '../Domain/Proximity';
import { draftsOf, publishTotemVideos, roomAsCampus, roomProblems, toRoom, wallAnchor, type DraftVideo, type Room } from '../Domain/Room';
import { parseVideoLink, sourceOf, type VideoRef } from '../Domain/VideoSource';
import roomData from '../Content/room.json';

const YT: VideoRef = { provider: 'youtube', id: 'aziM2ePu1O8' };
const VIMEO: VideoRef = { provider: 'vimeo', id: '76979871' };
const PANDA: VideoRef = { provider: 'panda', zone: 'abcd1234-ef5', id: '0f8c2f43-4b6a-4c8e-9a51-2a7b3c4d5e6f' };
const BUNNY: VideoRef = { provider: 'bunny', library: '123456', id: '6f1c2d3e-4a5b-4c6d-8e7f-901a2b3c4d5e' };
const TEXTS: Texts = {
  'pt-BR': { 'v.a': 'A', 'v.b': 'B', 'v.c': 'C', 'v.d': 'D', 'so.pt': 'Só em português' },
  'en-US': { 'v.a': 'A', 'v.b': 'B', 'v.c': 'C', 'v.d': 'D' },
};
const item = (titleKey: string, video: VideoRef = YT) => ({ titleKey, video });
const problems = (totem: Record<string, unknown>) => totemVideoProblems(totem, '/totems/0', TEXTS);
const room = (): Room => toRoom(roomData);

describe('US120: a lista de vídeos do totem', () => {
  it('aceita 2 vídeos, 10 vídeos e as quatro plataformas', () => {
    expect(problems({ videos: [item('v.a'), item('v.b', VIMEO)] })).toEqual([]);
    expect(problems({ videos: [item('v.a', YT), item('v.b', VIMEO), item('v.c', PANDA), item('v.d', BUNNY)] })).toEqual([]);
    expect(problems({ videos: Array.from({ length: MAX_VIDEOS }, () => item('v.a')) })).toEqual([]);
  });

  it('o totem de um vídeo só continua valendo nos dois formatos de antes', () => {
    expect(problems({ video: VIMEO })).toEqual([]);
    expect(problems({ videoId: 'aziM2ePu1O8' })).toEqual([]);
  });

  it('Gherkin: a lista vazia, com 1 vídeo ou com 11 é recusada, apontando o campo', () => {
    expect(problems({ videos: [] })).toEqual([{ code: 'VIDEOS_TOO_FEW', path: '/totems/0/videos' }]);
    expect(problems({ videos: [item('v.a')] })).toEqual([{ code: 'VIDEOS_TOO_FEW', path: '/totems/0/videos' }]);
    expect(problems({ videos: Array.from({ length: 11 }, () => item('v.a')) })).toEqual([{ code: 'TOO_MANY', path: '/totems/0/videos' }]);
    expect(problems({ videos: 'v.a' })).toEqual([{ code: 'FIELD_TYPE', path: '/totems/0/videos' }]);
  });

  it('o título que falta num idioma, o vídeo inválido e a plataforma desconhecida apontam o item', () => {
    expect(problems({ videos: [item('v.a'), item('so.pt')] })).toEqual([{ code: 'TEXT_KEY_MISSING', path: '/totems/0/videos/1/titleKey' }]);
    expect(problems({ videos: [item('v.a'), { video: YT }] })).toEqual([{ code: 'FIELD_REQUIRED', path: '/totems/0/videos/1/titleKey' }]);
    expect(problems({ videos: [item('v.a'), item('v.b', { provider: 'youtube', id: 'curto' })] })).toEqual([{ code: 'VIDEO_INVALID', path: '/totems/0/videos/1/video' }]);
    expect(problems({ videos: [item('v.a'), { titleKey: 'v.b', video: { provider: 'dailymotion', id: 'x' } }] })).toEqual([
      { code: 'VIDEO_PROVIDER_UNKNOWN', path: '/totems/0/videos/1/video/provider' },
    ]);
    expect(problems({ videos: [item('v.a'), { ...item('v.b'), html: '<iframe>' }] })).toEqual([{ code: 'FIELD_NOT_ALLOWED', path: '/totems/0/videos/1/html' }]);
  });

  it('só um campo de vídeo por totem: a lista junto com o vídeo é recusada; sem nenhum, falta o vídeo', () => {
    expect(problems({ video: YT, videos: [item('v.a'), item('v.b')] })).toEqual([{ code: 'VIDEO_BOTH', path: '/totems/0' }]);
    expect(problems({ videoId: 'aziM2ePu1O8', videos: [item('v.a'), item('v.b')] })).toEqual([{ code: 'VIDEO_BOTH', path: '/totems/0' }]);
    expect(problems({})).toEqual([{ code: 'FIELD_REQUIRED', path: '/totems/0/video' }]);
  });

  it('os vídeos na ordem do menu; o totem de um vídeo dá uma escolha só, com o título do totem', () => {
    expect(totemChoices({ videos: [item('v.a'), item('v.b', VIMEO)] }, 't')).toEqual([item('v.a'), item('v.b', VIMEO)]);
    expect(totemChoices({ video: VIMEO }, 't')).toEqual([{ titleKey: 't', video: VIMEO }]);
    expect(totemChoices({ videoId: 'aziM2ePu1O8' }, 't')).toEqual([{ titleKey: 't', video: YT }]);
  });

  it('a tecla de cada vídeo: 1 a 9, e o 0 para o 10º; o número sem vídeo não escolhe nada', () => {
    expect(indexOfDigit('1', 3)).toBe(0);
    expect(indexOfDigit('3', 3)).toBe(2);
    expect(indexOfDigit('4', 3)).toBeNull();
    expect(indexOfDigit('0', 10)).toBe(9);
    expect(indexOfDigit('0', 9)).toBeNull();
    expect(indexOfDigit('a', 3)).toBeNull();
    expect([0, 8, 9].map(digitOf)).toEqual(['1', '9', '0']);
  });

  it('o editor: com 1 vídeo grava só o `video`; com 2 ou mais, a lista; subir e descer mudam a ordem', () => {
    expect(videoFieldsOf([])).toBeNull();
    expect(videoFieldsOf([item('v.a', VIMEO)])).toEqual({ video: VIMEO });
    expect(videoFieldsOf([item('v.a'), item('v.b')])).toEqual({ videos: [item('v.a'), item('v.b')] });
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });

  it('o link mostrado no menu volta aos mesmos IDs, nas quatro plataformas', () => {
    for (const ref of [YT, VIMEO, { provider: 'vimeo', id: '76979871', hash: 'abc123def' } as VideoRef, PANDA, BUNNY]) expect(parseVideoLink(sourceOf(ref).link(ref))).toEqual(ref);
  });
});

describe('US120: publicar a lista pelo editor', () => {
  const draft = (link: string, pt = 'Título', en = 'Title'): DraftVideo => ({ title: { 'pt-BR': pt, 'en-US': en }, link });

  it('a sala de exemplo abre sem problemas: o totem do fundo com 3 vídeos e o da direita com 1', () => {
    const r = room();
    expect(roomProblems(r)).toEqual([]);
    expect(r.totems.map((t) => totemChoices(t, t.titleKey).length)).toEqual([3, 1]);
  });

  it('a lista vira o totem com os vídeos e os títulos nos dois idiomas, só com a plataforma e os IDs', () => {
    const r = publishTotemVideos(room(), 'totem-unico', [draft('https://youtu.be/aziM2ePu1O8?si=x', 'Um', 'One'), draft('https://vimeo.com/76979871', 'Dois', 'Two')]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const t = r.room.totems[1];
    expect(t).toMatchObject({ videos: [{ titleKey: 'totem-unico.v1', video: YT }, { titleKey: 'totem-unico.v2', video: VIMEO }] });
    expect('video' in t).toBe(false);
    expect(r.room.texts['en-US']['totem-unico.v2']).toBe('Two');
    expect(draftsOf(r.room, t).map((d) => d.link)).toEqual(['https://youtu.be/aziM2ePu1O8', 'https://vimeo.com/76979871']);
  });

  it('com um vídeo só, o totem volta ao `video`, e os títulos da lista saem dos textos', () => {
    const r = publishTotemVideos(room(), 'totem-aulas', [draft('https://vimeo.com/76979871')]);
    expect(r.ok && r.room.totems[0]).toMatchObject({ video: VIMEO });
    expect(r.ok && 'videos' in r.room.totems[0]).toBe(false);
  });

  it('Gherkin: o link de uma plataforma não reconhecida não é gravado, e o problema aponta o item', () => {
    const before = room();
    const r = publishTotemVideos(before, 'totem-aulas', [draft('https://youtu.be/aziM2ePu1O8'), draft('https://www.dailymotion.com/video/x8abc')]);
    expect(r).toEqual({ ok: false, problems: [{ code: 'VIDEO_LINK_INVALID', totemId: 'totem-aulas', path: '/totems/0/videos/1/video' }] });
    expect(before.totems[0]).toMatchObject({ videos: [{}, {}, {}] });
  });

  it('o título em branco num idioma e o 11º vídeo são recusados', () => {
    expect(publishTotemVideos(room(), 'totem-aulas', [draft('https://youtu.be/aziM2ePu1O8'), draft('https://vimeo.com/76979871', 'Dois', ' ')])).toMatchObject({
      ok: false,
      problems: [{ code: 'TEXT_KEY_MISSING', path: '/totems/0/videos/1/titleKey' }],
    });
    expect(publishTotemVideos(room(), 'totem-aulas', Array.from({ length: 11 }, () => draft('https://youtu.be/aziM2ePu1O8')))).toMatchObject({ ok: false, problems: [{ code: 'TOO_MANY' }] });
  });

  it('a parede e a proximidade continuam as da US38', () => {
    expect(wallAnchor(6, 'north', 1, 0.2)).toEqual({ x: 1, z: -5.8, rotationY: 0, horizontal: true });
    const campus = roomAsCampus(room());
    expect(nearestInteractable(0, -4.5, campus)?.building.id).toBe('totem-aulas');
    expect(nearestInteractable(4.5, -1, campus)?.building.id).toBe('totem-unico');
  });

  it('a sala malformada falha ao abrir a página, com o campo', () => {
    expect(() => toRoom({ ...roomData, totems: [{ ...roomData.totems[0], videos: [] }] })).toThrow('VIDEOS_TOO_FEW@/totems/0/videos');
    expect(() => toRoom({ ...roomData, texts: { 'pt-BR': {} } })).toThrow('texts');
  });
});

describe('US120: o menu e o player', () => {
  const open = (count: number) => screenReducer(CLOSED, { type: 'open', totemId: 't', count });

  it('Gherkin: com um vídeo, o totem abre o player direto; com três, o menu', () => {
    expect(open(1)).toEqual({ status: 'video', totemId: 't', index: 0, fromMenu: false, playback: { status: 'loading' } });
    expect(open(3)).toEqual({ status: 'menu', totemId: 't', last: null });
    expect(open(0)).toBe(CLOSED);
  });

  it('Gherkin: no menu, escolher o 2º abre o player dele; o Esc volta ao menu, com o foco nele, e outro Esc fecha', () => {
    const playing = screenReducer(open(3), { type: 'pick', index: 1 });
    expect(playing).toMatchObject({ status: 'video', index: 1, fromMenu: true });
    const menu = screenReducer(playing, { type: 'back' });
    expect(menu).toEqual({ status: 'menu', totemId: 't', last: 1 });
    expect(screenReducer(menu, { type: 'back' })).toBe(CLOSED);
  });

  it('o player direto do totem volta à sala; a cena fica parada com o menu ou o vídeo abertos', () => {
    expect(screenReducer(open(1), { type: 'back' })).toBe(CLOSED);
    expect([CLOSED, open(1), open(3)].map(scenePaused)).toEqual([false, true, true]);
  });

  it('o player fica pronto, ou mostra o aviso; um sinal atrasado (depois de voltar ao menu) não muda nada', () => {
    const playing = screenReducer(open(3), { type: 'pick', index: 0 }) as Extract<ScreenState, { status: 'video' }>;
    expect(screenReducer(playing, { type: 'playback', event: { type: 'ready' } })).toMatchObject({ playback: { status: 'ready' } });
    expect(screenReducer(playing, { type: 'playback', event: { type: 'timeout' } })).toMatchObject({ playback: { status: 'failed', reason: 'noResponse' } });
    const menu = screenReducer(playing, { type: 'back' });
    expect(screenReducer(menu, { type: 'playback', event: { type: 'ready' } })).toBe(menu);
    expect(screenReducer(menu, { type: 'pick', index: 9 })).toMatchObject({ index: 9 });
  });
});

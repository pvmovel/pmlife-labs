// As regras da placa no domínio: a imagem da biblioteca, o texto alternativo, a ação válida; só a placa com ação é alvo
// do E (e entra na passagem livre); a placa soma no limite de 5 por parede; mudar de lugar não perde a imagem nem a ação.
import { describe, expect, it } from 'vitest';
import roomData from '../Content/room.json';
import { libraryOf, type LibraryFile } from '../Domain/Library';
import { nearestInteractable } from '../Domain/Proximity';
import { movePlacement, roomAsCampus, roomProblems, toRoom, type Room, type RoomItem } from '../Domain/Room';

const FILES: LibraryFile[] = [
  { id: 'img-aurora-marca', kind: 'image', name: 'aurora-marca.png', width: 1024, height: 512 },
  { id: 'img-biblioteca', kind: 'image', name: 'biblioteca.png', width: 512, height: 512 },
  { id: 'img-boas-vindas', kind: 'image', name: 'boas-vindas.png', width: 768, height: 512 },
  { id: 'pdf-guia-aurora', kind: 'pdf', name: 'Guia do Instituto Aurora.pdf' },
];
const LIB = libraryOf(FILES);
const sample = (): Room => toRoom(roomData, LIB);
const withItem = (room: Room, id: string, patch: Partial<RoomItem>): Room => ({ ...room, items: room.items.map((i) => (i.id === id ? ({ ...i, ...patch } as RoomItem) : i)) });
const codes = (room: Room) => roomProblems(room, LIB).map((p) => `${p.code}@${p.itemId}${p.linkProblem ? `:${p.linkProblem}` : ''}`);

describe('US81: a placa de imagem no domínio', () => {
  it('a sala de exemplo abre: a marca (site) na parede, o guia (PDF) e as boas-vindas (sem ação) no chão', () => {
    const room = sample();
    expect(room.items.filter((i) => i.kind === 'sign').map((i) => i.id)).toEqual(['placa-marca', 'placa-guia', 'placa-boas-vindas']);
    expect(roomProblems(room, LIB)).toEqual([]);
  });

  it('a placa precisa da imagem da biblioteca (o PDF não é imagem) e do texto alternativo nos dois idiomas', () => {
    const room = sample();
    expect(codes(withItem(room, 'placa-marca', { image: 'pdf-guia-aurora' }))).toEqual(['IMAGE_MISSING@placa-marca']);
    expect(codes(withItem(room, 'placa-marca', { image: 'nao-existe' }))).toEqual(['IMAGE_MISSING@placa-marca']);
    expect(codes(withItem(room, 'placa-marca', { alt: { 'pt-BR': 'Marca', 'en-US': '  ' } }))).toEqual(['ALT_MISSING@placa-marca']);
  });

  it('a ação: o arquivo precisa estar na biblioteca; o site, só https, sem IP e sem usuário e senha', () => {
    const room = sample();
    expect(codes(withItem(room, 'placa-guia', { action: { kind: 'file', fileId: 'outro.pdf' } }))).toEqual(['ACTION_FILE_MISSING@placa-guia']);
    expect(codes(withItem(room, 'placa-marca', { action: { kind: 'site', url: 'http://www.aurora.example.org/' } }))).toEqual(['ACTION_LINK_INVALID@placa-marca:NOT_HTTPS']);
    expect(codes(withItem(room, 'placa-marca', { action: { kind: 'site', url: 'https://192.168.0.10/' } }))).toEqual(['ACTION_LINK_INVALID@placa-marca:IP_LITERAL']);
    expect(codes(withItem(room, 'placa-marca', { action: { kind: 'site', url: 'javascript:alert(1)' } }))).toEqual(['ACTION_LINK_INVALID@placa-marca:NOT_HTTPS']);
  });

  it('Gherkin "Placa sem ação": só a placa COM ação é alvo do E; a sem ação, no chão, é só obstáculo', () => {
    const campus = roomAsCampus(sample());
    const marca = campus.buildings.find((b) => b.id === 'placa-marca');
    const guia = campus.buildings.find((b) => b.id === 'placa-guia');
    const boasVindas = campus.buildings.find((b) => b.id === 'obstacle:placa-boas-vindas');
    expect(marca?.interactionRadius).toBeGreaterThan(0);
    expect(guia?.interactionRadius).toBeGreaterThan(0);
    expect(boasVindas?.interactionRadius).toBeLessThan(0);
    // Encostado na placa de boas-vindas (x = -2, z = 3), nenhum alvo no alcance.
    expect(nearestInteractable(-2, 3.6, campus)).toBeNull();
    expect(nearestInteractable(4, 2.6, campus)?.building.id).toBe('placa-guia');
  });

  it('a placa soma no limite de 5 por parede, e uma placa no chão não pode fechar a passagem até a marca', () => {
    const room = sample();
    const extra = (n: number): RoomItem => ({ id: `extra-${n}`, kind: 'sign', image: 'img-biblioteca', alt: { 'pt-BR': 'x', 'en-US': 'x' }, width: 1.6, wall: 'north', offset: -7 + n * 2 });
    const full = { ...room, items: [...room.items, extra(0), extra(1), extra(2), extra(3), extra(5)] };
    expect(codes(full)).toContain('WALL_ITEMS_TOO_MANY@extra-5');
    // Uma placa de 17 m no chão, de parede a parede, deixa só 40 cm de cada lado: o avatar não passa para o norte.
    const wall: RoomItem = { id: 'barreira', kind: 'sign', image: 'img-biblioteca', alt: { 'pt-BR': 'x', 'en-US': 'x' }, width: 17, placement: 'floor', x: 0, z: -1.6, facing: 'south' };
    const blocked = roomProblems({ ...room, items: [...room.items, wall] }, LIB).filter((p) => p.code === 'FLOOR_ITEM_BLOCKS_PATH');
    expect(blocked.map((p) => p.target).sort()).toEqual(['mesa-leitura', 'mesa-pratica', 'placa-marca']);
  });

  it('levar a placa para o chão (ou de volta) mantém a imagem, o texto alternativo e a ação', () => {
    const marca = sample().items.find((i) => i.id === 'placa-marca') as RoomItem;
    const onFloor = movePlacement(marca, 'floor');
    expect(onFloor).toMatchObject({ placement: 'floor', x: 0, z: 0, image: 'img-aurora-marca', action: { kind: 'site' } });
    expect(onFloor.wall).toBeUndefined();
    expect(movePlacement(onFloor, 'wall')).toMatchObject({ wall: 'north', offset: 0, alt: marca.alt });
  });

  it('o conteúdo malformado falha ao abrir, com o campo', () => {
    expect(() => toRoom({ ...roomData, items: [{ id: 'p', kind: 'sign', wall: 'north', offset: 0, width: 1 }] }, LIB)).toThrow(/image e alt/);
    expect(() => toRoom({ ...roomData, items: [{ id: 'p', kind: 'sign', wall: 'north', offset: 0, width: 1, image: 'img-biblioteca', alt: { 'pt-BR': 'a', 'en-US': 'b' }, action: { kind: 'video' } }] }, LIB)).toThrow(/action/);
  });
});

// O domínio do tour (US111): o mundo e o roteiro de exemplo abrem sem problemas; o validador recusa cada erro com o
// código e o caminho; a máquina começa, vai e volta, respeita as pontas, chega ao fim, sai, retoma e nunca pula uma
// parada durante a viagem; a chegada é diante do prédio ou dentro da sala.
import { describe, expect, it } from 'vitest';
import worldData from '../Content/world.json';
import tourData from '../Content/tour.json';
import { footprint } from '../Domain/Campus';
import { startIsFree } from '../Domain/Movement';
import { MAX_STOPS, resumeIndex, savedStop, stopArrival, stopIndex, toTour, tourOpen, tourProblems, tourReducer, TOUR_OFF, type Tour, type TourEvent, type TourState, type TourStop } from '../Domain/Tour';
import { ARRIVAL_GAP, arrivalAt, buildingOf, cityAsCampus, cityOf, enterRoom, leaveRoom, roomAsCampus, toWorld, worldProblems, type World } from '../Domain/World';

const WORLD = toWorld(worldData);
const TOUR = toTour(tourData, WORLD);
const codes = (t: Tour, w: World = WORLD) => tourProblems(t, w).map((p) => `${p.code}@${p.path}`);
const withStops = (stops: TourStop[]): Tour => ({ ...TOUR, stops });
const stop = (over: Partial<TourStop> = {}): TourStop => ({ id: 'x', city: 'sede', feature: 'city', titleKey: 'stop.portal.title', textKey: 'stop.portal.text', ...over });

describe('o mundo e o roteiro de exemplo', () => {
  it('abrem sem problemas: 2 cidades, prédios com e sem sala e de 1 a 30 paradas', () => {
    expect(worldProblems(WORLD)).toEqual([]);
    expect(codes(TOUR)).toEqual([]);
    expect(WORLD.cities.map((c) => c.id)).toEqual(['sede', 'idiomas']);
    expect(WORLD.cities.every((c) => c.buildings.length >= 3 && c.buildings.filter((b) => b.room).length >= 1)).toBe(true);
    expect(TOUR.stops.length).toBeGreaterThan(0);
    expect(TOUR.stops.length).toBeLessThanOrEqual(MAX_STOPS);
    // O roteiro passa pelas duas cidades, por um prédio de fora e por uma sala.
    expect(new Set(TOUR.stops.map((s) => s.city)).size).toBe(2);
    expect(TOUR.stops.some((s) => s.building && !s.room)).toBe(true);
    expect(TOUR.stops.some((s) => s.room)).toBe(true);
  });

  it('o mundo com o avatar dentro de um prédio, uma chegada bloqueada ou um texto faltando não abre', () => {
    const sede = WORLD.cities[0];
    const blocked: World = { ...WORLD, cities: [{ ...sede, start: { x: -9, z: -4, heading: 0 } }, WORLD.cities[1]] };
    expect(worldProblems(blocked)).toContainEqual({ code: 'START_BLOCKED', path: '/cities/0/start' });
    // Um prédio colado na fachada de outro: a chegada diante do 1º cai dentro do 2º.
    const wall = { id: 'muro', labelKey: 'building.biblioteca', position: [-9, 1] as const, size: [6, 2, 2] as const, color: '#000' };
    const crowded: World = { ...WORLD, cities: [{ ...sede, buildings: [...sede.buildings, wall] }, WORLD.cities[1]] };
    expect(worldProblems(crowded)).toContainEqual({ code: 'ARRIVAL_BLOCKED', path: '/cities/0/buildings/0/position' });
    const noText: World = { ...WORLD, texts: { ...WORLD.texts, 'en-US': { ...WORLD.texts['en-US'], 'city.sede': ' ' } } };
    expect(worldProblems(noText)).toContainEqual({ code: 'TEXT_KEY_MISSING', path: '/cities/0/nameKey' });
    expect(() => toWorld({ ...worldData, cities: [] })).toThrow(/ao menos uma cidade/);
    expect(() => toWorld({ ...worldData, cities: [worldData.cities[0], worldData.cities[0]] })).toThrow(/ID_DUPLICATE@\/cities\/1\/id/);
  });
});

describe('tourProblems: o roteiro com o código e o caminho de cada problema', () => {
  it('o roteiro vazio e o de 31 paradas', () => {
    expect(codes(withStops([]))).toEqual(['TOUR_EMPTY@/stops']);
    const many = Array.from({ length: MAX_STOPS + 1 }, (_, i) => stop({ id: `s${i}` }));
    expect(codes(withStops(many))).toEqual(['TOO_MANY@/stops']);
    expect(codes(withStops(many.slice(0, MAX_STOPS)))).toEqual([]);
  });

  it('o id repetido, a cidade e o prédio que não existem', () => {
    expect(codes(withStops([stop(), stop()]))).toEqual(['ID_DUPLICATE@/stops/1/id']);
    expect(codes(withStops([stop({ city: 'marte' })]))).toEqual(['CITY_UNKNOWN@/stops/0/city']);
    expect(codes(withStops([stop({ building: 'castelo' })]))).toEqual(['BUILDING_UNKNOWN@/stops/0/building']);
    // O prédio de outra cidade também não vale.
    expect(codes(withStops([stop({ building: 'quiz' })]))).toEqual(['BUILDING_UNKNOWN@/stops/0/building']);
  });

  it('a sala pedida num prédio sem sala, ou sem prédio', () => {
    expect(codes(withStops([stop({ building: 'portal', room: true })]))).toEqual(['ROOM_MISSING@/stops/0/room']);
    expect(codes(withStops([stop({ room: true })]))).toEqual(['ROOM_MISSING@/stops/0/room']);
    expect(codes(withStops([stop({ building: 'auditorio', room: true })]))).toEqual([]);
  });

  it('o título, o texto e o nome da guia que faltam num idioma', () => {
    const texts = { ...TOUR.texts, 'en-US': { ...TOUR.texts['en-US'], 'stop.portal.text': '', 'guide.name': '  ' } };
    expect(codes({ ...TOUR, texts, stops: [stop(), stop({ id: 'y', titleKey: 'nao.existe' })] })).toEqual([
      'TEXT_KEY_MISSING@/guide/nameKey',
      'TEXT_KEY_MISSING@/stops/0/textKey',
      'TEXT_KEY_MISSING@/stops/1/titleKey',
      'TEXT_KEY_MISSING@/stops/1/textKey',
    ]);
  });

  it('toTour recusa o formato errado e o roteiro com problema, com o caminho', () => {
    expect(() => toTour({ ...tourData, stops: 'x' }, WORLD)).toThrow(/stops precisa ser uma lista/);
    expect(() => toTour({ ...tourData, stops: [{ id: 'a', city: 'sede' }] }, WORLD)).toThrow(/tour.stops\[0\]/);
    expect(() => toTour({ ...tourData, stops: [{ ...tourData.stops[0], room: 'sim' }] }, WORLD)).toThrow(/room, verdadeiro ou falso/);
    expect(() => toTour({ ...tourData, stops: [{ ...tourData.stops[0], city: 'marte' }] }, WORLD)).toThrow('CITY_UNKNOWN@/stops/0/city');
  });
});

describe('tourReducer: a máquina do tour', () => {
  const N = 6;
  const run = (events: TourEvent[], from: TourState = TOUR_OFF) => events.reduce((s, e) => tourReducer(s, e, N), from);
  const arrive = (e: TourEvent): TourEvent[] => [e, { type: 'arrived' }];

  it('começa na 1ª parada viajando, e chega', () => {
    expect(run([{ type: 'start' }])).toEqual({ status: 'traveling', index: 0 });
    expect(run(arrive({ type: 'start' }))).toEqual({ status: 'at', index: 0 });
  });

  it('retoma numa parada, e o índice fora da faixa fica na ponta', () => {
    expect(run([{ type: 'start', index: 3 }])).toEqual({ status: 'traveling', index: 3 });
    expect(run([{ type: 'start', index: 99 }])).toEqual({ status: 'traveling', index: N - 1 });
    expect(run([{ type: 'start', index: -2 }])).toEqual({ status: 'traveling', index: 0 });
    expect(run([{ type: 'start', index: Number.NaN }])).toEqual({ status: 'traveling', index: 0 });
  });

  it('vai e volta; o B na 1ª parada não faz nada', () => {
    const at0 = run(arrive({ type: 'start' }));
    const at1 = run(arrive({ type: 'next' }), at0);
    expect(at1).toEqual({ status: 'at', index: 1 });
    expect(run(arrive({ type: 'prev' }), at1)).toEqual({ status: 'at', index: 0 });
    expect(tourReducer(at0, { type: 'prev' }, N)).toBe(at0);
  });

  it('durante a viagem o N e o B não pulam paradas', () => {
    const traveling = run([...arrive({ type: 'start' }), { type: 'next' }]);
    expect(traveling).toEqual({ status: 'traveling', index: 1 });
    expect(tourReducer(traveling, { type: 'next' }, N)).toBe(traveling);
    expect(tourReducer(traveling, { type: 'prev' }, N)).toBe(traveling);
  });

  it('da última parada o N leva ao fim; do fim, o B volta à última e o N encerra', () => {
    const last = run(arrive({ type: 'start', index: N - 1 }));
    const end = tourReducer(last, { type: 'next' }, N);
    expect(end).toEqual({ status: 'end' });
    expect(tourReducer(end, { type: 'prev' }, N)).toEqual({ status: 'at', index: N - 1 });
    expect(tourReducer(end, { type: 'next' }, N)).toBe(TOUR_OFF);
    expect(run(arrive({ type: 'start', index: 0 }), end)).toEqual({ status: 'at', index: 0 });
  });

  it('sair fecha de qualquer estado; fechado, N, B e a chegada não fazem nada', () => {
    for (const s of [run([{ type: 'start' }]), run(arrive({ type: 'start' })), { status: 'end' } as const]) expect(tourReducer(s, { type: 'exit' }, N)).toBe(TOUR_OFF);
    for (const e of [{ type: 'next' }, { type: 'prev' }, { type: 'arrived' }, { type: 'exit' }] as TourEvent[]) expect(tourReducer(TOUR_OFF, e, N)).toBe(TOUR_OFF);
    expect(tourReducer(TOUR_OFF, { type: 'start' }, 0)).toBe(TOUR_OFF);
  });

  it('o que fica guardado para retomar e como se retoma', () => {
    expect(savedStop({ status: 'at', index: 2 })).toBe(2);
    expect(savedStop({ status: 'end' })).toBeNull();
    expect(savedStop({ status: 'traveling', index: 2 })).toBeUndefined();
    expect(savedStop(TOUR_OFF)).toBeUndefined();
    expect(resumeIndex('2', N)).toBe(2);
    expect(resumeIndex(null, N)).toBe(0);
    expect(resumeIndex('6', N)).toBe(0);
    expect(resumeIndex('-1', N)).toBe(0);
    expect(resumeIndex('abc', N)).toBe(0);
    expect(tourOpen(TOUR_OFF)).toBe(false);
    expect(tourOpen({ status: 'end' })).toBe(true);
    expect(stopIndex({ status: 'traveling', index: 4 })).toBe(4);
    expect(stopIndex({ status: 'end' })).toBeNull();
  });
});

describe('a chegada em cada parada', () => {
  const sede = cityOf(WORLD, 'sede')!;

  it('diante do prédio: no meio da fachada da porta, olhando para ele, num lugar livre', () => {
    const portal = buildingOf(sede, 'portal')!;
    const at = arrivalAt(portal);
    expect(at).toEqual({ x: portal.position[0], z: footprint(portal).maxZ + ARRIVAL_GAP, heading: Math.PI });
    expect(startIsFree({ ...cityAsCampus(sede), start: at })).toBe(true);
    expect(stopArrival(WORLD, TOUR.stops[1])).toEqual({ place: { city: 'sede', room: null }, spawn: at });
  });

  it('a parada só da cidade chega no começo dela; a da sala entra direto na sala', () => {
    const curso = TOUR.stops.find((s) => s.id === 'curso')!;
    expect(stopArrival(WORLD, curso)).toEqual({ place: { city: 'idiomas', room: null }, spawn: cityOf(WORLD, 'idiomas')!.start });
    const auditorio = TOUR.stops.find((s) => s.id === 'auditorio')!;
    const room = buildingOf(sede, 'auditorio')!.room!;
    expect(stopArrival(WORLD, auditorio)).toEqual({ place: { city: 'sede', room: 'auditorio' }, spawn: roomAsCampus(room).start });
  });

  it('entrar e sair da sala: sair volta para diante do prédio', () => {
    expect(enterRoom(WORLD, 'sede', 'portal')).toBeNull();
    const inside = enterRoom(WORLD, 'sede', 'auditorio')!;
    expect(inside.place).toEqual({ city: 'sede', room: 'auditorio' });
    expect(leaveRoom(WORLD, inside.place)).toEqual({ place: { city: 'sede', room: null }, spawn: arrivalAt(buildingOf(sede, 'auditorio')!) });
    expect(leaveRoom(WORLD, { city: 'sede', room: null })).toBeNull();
  });
});

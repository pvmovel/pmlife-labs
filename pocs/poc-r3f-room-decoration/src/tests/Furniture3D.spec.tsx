// O desenho dos móveis no grafo do three.js (US110), sem navegador: uma malha instanciada por modelo, com a posição, a
// altura e o giro de cada cópia; a comparação com uma malha por cópia; e o móvel que ainda está chegando. O carregamento
// dos arquivos é trocado por geometrias e texturas falsas.
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { BoxGeometry, Matrix4, Quaternion, Texture, Vector3, type InstancedMesh } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseFurnitureCatalog } from '../Domain/Furniture';
import type { Room } from '../Domain/Room';
import { autoRoomProps, instancesByModel } from '../Domain/RoomDecor';
import furniture from '../Content/furniture.generated.json';
import rooms from '../Content/rooms.json';

const pending = new Set<string>();
vi.mock('../Presentation/Engine3D/furnitureAssets', async (original) => {
  const real = await original<typeof import('../Presentation/Engine3D/furnitureAssets')>();
  return {
    ...real,
    loadAtlas: () => Promise.resolve(new Texture()),
    loadGeometry: (file: string) => (pending.has(file) ? new Promise(() => {}) : Promise.resolve(new BoxGeometry(1, 1, 1))),
  };
});
const { Furniture3D } = await import('../Presentation/Engine3D/Furniture3D');

const CATALOG = parseFurnitureCatalog(furniture);
const ROOM = (rooms.rooms as unknown as Room[])[0];
const PROPS = autoRoomProps(ROOM, CATALOG);
const GROUPS = instancesByModel(ROOM, CATALOG, PROPS);
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => pending.clear());

describe('os móveis no grafo', () => {
  it('uma malha instanciada por modelo, com uma cópia por objeto da sala', async () => {
    const r = await ReactThreeTestRenderer.create(<Furniture3D groups={GROUPS} catalog={CATALOG} quality={1024} instanced />);
    await ReactThreeTestRenderer.act(settle);
    const root = r.scene.findByProps({ name: 'moveis' });
    expect(root.children).toHaveLength(GROUPS.size);
    const copies = root.children.reduce((s, c) => s + (c.instance as unknown as InstancedMesh).count, 0);
    expect(copies).toBe(PROPS.length);
    expect(root.children.every((c) => (c.instance as unknown as InstancedMesh).isInstancedMesh)).toBe(true);
  });
  it('o quadro fica na parede, na altura dele, de frente para a sala', async () => {
    const [id, list] = [...GROUPS].find(([, l]) => l[0].y > 0)!;
    const r = await ReactThreeTestRenderer.create(<Furniture3D groups={GROUPS} catalog={CATALOG} quality={1024} instanced />);
    await ReactThreeTestRenderer.act(settle);
    const mesh = r.scene.findByProps({ name: `movel:${id}` }).instance as unknown as InstancedMesh;
    const m = new Matrix4();
    mesh.getMatrixAt(0, m);
    const p = new Vector3();
    const q = new Quaternion();
    m.decompose(p, q, new Vector3());
    expect([p.x, p.y, p.z].map((v) => +v.toFixed(3))).toEqual([list[0].x, list[0].y, list[0].z].map((v) => +v.toFixed(3)));
    // A frente do modelo (+z) aponta para dentro da sala.
    const front = new Vector3(0, 0, 1).applyQuaternion(q);
    expect(front.x).toBeCloseTo(Math.sin(list[0].rotationY));
    expect(front.z).toBeCloseTo(Math.cos(list[0].rotationY));
    expect(Math.abs(list[0].x) > 5 || Math.abs(list[0].z) > 5).toBe(true);
  });
  it('sem a instância, uma malha por cópia (a geometria e o material continuam compartilhados)', async () => {
    const r = await ReactThreeTestRenderer.create(<Furniture3D groups={GROUPS} catalog={CATALOG} quality={1024} instanced={false} />);
    await ReactThreeTestRenderer.act(settle);
    const meshes = r.scene.findAll((n) => n.instance.type === 'Mesh');
    expect(meshes).toHaveLength(PROPS.length);
    expect(new Set(meshes.map((n) => (n.instance as unknown as { material: unknown }).material)).size).toBe(1);
  });
  it('enquanto o GLB de um móvel não chega, ele fica de fora, e os outros aparecem', async () => {
    const [id] = [...GROUPS.keys()];
    pending.add(CATALOG.models.find((m) => m.id === id)!.file);
    const r = await ReactThreeTestRenderer.create(<Furniture3D groups={GROUPS} catalog={CATALOG} quality={1024} instanced />);
    await ReactThreeTestRenderer.act(settle);
    expect(r.scene.findByProps({ name: `carregando:${id}` }).children).toHaveLength(0);
    expect(r.scene.findAll((n) => (n.instance as unknown as { isMesh?: boolean }).isMesh === true).length).toBe(GROUPS.size - 1);
  });
});

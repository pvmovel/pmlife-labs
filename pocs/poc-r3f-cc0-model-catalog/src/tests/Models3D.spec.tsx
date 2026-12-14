// O desenho dos modelos no grafo do three.js (US68), sem navegador: 50 árvores numa malha instanciada só, as matrizes e a
// tinta de cada cópia, a comparação com uma malha por cópia e a caixa no lugar do prédio enquanto o GLB não chega. O
// carregamento dos arquivos é trocado por geometrias e texturas falsas.
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { BoxGeometry, Color, Matrix4, Texture, Vector3, type InstancedMesh } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toCampus } from '../Domain/Campus';
import { scatterProps, withBuildingModels } from '../Domain/Editing';
import { instancesByModel, toModelCatalog } from '../Domain/Models';
import grid3 from '../Content/cities/grid3.json';
import models from '../Content/models.generated.json';

const pending = new Set<string>();
vi.mock('../Presentation/Engine3D/modelAssets', async (original) => {
  const real = await original<typeof import('../Presentation/Engine3D/modelAssets')>();
  return {
    ...real,
    loadAtlas: () => Promise.resolve(new Texture()),
    loadGeometry: (file: string) => (pending.has(file) ? new Promise(() => {}) : Promise.resolve(new BoxGeometry(1, 1, 1))),
  };
});
const { Models3D } = await import('../Presentation/Engine3D/Models3D');

const CATALOG = toModelCatalog(models);
const GRID3 = toCampus(grid3);
const TREE = 'kenney-nature:arvore';
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => pending.clear());

describe('os modelos no grafo', () => {
  it('Gherkin: 50 árvores do mesmo modelo numa malha instanciada só, com a matriz de cada cópia', async () => {
    const c = scatterProps(GRID3, CATALOG, [TREE], 50, 11, 0.3);
    const groups = instancesByModel(c, CATALOG, 'stretch', 0.35);
    const r = await ReactThreeTestRenderer.create(<Models3D groups={groups} catalog={CATALOG} quality={1024} instanced />);
    await ReactThreeTestRenderer.act(settle);
    const root = r.scene.findByProps({ name: 'modelos' });
    expect(root.children).toHaveLength(1);
    const mesh = root.children[0].instance as unknown as InstancedMesh;
    expect(mesh.isInstancedMesh).toBe(true);
    expect(mesh.name).toBe(`modelo:${TREE}`);
    expect(mesh.count).toBe(50);
    const m = new Matrix4();
    mesh.getMatrixAt(7, m);
    const p = new Vector3().setFromMatrixPosition(m);
    expect(p.x).toBeCloseTo(c.props![7].at[0], 4);
    expect(p.z).toBeCloseTo(c.props![7].at[1], 4);
  });

  it('o prédio com modelo leva a tinta da cor dele; sem instância, uma malha por cópia', async () => {
    const c = withBuildingModels(GRID3, CATALOG);
    const groups = instancesByModel(c, CATALOG, 'stretch', 0.35);
    const first = c.buildings[0];
    const r = await ReactThreeTestRenderer.create(<Models3D groups={groups} catalog={CATALOG} quality={1024} instanced />);
    await ReactThreeTestRenderer.act(settle);
    const mesh = r.scene.findByProps({ name: `modelo:${first.model}` }).instance as unknown as InstancedMesh;
    const color = new Color();
    mesh.getColorAt(0, color);
    expect('#' + color.getHexString()).toBe(groups.get(first.model!)![0].tint);

    const separate = await ReactThreeTestRenderer.create(<Models3D groups={groups} catalog={CATALOG} quality={1024} instanced={false} />);
    await ReactThreeTestRenderer.act(settle);
    const meshes = separate.scene.findAll((n) => n.instance.type === 'Mesh');
    expect(meshes).toHaveLength(c.buildings.length);
  });

  it('enquanto o GLB do prédio não chega, a caixa dele fica no lugar (a cidade nunca some)', async () => {
    const c = withBuildingModels(GRID3, CATALOG);
    const groups = instancesByModel(c, CATALOG, 'stretch', 0.35);
    const id = c.buildings[0].model!;
    pending.add(CATALOG.models.find((m) => m.id === id)!.file);
    const r = await ReactThreeTestRenderer.create(<Models3D groups={groups} catalog={CATALOG} quality={1024} instanced />);
    await ReactThreeTestRenderer.act(settle);
    const box = r.scene.findByProps({ name: `carregando:${id}` });
    expect(box.children).toHaveLength(groups.get(id)!.length);
  });
});

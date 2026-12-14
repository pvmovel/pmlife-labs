// Os modelos da cidade (US68): uma malha instanciada por modelo, com as cópias que o domínio calculou
// (instancesByModel). 50 árvores iguais são 1 draw call. Todos os modelos dividem um material só (o atlas), e a cor de
// cada cópia vem da tinta do prédio (branco na decoração). Com `instanced` desligado, cada cópia vira uma malha própria:
// serve só para comparar os draw calls na demonstração.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Color, MeshStandardMaterial, Object3D, type BufferGeometry, type InstancedMesh, type Texture } from 'three';
import { modelOf, type Instance, type ModelCatalog } from '../../Domain/Models';
import { atlasMaterial, loadAtlas, loadGeometry, type AtlasQuality } from './modelAssets';

const dummy = new Object3D();
const color = new Color();

/** As cópias de um modelo numa malha instanciada: as matrizes e as cores são gravadas uma vez, não a cada quadro. */
function Instanced({ id, geometry, material, list }: { id: string; geometry: BufferGeometry; material: MeshStandardMaterial; list: readonly Instance[] }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    list.forEach((i, k) => {
      dummy.position.set(i.x, 0, i.z);
      dummy.rotation.set(0, i.rotationY, 0);
      dummy.scale.set(i.scale[0], i.scale[1], i.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
      mesh.setColorAt(k, color.set(i.tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // A esfera que envolve todas as cópias: sem ela, o corte do que está fora da câmera usaria só a da primeira.
    mesh.computeBoundingSphere();
  }, [list]);
  return <instancedMesh key={`${id}:${list.length}`} ref={ref} name={`modelo:${id}`} args={[geometry, material, list.length]} castShadow receiveShadow />;
}

/** As mesmas cópias, uma malha por cópia (a geometria e o atlas continuam compartilhados): só para comparar. */
function Separate({ id, geometry, material, list }: { id: string; geometry: BufferGeometry; material: MeshStandardMaterial; list: readonly Instance[] }) {
  const tinted = useMemo(() => {
    const byTint = new Map<string, MeshStandardMaterial>();
    for (const i of list) {
      if (byTint.has(i.tint)) continue;
      const m = material.clone();
      m.color.set(i.tint);
      byTint.set(i.tint, m);
    }
    return byTint;
  }, [list, material]);
  useEffect(() => () => tinted.forEach((m) => m.dispose()), [tinted]);
  return (
    <group name={`modelo:${id}`}>
      {list.map((i, k) => (
        <mesh key={k} name={`modelo:${id}:${k}`} geometry={geometry} material={tinted.get(i.tint)} position={[i.x, 0, i.z]} rotation={[0, i.rotationY, 0]} scale={i.scale as [number, number, number]} castShadow receiveShadow />
      ))}
    </group>
  );
}

/** Enquanto o GLB de um prédio chega, a caixa dele no lugar, do tamanho que o modelo vai ocupar: a cidade nunca some. */
function Placeholder({ id, size, list }: { id: string; size: readonly [number, number, number]; list: readonly Instance[] }) {
  return (
    <group name={`carregando:${id}`}>
      {list.map((i, k) => {
        const [w, h, d] = [size[0] * i.scale[0], size[1] * i.scale[1], size[2] * i.scale[2]];
        return (
          <mesh key={k} position={[i.x, h / 2, i.z]} rotation={[0, i.rotationY, 0]}>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color={i.tint} roughness={0.7} />
          </mesh>
        );
      })}
    </group>
  );
}

export function Models3D({ groups, catalog, quality, instanced }: { groups: Map<string, Instance[]>; catalog: ModelCatalog; quality: AtlasQuality; instanced: boolean }) {
  const [atlas, setAtlas] = useState<Texture | null>(null);
  const [geometries, setGeometries] = useState<Record<string, BufferGeometry>>({});
  useEffect(() => {
    let alive = true;
    loadAtlas(quality).then((t) => alive && setAtlas(t));
    return () => {
      alive = false;
    };
  }, [quality]);
  const ids = [...groups.keys()].sort().join(',');
  useEffect(() => {
    let alive = true;
    for (const id of ids ? ids.split(',') : []) {
      const m = modelOf(catalog, id);
      if (!m) continue;
      loadGeometry(m.file).then((g) => alive && setGeometries((all) => (all[id] ? all : { ...all, [id]: g })));
    }
    return () => {
      alive = false;
    };
  }, [ids, catalog]);
  const material = atlas ? atlasMaterial(quality, atlas) : null;
  return (
    <group name="modelos">
      {[...groups].map(([id, list]) => {
        const m = modelOf(catalog, id)!;
        const geometry = geometries[id];
        if (!geometry || !material) return m.kind === 'building' ? <Placeholder key={id} id={id} size={m.size} list={list} /> : null;
        return instanced ? <Instanced key={id} id={id} geometry={geometry} material={material} list={list} /> : <Separate key={id} id={id} geometry={geometry} material={material} list={list} />;
      })}
    </group>
  );
}

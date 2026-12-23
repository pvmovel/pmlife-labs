// Os móveis e os quadros da sala (US110): uma malha instanciada por modelo, com as cópias que o domínio calculou
// (instancesByModel), como os modelos da cidade (US68). Quatro cactos iguais são 1 draw call. Todos os móveis dividem um
// material só (o atlas do interior). Com `instanced` desligado, cada cópia vira uma malha própria: serve só para comparar
// os draw calls na demonstração.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Object3D, type BufferGeometry, type InstancedMesh, type MeshStandardMaterial, type Texture } from 'three';
import { modelOf, type FurnitureCatalog } from '../../Domain/Furniture';
import type { Instance } from '../../Domain/RoomDecor';
import { atlasMaterial, loadAtlas, loadGeometry, type AtlasQuality } from './furnitureAssets';

const dummy = new Object3D();

/** As cópias de um modelo numa malha instanciada: as matrizes são gravadas uma vez, não a cada quadro. */
function Instanced({ id, geometry, material, list }: { id: string; geometry: BufferGeometry; material: MeshStandardMaterial; list: readonly Instance[] }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    list.forEach((i, k) => {
      dummy.position.set(i.x, i.y, i.z);
      dummy.rotation.set(0, i.rotationY, 0);
      dummy.scale.setScalar(i.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    // A esfera que envolve todas as cópias: sem ela, o corte do que está fora da câmera usaria só a da primeira.
    mesh.computeBoundingSphere();
  }, [list]);
  return <instancedMesh key={`${id}:${list.length}`} ref={ref} name={`movel:${id}`} args={[geometry, material, list.length]} castShadow receiveShadow />;
}

/** As mesmas cópias, uma malha por cópia (a geometria e o atlas continuam compartilhados): só para comparar. */
function Separate({ id, geometry, material, list }: { id: string; geometry: BufferGeometry; material: MeshStandardMaterial; list: readonly Instance[] }) {
  return (
    <group name={`movel:${id}`}>
      {list.map((i, k) => (
        <mesh key={k} geometry={geometry} material={material} position={[i.x, i.y, i.z]} rotation={[0, i.rotationY, 0]} scale={i.scale} castShadow receiveShadow />
      ))}
    </group>
  );
}

export function Furniture3D({ groups, catalog, quality, instanced }: { groups: Map<string, Instance[]>; catalog: FurnitureCatalog; quality: AtlasQuality; instanced: boolean }) {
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
    <group name="moveis">
      {[...groups].map(([id, list]) => {
        const geometry = geometries[id];
        // Enquanto o GLB chega, o móvel não aparece (a sala, as estações e a colisão já estão lá).
        if (!geometry || !material) return <group key={id} name={`carregando:${id}`} />;
        return instanced ? <Instanced key={id} id={id} geometry={geometry} material={material} list={list} /> : <Separate key={id} id={id} geometry={geometry} material={material} list={list} />;
      })}
    </group>
  );
}

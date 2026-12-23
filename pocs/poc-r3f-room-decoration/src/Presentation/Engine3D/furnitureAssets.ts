// Os arquivos dos móveis no 3D (US110), como os modelos da cidade (US68). Os GLB e o atlas do interior são importados
// pelo código (import.meta.glob com ?url): o build dá um hash a cada um, e o navegador nunca fica com uma versão velha (a
// regra do cache do PMLife; o Cloudflare segura o estático sem hash por 4 h). Cada GLB só é baixado quando a sala usa o
// móvel; o atlas do interior é um só (a textura do próprio pacote), separado do atlas da cidade, que não muda.
import { BufferAttribute, MeshStandardMaterial, NearestFilter, SRGBColorSpace, TextureLoader, type BufferGeometry, type Mesh, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** A resolução do atlas: 1024 px no computador, 512 px no celular (a qualidade adaptativa da US56). */
export type AtlasQuality = 1024 | 512;

const GLB = import.meta.glob('../../Content/furniture/glb/*.glb', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const ATLAS = import.meta.glob('../../Content/furniture/textures/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** A URL (com hash) do GLB de um modelo do catálogo. */
export function glbUrl(file: string): string {
  const url = GLB[`../../Content/furniture/glb/${file}`];
  if (!url) throw new Error(`móvel sem arquivo: ${file}`);
  return url;
}

/** A URL (com hash) do atlas na resolução pedida. */
export function atlasUrl(quality: AtlasQuality): string {
  return ATLAS[`../../Content/furniture/textures/interior-${quality}.png`];
}

declare global {
  interface Window {
    /** Os GLB já baixados (o nome do arquivo) e o atlas enviado à GPU (px). */
    __furnitureFiles?: { glb: string[]; atlasPx: number };
  }
}

export const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const geometries = new Map<string, Promise<BufferGeometry>>();
const fetched = new Set<string>();
let atlasPx = 0;
const publish = () => {
  window.__furnitureFiles = { glb: [...fetched].sort(), atlasPx };
};

/** Uma cópia do atributo em ponto flutuante (o Meshopt grava a posição e a normal quantizadas, em inteiros). */
function toFloat(a: BufferAttribute): BufferAttribute {
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
  return new BufferAttribute(out, a.itemSize);
}

/**
 * A geometria do modelo (a malha única que o preparo gravou), baixada uma vez só.
 *
 * @remarks
 * A quantização guarda a posição num cubo de -1 a 1 e põe a escala e o deslocamento de volta na matriz do nó. A malha
 * instanciada usa só a geometria, então a matriz do nó é aplicada nela aqui, uma vez, em ponto flutuante.
 */
export function loadGeometry(file: string): Promise<BufferGeometry> {
  let p = geometries.get(file);
  if (!p) {
    p = gltfLoader.loadAsync(glbUrl(file)).then((gltf) => {
      let mesh: Mesh | null = null;
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => {
        if (!mesh && (o as Mesh).isMesh) mesh = o as Mesh;
      });
      if (!mesh) throw new Error(`${file}: sem malha`);
      const { geometry: source, matrixWorld } = mesh as Mesh;
      const geometry = source.clone();
      for (const name of ['position', 'normal']) geometry.setAttribute(name, toFloat(source.getAttribute(name) as BufferAttribute));
      geometry.applyMatrix4(matrixWorld);
      fetched.add(file);
      publish();
      return geometry;
    });
    geometries.set(file, p);
  }
  return p;
}

const textures = new Map<AtlasQuality, Promise<Texture>>();
/** O atlas, com o filtro do pixel mais perto (é uma paleta: misturar cores borraria as bordas) e sem mipmaps. */
export function loadAtlas(quality: AtlasQuality): Promise<Texture> {
  let p = textures.get(quality);
  if (!p) {
    p = new TextureLoader().loadAsync(atlasUrl(quality)).then((t) => {
      t.colorSpace = SRGBColorSpace;
      t.flipY = false; // o UV do glTF começa no canto de cima
      t.magFilter = NearestFilter;
      t.minFilter = NearestFilter;
      t.generateMipmaps = false;
      t.name = `interior-${quality}`;
      atlasPx = quality;
      publish();
      return t;
    });
    textures.set(quality, p);
  }
  return p;
}

const materials = new Map<AtlasQuality, MeshStandardMaterial>();
/** O material único de todos os móveis: o atlas do interior. */
export function atlasMaterial(quality: AtlasQuality, map: Texture): MeshStandardMaterial {
  let m = materials.get(quality);
  if (!m) {
    m = new MeshStandardMaterial({ map, roughness: 0.8, metalness: 0 });
    m.name = 'interior';
    materials.set(quality, m);
  }
  return m;
}

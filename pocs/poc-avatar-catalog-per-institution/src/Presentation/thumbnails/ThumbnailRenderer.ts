// O renderizador único das miniaturas (US91): um só WebGLRenderer, num canvas fora da página, desenha um personagem por
// vez e guarda a imagem. Assim a grade de 44 personagens custa 1 contexto WebGL (o navegador limita a uns 16 por
// página) e a GPU fica só com as paletas no fim: cada personagem é carregado, desenhado na pose de parado e descartado.
import {
  AmbientLight,
  AnimationMixer,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  PerspectiveCamera,
  Scene,
  SkinnedMesh,
  SRGBColorSpace,
  TextureLoader,
  WebGLRenderer,
  type Material,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { AvatarModel } from '../../Domain/AvatarLook';
import type { ModelFiles } from '../avatarCatalog';

export interface Thumb {
  readonly url: string;
  readonly bytes: number;
  readonly ms: number;
}

export class ThumbnailRenderer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(28, 1, 0.1, 20);
  private readonly loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private readonly textures = new Map<string, Promise<Texture>>();
  readonly canvas: HTMLCanvasElement;

  constructor(readonly size = 128) {
    this.canvas = document.createElement('canvas');
    // preserveDrawingBuffer: o toBlob lê a imagem depois do render, fora do quadro em que ela foi desenhada.
    this.renderer = new WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(size, size, false);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.scene.add(new AmbientLight('#ffffff', 1.6));
    const sun = new DirectionalLight('#ffffff', 2.2);
    sun.position.set(1.5, 3, 2.5);
    this.scene.add(sun);
    // De frente, um pouco de lado e de cima: o rosto e a roupa aparecem; todos com a mesma altura (1 unidade).
    this.camera.position.set(0.9, 0.85, 2.6);
    this.camera.lookAt(0, 0.5, 0);
  }

  private texture(url: string, nearest: boolean): Promise<Texture> {
    let tex = this.textures.get(url);
    if (!tex) {
      tex = new TextureLoader().loadAsync(url).then((t) => {
        t.flipY = false; // o glTF lê a textura de cima para baixo
        t.colorSpace = SRGBColorSpace;
        if (nearest) t.magFilter = NearestFilter;
        return t;
      });
      this.textures.set(url, tex);
    }
    return tex;
  }

  /** Desenha um personagem na pose de parado e devolve a imagem (WebP; PNG onde o navegador não gera WebP). */
  async render(model: AvatarModel, files: ModelFiles): Promise<Thumb> {
    const t0 = performance.now();
    const [gltf, map, emissive] = await Promise.all([
      this.loader.loadAsync(files.glb),
      files.map ? this.texture(files.map, files.nearest) : null,
      files.emissive ? this.texture(files.emissive, true) : null,
    ]);
    const root = gltf.scene;
    const scale = 1 / model.height;
    root.scale.setScalar(scale);
    root.position.y = -model.minY * scale;
    root.rotation.y = 0.35;
    const materials: Material[] = [];
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const mat = (o.material as MeshStandardMaterial).clone();
      mat.map = map;
      if (emissive) {
        mat.emissiveMap = emissive;
        mat.emissive.set('#ffffff');
      }
      o.material = mat;
      o.frustumCulled = false; // a caixa da malha com esqueleto é a da pose de ligação
      materials.push(mat);
    });
    const mixer = new AnimationMixer(root);
    const idle = gltf.animations.find((a) => a.name === 'idle');
    if (idle) {
      mixer.clipAction(idle).play();
      mixer.update(0.2);
    }
    this.scene.add(root);
    this.renderer.render(this.scene, this.camera);
    const blob = await new Promise<Blob>((resolve, reject) => this.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/webp', 0.9));
    // Descarta o personagem: malhas, materiais e a textura dos ossos (o three cria uma por esqueleto no primeiro render,
    // e ela não sai com a malha) deixam a GPU; as paletas ficam (são do pacote, as próximas reaproveitam).
    this.scene.remove(root);
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    root.traverse((o) => {
      if (o instanceof SkinnedMesh) o.skeleton.dispose();
      if (o instanceof Mesh) o.geometry.dispose();
    });
    materials.forEach((m) => m.dispose());
    return { url: URL.createObjectURL(blob), bytes: blob.size, ms: performance.now() - t0 };
  }

  /** O que ficou na GPU: as malhas devem voltar a 0, e as texturas são só as paletas dos pacotes. */
  memory(): { geometries: number; textures: number } {
    return { geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures };
  }

  dispose(): void {
    void Promise.all(this.textures.values()).then((ts) => ts.forEach((t) => t.dispose()));
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

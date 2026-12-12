// Os arquivos dos avatares no 3D (US65; as URLs com hash vêm de ../avatarCatalog). O GLB vem comprimido com Meshopt;
// a paleta de cada pacote é baixada e enviada à GPU uma vez só, e cada avatar ganha um material próprio que troca a cor
// da pele e da roupa no shader, sem copiar a textura.
import { Color, MeshStandardMaterial, NearestFilter, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { PARTS, paletteOf, type AvatarCatalog, type AvatarLook, type AvatarModel } from '../../Domain/AvatarLook';
import { CATALOG, textureUrl, type TextureQuality } from '../avatarCatalog';

export { CATALOG, modelUrl, type TextureQuality } from '../avatarCatalog';

export const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

const textures = new Map<string, Texture>();
/** A paleta de um pacote, na resolução pedida, baixada uma vez só (o primeiro pedido carrega; os outros reaproveitam). */
export function paletteTexture(key: string, quality: TextureQuality, nearest: boolean): Texture {
  const id = `${key}-${quality}`;
  let tex = textures.get(id);
  if (!tex) {
    tex = new TextureLoader().load(textureUrl(id));
    tex.name = id;
    tex.flipY = false; // o glTF lê a textura de cima para baixo
    tex.colorSpace = SRGBColorSpace;
    if (nearest) tex.magFilter = NearestFilter;
    textures.set(id, tex);
  }
  return tex;
}

/** As texturas já enviadas, para o painel somar a memória da GPU. */
export function loadedTextures(): Texture[] {
  return [...textures.values()];
}

/** Os uniforms de cor de um avatar: a cor de cada parte, se ela está trocada e o brilho médio da textura. */
export interface PartUniforms {
  uPartColor: { value: Color[] };
  uPartOn: { value: number[] };
  uPartLuma: { value: number[] };
  uShowParts: { value: number };
}

/**
 * O material de um avatar: o da paleta do pacote, com o shader que troca a cor das partes marcadas (_PART).
 *
 * @remarks
 * A cor nova multiplica o brilho relativo do texel (o brilho dele ÷ o brilho médio da parte): o degradê e o sombreado
 * pintados na textura continuam, e a textura não é copiada por combinação de cores. Todos os avatares usam o mesmo
 * programa de shader (`customProgramCacheKey`), então trocar a cor não compila nada.
 */
export function avatarMaterial(base: MeshStandardMaterial, model: AvatarModel, quality: TextureQuality): { material: MeshStandardMaterial; uniforms: PartUniforms } {
  const pack = CATALOG.packs.find((p) => p.id === model.pack)!;
  const material = base.clone();
  material.map = model.map ? paletteTexture(model.map, quality, pack.filter === 'nearest') : null;
  if (model.emissive) {
    material.emissiveMap = paletteTexture(model.emissive, quality, true);
    material.emissive = new Color('#ffffff');
  }
  const uniforms: PartUniforms = {
    uPartColor: { value: PARTS.map(() => new Color('#ffffff')) },
    uPartOn: { value: [0, 0, 0] },
    uPartLuma: { value: PARTS.map((p) => Math.max(0.02, model.meanLuma[p])) },
    uShowParts: { value: 0 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _part;\nflat varying int vPart;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = int(_part + 0.5);');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nflat varying int vPart;\nuniform vec3 uPartColor[3];\nuniform float uPartOn[3];\nuniform float uPartLuma[3];\nuniform float uShowParts;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if (vPart > 0) {
          int k = vPart - 1;
          if (uShowParts > 0.5) {
            diffuseColor.rgb = k == 0 ? vec3(0.95, 0.35, 0.35) : (k == 1 ? vec3(0.3, 0.85, 0.4) : vec3(0.3, 0.5, 1.0));
          } else if (uPartOn[k] > 0.5) {
            float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            diffuseColor.rgb = uPartColor[k] * clamp(l / uPartLuma[k], 0.55, 1.45);
          }
        }`,
      );
  };
  material.customProgramCacheKey = () => 'avatar-parts';
  return { material, uniforms };
}

/** Aplica as cores da escolha nos uniforms (sem recriar o material). */
export function applyLook(uniforms: PartUniforms, look: AvatarLook, catalog: AvatarCatalog = CATALOG): void {
  PARTS.forEach((part, i) => {
    const v = look[part];
    uniforms.uPartOn.value[i] = v === null ? 0 : 1;
    if (v !== null) uniforms.uPartColor.value[i].set(paletteOf(catalog, part)[v]);
  });
}

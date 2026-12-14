// Um prédio: só traduz o dado (posição, tamanho, cor, rótulo) em objetos 3D. Nenhum prédio existe no código. Desde a
// US90, a fachada tem a textura da cidade (ou a do prédio), TINGIDA pela cor dele: cada prédio continua com a sua cor,
// e a fachada ganha o desenho. As fachadas com janelas (`tint: false`) só ganham um toque da cor. A repetição segue o tamanho do prédio, para o tijolo não esticar num prédio largo.
// Desde a US68, o prédio com modelo não desenha a caixa (`body={false}`): o corpo vem da malha instanciada do modelo, e
// aqui ficam só o rótulo e o contorno do alcance.
import { Billboard, Text } from '@react-three/drei';
import { Color, MeshBasicMaterial } from 'three';
import type { Building } from '../../Domain/Campus';
import type { Surface } from '../../Domain/Surfaces';
import { useSurfaceTexture, type TextureQuality } from './surfaceTextures';
import labelFont from '@fontsource/inter/files/inter-latin-600-normal.woff?url';

// Material dos rótulos sem teste de profundidade: o troika deriva o material do texto a partir deste, então o rótulo é
// desenhado por cima de qualquer prédio.
const LABEL_MATERIAL = new MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true });

export function Building3D({ building, label, facade, quality, highlighted = false, body = true }: { building: Building; label: string; facade: Surface; quality: TextureQuality; highlighted?: boolean; body?: boolean }) {
  const [x, z] = building.position;
  const [w, h, d] = building.size;
  // Cada face da caixa vai de 0 a 1 na textura: a repetição usa o lado maior, para o desenho não esticar.
  const map = useSurfaceTexture(body ? facade : { ...facade, file: undefined }, quality, [Math.max(w, d) / facade.tile, h / facade.tile]);
  // Fachada com janelas (tint: false): a cor do prédio só tinge de leve (20%), para o vidro não sair colorido.
  const color = map && facade.tint === false ? '#' + new Color('#ffffff').lerp(new Color(building.color), 0.2).getHexString() : building.color;
  return (
    <group name={building.id} position={[x, 0, z]}>
      {/* Contorno no chão quando o avatar está no alcance: mostra com qual prédio o aviso fala. */}
      {highlighted && (
        <mesh name={`${building.id}:alcance`} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <planeGeometry args={[w + 0.6, d + 0.6]} />
          <meshBasicMaterial color="#fab005" transparent opacity={0.45} />
        </mesh>
      )}
      {body && (
        <mesh name={`${building.id}:corpo`} position={[0, h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial key={map ? map.uuid : 'liso'} map={map} color={color} roughness={0.6} metalness={0.05} />
        </mesh>
      )}
      {/* Fonte local, importada pelo código (sai com hash no build): nada de CDN nem cache velho. */}
      <Billboard position={[0, h + 0.8, 0]}>
        <Text font={labelFont} fontSize={0.6} color="#ffffff" anchorX="center" anchorY="middle" outlineWidth={0.04} outlineColor="#0b1120" renderOrder={10} material={LABEL_MATERIAL}>
          {label}
        </Text>
      </Billboard>
    </group>
  );
}

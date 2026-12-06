// Os objetos da sala em 3D (US75, US82): o totem de vídeo e o quadro, cada um na parede ou em pé no chão. Na parede, a
// posição vem do wallAnchor (a mesma conta do editor do mundo), e a altura vem do tamanho (o médio e o grande em 16:9,
// com o texto e o play na mesma escala); no chão, do centro (x, z) e da frente (facing). O
// totem no chão é a mesma tela num pedestal; o quadro no chão vira uma placa de aviso num poste. Clicar ou tocar num
// totem abre o vídeo (como o E). O texto usa a fonte Inter do build: nada vem de outra origem. A placa de imagem
// (complemento, 2026-12-06) mostra a imagem sempre com a proporção do arquivo (signFit): sem altura escolhida, a
// moldura abraça a imagem; com a altura (ou no médio e no grande), a moldura é o retângulo todo e a imagem fica no meio.
// As imagens de exemplo são importadas pelo código (com hash no nome, sem cache velho).
import { Text } from '@react-three/drei';
import { useLoader, type ThreeEvent } from '@react-three/fiber';
import { SRGBColorSpace, TextureLoader } from 'three';
import portraitUrl from '../../Content/images/placa-retrato.png?url';
import stripUrl from '../../Content/images/placa-faixa.png?url';
import labelFont from '@fontsource/inter/files/inter-latin-600-normal.woff?url';
import { FLOOR_DEPTH, facingRotation, itemCenterY, itemHeight, placementOf, signFit, SMALL_HEIGHT, TOTEM_DEPTH, WALL_THICKNESS, wallAnchor, type RoomItem, type SignImage, type Station } from '../../Domain/Room';

const BOARD_DEPTH = 0.05;

/** A tela do totem (a moldura, a tela escura com o play e o título), com a frente em +z. */
function TotemScreen({ width, height = SMALL_HEIGHT.totem, title, highlighted }: { width: number; height?: number; title: string; highlighted: boolean }) {
  const front = TOTEM_DEPTH / 2 + 0.005;
  // Tudo na escala da tela: o pequeno (1,5 m) é a medida de antes; o grande cresce junto (o play, a faixa do título).
  const k = height / SMALL_HEIGHT.totem;
  const band = 0.46 * k;
  return (
    <>
      <mesh name="painel" castShadow>
        <boxGeometry args={[width, height, TOTEM_DEPTH]} />
        <meshStandardMaterial color={highlighted ? '#fab005' : '#334155'} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.08 * k, front]}>
        <planeGeometry args={[width - 0.2 * k, height - band]} />
        <meshBasicMaterial color="#0b1120" />
      </mesh>
      <mesh position={[0, 0.08 * k, front + 0.005]}>
        <circleGeometry args={[0.22 * k, 32]} />
        <meshBasicMaterial color="#e03131" />
      </mesh>
      <mesh position={[0.03 * k, 0.08 * k, front + 0.01]} rotation={[0, 0, -Math.PI / 2]}>
        <circleGeometry args={[0.1 * k, 3]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <Text font={labelFont} position={[0, -height / 2 + 0.17 * k, front]} fontSize={0.14 * k} maxWidth={width - 0.2 * k} anchorX="center" anchorY="middle" textAlign="center" color="#f8fafc">
        {title}
      </Text>
    </>
  );
}

/** O quadro de texto (na parede) ou a face da placa (no chão), com a frente em +z. */
function BoardFace({ width, height, text }: { width: number; height: number; text: string }) {
  // O texto cresce com o quadro (o pequeno, de 1,2 m, é a medida de antes), sem passar de um terço da altura por linha.
  const fontSize = Math.min(0.16 * (height / SMALL_HEIGHT.board), height / 6);
  return (
    <>
      <mesh name="painel" castShadow>
        <boxGeometry args={[width, height, BOARD_DEPTH]} />
        <meshStandardMaterial color="#f1f3f5" roughness={0.6} />
      </mesh>
      <Text font={labelFont} position={[0, 0, BOARD_DEPTH / 2 + 0.005]} fontSize={fontSize} maxWidth={width - 0.25 - fontSize} anchorX="center" anchorY="middle" textAlign="center" color="#1b1c1f">
        {text}
      </Text>
    </>
  );
}

const SIGN_URLS: Readonly<Record<SignImage, string>> = { portrait: portraitUrl, strip: stripUrl };
/** A moldura em volta da imagem da placa, em metros. */
const SIGN_FRAME = 0.06;

/**
 * A placa de imagem, com a frente em +z. `hug`: a moldura do tamanho da imagem (a placa pequena sem altura escolhida);
 * senão, a moldura é o retângulo `width` × `height`, e a imagem fica no meio dele, sem deformar.
 */
function SignFace({ image, width, height, hug }: { image: SignImage; width: number; height: number; hug: boolean }) {
  const texture = useLoader(TextureLoader, SIGN_URLS[image]);
  texture.colorSpace = SRGBColorSpace;
  const img = texture.image as { width: number; height: number };
  const fit = signFit(width - 2 * SIGN_FRAME, height - 2 * SIGN_FRAME, img.height / img.width);
  const frameW = hug ? fit.width + 2 * SIGN_FRAME : width;
  const frameH = hug ? fit.height + 2 * SIGN_FRAME : height;
  return (
    <>
      <mesh name="painel" castShadow userData={{ imageAspect: img.height / img.width }}>
        <boxGeometry args={[frameW, frameH, BOARD_DEPTH]} />
        <meshStandardMaterial color="#334155" roughness={0.5} />
      </mesh>
      <mesh name="imagem" position={[0, 0, BOARD_DEPTH / 2 + 0.004]}>
        <planeGeometry args={[fit.width, fit.height]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </>
  );
}

export function RoomItem3D({ item, halfSize, label, highlighted, onPick }: { item: RoomItem; halfSize: number; label: string; highlighted: boolean; onPick: () => void }) {
  const floor = placementOf(item) === 'floor';
  const totem = item.kind === 'totem';
  const pick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onPick();
  };
  const pointer = totem ? { onClick: pick, onPointerOver: () => (document.body.style.cursor = 'pointer'), onPointerOut: () => (document.body.style.cursor = '') } : {};
  const name = `item:${item.id}:${floor ? 'floor' : `wall:${item.size ?? 'small'}`}`;
  const sign = item.kind === 'sign';
  if (!floor) {
    const inset = WALL_THICKNESS / 2 + (totem ? TOTEM_DEPTH : BOARD_DEPTH) / 2;
    const a = wallAnchor(halfSize, item.wall ?? 'north', item.offset ?? 0, inset);
    return (
      <group name={name} position={[a.x, itemCenterY(item), a.z]} rotation={[0, a.rotationY, 0]} userData={{ height: itemHeight(item), width: item.width }} {...pointer}>
        {totem ? (
          <TotemScreen width={item.width} height={itemHeight(item)} title={label} highlighted={highlighted} />
        ) : sign ? (
          <SignFace image={item.image ?? 'portrait'} width={item.width} height={itemHeight(item)} hug={item.height === undefined && (item.size ?? 'small') === 'small'} />
        ) : (
          <BoardFace width={item.width} height={itemHeight(item)} text={label} />
        )}
      </group>
    );
  }
  // No chão: o pedestal (o que o avatar não atravessa) e, em cima, a tela do totem ou a placa num poste.
  return (
    <group name={name} position={[item.x ?? 0, 0, item.z ?? 0]} rotation={[0, facingRotation(item.facing ?? 'south'), 0]} {...pointer}>
      <mesh position={[0, 0.05, 0]} receiveShadow castShadow>
        <boxGeometry args={[item.width, 0.1, FLOOR_DEPTH]} />
        <meshStandardMaterial color="#495057" roughness={0.8} />
      </mesh>
      {totem ? (
        <>
          <mesh position={[0, 0.5, 0]} castShadow>
            <boxGeometry args={[0.2, 0.8, 0.2]} />
            <meshStandardMaterial color="#495057" />
          </mesh>
          <group position={[0, 1.55, 0]}>
            <TotemScreen width={item.width} title={label} highlighted={highlighted} />
          </group>
        </>
      ) : (
        <>
          <mesh position={[0, 0.6, 0]} castShadow>
            <cylinderGeometry args={[0.05, 0.05, 1.1, 12]} />
            <meshStandardMaterial color="#868e96" />
          </mesh>
          <group position={[0, 1.4, 0.03]}>
            {sign ? <SignFace image={item.image ?? 'portrait'} width={item.width} height={0.8} hug /> : <BoardFace width={item.width} height={0.8} text={label} />}
          </group>
        </>
      )}
    </group>
  );
}

/** A mesa de uma estação (o obstáculo e o alvo das missões, como no produto), com o nome por cima. */
export function Station3D({ station, label }: { station: Station; label: string }) {
  const [w, h, d] = station.size;
  return (
    <group name={`estacao:${station.id}`} position={[station.position[0], 0, station.position[1]]}>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color="#1971c2" roughness={0.6} />
      </mesh>
      <Text font={labelFont} position={[0, h + 0.35, 0]} fontSize={0.22} anchorX="center" anchorY="middle" color="#f8fafc" outlineWidth={0.02} outlineColor="#1b1c1f">
        {label}
      </Text>
    </group>
  );
}

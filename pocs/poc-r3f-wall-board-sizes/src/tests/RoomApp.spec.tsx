// Os cenários do Gherkin da US82 na tela: o master escolhe o tamanho de cada quadro no editor e publica; a parede cheia
// e o grande na parede da porta são recusados sem gravar nada, com as partes livres; as paredes sobem e descem com o
// quadro mais alto; e o que a US75 garantia continua (o totem no chão abre o vídeo pelo E; 5 pequenos na parede da
// porta). A cena 3D é trocada por uma falsa que guarda as props (o 3D de verdade está no e2e).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Room } from '../Domain/Room';
import { App } from '../Presentation/App';
import { I18nProvider } from '../Presentation/i18n/I18n';

type SceneProps = { room: Room; onNearbyChange: (id: string | null) => void; paused: boolean; ariaLabel: string };
const scene: { props: SceneProps | null } = { props: null };
vi.mock('../Presentation/Engine3D/RoomCanvas', () => ({
  default: (props: SceneProps) => {
    useEffect(() => {
      scene.props = props;
    });
    return <div role="img" aria-label={props.ariaLabel} />;
  },
}));

const renderApp = async (initial: 'pt-BR' | 'en-US' = 'pt-BR') => {
  render(
    <I18nProvider initial={initial}>
      <App timeoutMs={60_000} />
    </I18nProvider>,
  );
  await waitFor(() => expect(scene.props).not.toBeNull());
};
const room = () => scene.props?.room as Room;
const itemOf = (id: string) => room().items.find((i) => i.id === id);
const set = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const publish = () => fireEvent.click(screen.getByTestId('publish'));
const problems = () => within(screen.getByTestId('editor-problems')).getAllByRole('listitem');

beforeEach(() => {
  scene.props = null;
});

describe('US82 na tela: o tamanho dos quadros', () => {
  it('Gherkin "Mudar o tamanho": o quadro pequeno vira médio, com a largura do médio, e a sala publica', async () => {
    await renderApp();
    expect(screen.getByTestId('size-quadro-aviso')).toHaveValue('small');
    set('size-quadro-aviso', 'medium');
    publish();
    expect(screen.getByTestId('editor-status')).toHaveTextContent('Publicado.');
    expect(itemOf('quadro-aviso')).toMatchObject({ size: 'medium', width: 4.8, wall: 'south' });
    // A sul: o totem, a faixa (3 partes cada) e o médio (5).
    expect(screen.getByTestId('wall-counts')).toHaveTextContent('sul 11');
  });

  it('Gherkin "Parede cheia": um médio na parede leste (3 médios) é recusado com as partes livres; na sul, cabe um pequeno', async () => {
    await renderApp();
    const before = room();
    set('add-wall', 'east');
    set('add-size', 'medium');
    fireEvent.click(screen.getByTestId('add-board'));
    expect(problems().map((li) => li.textContent)).toContain('a parede leste só tem 0 de 15 partes livres (“Quadro novo” não cabe)');
    expect(room()).toBe(before);
    // A sul tem 9 de 15 partes usadas (o totem, o quadro e a faixa), mas o trecho livre (de 2,2 a 6,4 m) tem 4,2 m:
    // o médio (4,8 m) não cabe ali, o pequeno sim.
    set('add-wall', 'south');
    set('add-size', 'small');
    fireEvent.click(screen.getByTestId('add-board'));
    expect(screen.getByTestId('editor-status')).toHaveTextContent('Quadro acrescentado na parede sul.');
    expect(room().items.at(-1)).toMatchObject({ size: 'small', width: 2.4, wall: 'south' });
  });

  it('Gherkin "O grande na parede da porta": recusado, porque cobre a porta, e nada é gravado', async () => {
    await renderApp();
    const before = room();
    set('size-quadro-aviso', 'large');
    publish();
    const li = problems().find((x) => x.dataset.code === 'WALL_ITEM_ON_DOOR');
    expect(li).toHaveTextContent('“Aviso: a prova abre na segunda” está sobre a porta');
    expect(room()).toBe(before);
  });

  it('Gherkin "A parede cresce": com o totem grande, 10,5 m; com ele pequeno, a altura do médio mais alto (3,7 m)', async () => {
    await renderApp();
    expect(screen.getByTestId('wall-height')).toHaveTextContent('Altura das paredes: 10,5 m');
    expect(screen.getByRole('img')).toHaveAccessibleName(/paredes de 10,5 m/);
    set('size-aula-magna', 'small');
    publish();
    expect(itemOf('aula-magna')).toMatchObject({ size: 'small', width: 2.4 });
    expect(screen.getByRole('img')).toHaveAccessibleName(/paredes de 3,7 m/);
  });

  it('Gherkin "Documento de antes continua igual": o totem sem tamanho aparece como pequeno, com a largura de antes', async () => {
    await renderApp();
    expect(itemOf('aula-2')).toEqual({ id: 'aula-2', kind: 'totem', textKey: 'items.aula2', width: 2.4, videoId: 'M7lc1UVf-VE', wall: 'south', offset: -3 });
    expect(screen.getByTestId('size-aula-2')).toHaveValue('small');
  });

  it('a sala nova: a parede da porta recebe 5 pequenos de 2,4 m (a garantia da US75); o sexto passa das 15 partes', async () => {
    await renderApp();
    fireEvent.click(screen.getByTestId('new-room'));
    expect(screen.getByTestId('editor-status')).toHaveTextContent('paredes de 18 m');
    set('add-wall', 'south');
    for (let k = 0; k < 5; k++) fireEvent.click(screen.getByTestId('add-board'));
    expect(room().items.filter((i) => i.wall === 'south')).toHaveLength(5);
    expect(room().items.every((i) => i.width === 2.4)).toBe(true);
    expect(screen.getByTestId('wall-counts')).toHaveTextContent('sul 15');
    expect(screen.getByTestId('wall-height')).toHaveTextContent('3 m');
    fireEvent.click(screen.getByTestId('add-board'));
    expect(problems()[0].dataset.code).toBe('WALL_PARTS_FULL');
  });

  it('a US75 continua: o totem pequeno vai para o chão, perde o seletor de tamanho, e o E abre o vídeo', async () => {
    await renderApp();
    fireEvent.click(screen.getByTestId('place-aula-2-floor'));
    expect(screen.queryByTestId('size-aula-2')).toBeNull();
    set('x-aula-2', '2');
    set('z-aula-2', '3');
    publish();
    expect(itemOf('aula-2')).toMatchObject({ placement: 'floor', x: 2, z: 3 });
    expect(itemOf('aula-2')).not.toHaveProperty('size');
    act(() => scene.props?.onNearbyChange('aula-2'));
    fireEvent.keyDown(window, { key: 'e' });
    expect(screen.getByRole('dialog', { name: 'Vídeo: Aula 2: o primeiro projeto' })).toBeInTheDocument();
    expect(scene.props?.paused).toBe(true);
  });

  it('em inglês, o editor, os tamanhos e os avisos vêm traduzidos', async () => {
    await renderApp('en-US');
    expect(screen.getByTestId('size-quadro-aviso')).toHaveDisplayValue('small (3 parts)');
    fireEvent.click(screen.getByTestId('add-board'));
    expect(problems()[0]).toHaveTextContent('the north wall has only 0 of 15 parts free');
    expect(screen.getByTestId('wall-height')).toHaveTextContent('Wall height: 10.5 m');
  });
});

describe('complemento (2026-12-06): a altura das paredes e a placa de imagem no editor', () => {
  it('a altura das paredes escolhida: 12 publica; 2 é recusado apontando a sala; vazio volta aos 3 m', async () => {
    await renderApp();
    set('wall-height-input', '12');
    publish();
    expect(room().wallHeight).toBe(12);
    expect(screen.getByRole('img')).toHaveAccessibleName(/paredes de 12 m/);
    set('wall-height-input', '2');
    publish();
    expect(problems().map((li) => `${li.dataset.code}@${li.dataset.item}`)).toEqual(['WALL_HEIGHT_INVALID@room']);
    expect(problems()[0]).toHaveTextContent('a altura das paredes vai de 3 a 12 m');
    expect(room().wallHeight).toBe(12);
    set('wall-height-input', '');
    publish();
    expect(room()).not.toHaveProperty('wallHeight');
  });

  it('a placa: a altura e a imagem no editor; fora da faixa é recusada; vazio tira a altura', async () => {
    await renderApp();
    expect(screen.getByTestId('height-placa-retrato')).toHaveValue(2.5);
    expect(screen.getByTestId('image-placa-retrato')).toHaveValue('portrait');
    set('height-placa-retrato', '0.2');
    publish();
    expect(problems()[0]).toHaveTextContent('a altura da placa vai de 0,3 a 11 m');
    set('height-placa-retrato', '');
    set('image-placa-retrato', 'strip');
    publish();
    expect(itemOf('placa-retrato')).not.toHaveProperty('height');
    expect(itemOf('placa-retrato')).toMatchObject({ image: 'strip' });
  });

  it('"Acrescentar placa de imagem" põe uma placa pequena na parede escolhida', async () => {
    await renderApp();
    set('add-wall', 'south');
    set('add-size', 'small');
    fireEvent.click(screen.getByTestId('add-sign'));
    expect(screen.getByTestId('editor-status')).toHaveTextContent('Placa acrescentada na parede sul.');
    expect(room().items.at(-1)).toMatchObject({ id: 'placa-nova-1', kind: 'sign', image: 'portrait', width: 2.4, wall: 'south' });
  });
});

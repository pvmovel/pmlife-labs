import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../Presentation/App';
import { I18nProvider } from '../Presentation/I18n';
import { STORAGE_KEY } from '../Presentation/settingsStore';

const setup = () => {
  const user = userEvent.setup();
  render(
    <I18nProvider>
      <App thumbnails={false} />
    </I18nProvider>,
  );
  return user;
};
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');

describe('a seção Avatares do admin (US91)', () => {
  beforeEach(() => localStorage.clear());

  it('abre com o catálogo inteiro e o padrão da plataforma, sem nada salvo', () => {
    setup();
    expect(screen.getByTestId('summary')).toHaveTextContent('44 de 44 personagens liberados · padrão: Female B');
    expect(screen.getByTestId('enable-kenney:female-b')).toBeDisabled();
    expect(screen.getByTestId('default-kenney:female-b')).toBeChecked();
  });

  it('pelo teclado: o pacote inteiro sai (menos o padrão), um personagem volta, outro padrão, e o Enter salva', async () => {
    const user = setup();
    screen.getByTestId('pack-box-kaykit').focus();
    await user.keyboard(' ');
    expect(screen.getByTestId('summary')).toHaveTextContent('35 de 44');
    expect(screen.getByTestId('default-kaykit:mage')).toBeDisabled();
    screen.getByTestId('enable-kaykit:mage').focus();
    await user.keyboard(' ');
    expect((screen.getByTestId('pack-box-kaykit') as HTMLInputElement).indeterminate).toBe(true);
    // As setas andam entre os rádios do padrão; o personagem desmarcado fica fora.
    screen.getByTestId('default-kenney:female-b').focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByTestId('default-kenney:female-c')).toBeChecked();
    expect(screen.getByTestId('enable-kenney:female-b')).not.toBeDisabled();
    // Ana (kaykit:mage) continua; Fábio já usava o padrão: ninguém perde o personagem, salva direto.
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('status')).toHaveTextContent('Lista salva: 36 personagens liberados, padrão Female C.');
    expect(stored().defaultModel).toBe('kenney:female-c');
    expect(stored().enabled).toHaveLength(36);
  });

  it('avisa quantos alunos perdem o personagem antes de salvar; Esc volta sem gravar; confirmar grava e mostra o aviso', async () => {
    const user = setup();
    screen.getByTestId('pack-box-vuena').focus();
    await user.keyboard(' ');
    screen.getByTestId('enable-gobkit:grandma').focus();
    await user.keyboard(' ');
    await user.click(screen.getByTestId('save'));
    const dialog = screen.getByTestId('confirm');
    expect(dialog).toHaveTextContent('2 aluno(s) usam um personagem que sai da lista: Carla, Davi. Eles passam para Female B');
    expect(screen.getByTestId('confirm-cancel')).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(screen.getByTestId('confirm-ok')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('confirm')).toBeNull();
    expect(stored()).toBeNull();
    await user.click(screen.getByTestId('save'));
    await user.click(screen.getByTestId('confirm-ok'));
    expect(stored().enabled).toHaveLength(35);
    // Carla vira o padrão com a mesma pele; o aviso aparece para ela e para o Davi, não para os outros.
    expect(screen.getByTestId('sees-Carla')).toHaveTextContent('Female B');
    expect(screen.getByTestId('notice-Carla')).toHaveTextContent('O personagem Princess não está mais liberado');
    expect(screen.getByTestId('notice-Davi')).toHaveTextContent('Grandma');
    for (const p of ['Ana', 'Bruno', 'Elisa', 'Fábio']) expect(screen.getByTestId(`notice-${p}`)).toHaveTextContent('Sem aviso.');
    // Liberar de novo tira o aviso.
    screen.getByTestId('pack-box-vuena').focus();
    await user.keyboard(' {Enter}');
    expect(screen.getByTestId('notice-Carla')).toHaveTextContent('Sem aviso.');
  });

  it('o servidor recusa a lista vazia e o padrão fora da lista, e nada é gravado', async () => {
    const user = setup();
    await user.click(screen.getByTestId('server-empty'));
    expect(screen.getByTestId('status')).toHaveTextContent('a lista não pode ficar vazia');
    await user.click(screen.getByTestId('server-outside'));
    expect(screen.getByTestId('status')).toHaveTextContent('o padrão precisa estar entre os liberados');
    expect(stored()).toBeNull();
  });

  it('descartar volta à lista salva; apagar volta ao catálogo inteiro', async () => {
    const user = setup();
    screen.getByTestId('pack-box-gobkit').focus();
    await user.keyboard(' ');
    await user.click(screen.getByTestId('discard'));
    expect(screen.getByTestId('summary')).toHaveTextContent('44 de 44');
    await user.keyboard('{Tab}');
    screen.getByTestId('pack-box-gobkit').focus();
    await user.keyboard(' ');
    await user.click(screen.getByTestId('save'));
    await user.click(screen.getByTestId('confirm-ok'));
    expect(stored()).not.toBeNull();
    await user.click(screen.getByTestId('reset'));
    expect(stored()).toBeNull();
    expect(screen.getByTestId('summary')).toHaveTextContent('44 de 44');
    expect(screen.getByTestId('notice-Davi')).toHaveTextContent('Sem aviso.');
  });

  it('em inglês, todos os textos vêm do dicionário', async () => {
    const user = setup();
    await user.click(screen.getByTestId('language'));
    expect(screen.getByTestId('summary')).toHaveTextContent('44 of 44 characters enabled · default: Female B');
    expect(within(screen.getByTestId('student-Elisa')).getByText('never chose')).toBeInTheDocument();
  });
});

// A janela "Meu avatar" (US65): o personagem e as cores da pele, da roupa de cima e da roupa de baixo. Inteira pelo
// teclado (↑/↓ escolhem a linha, ←/→ trocam, Enter salva, Esc cancela), e também pelo mouse e pelo toque. A prévia é o
// próprio avatar na cena: a câmera dá a volta e o mostra de frente enquanto a janela está aberta.
import { useEffect, useState } from 'react';
import { availableModels, cycleColor, cycleModel, PARTS, paletteOf, type AvatarCatalog, type AvatarLook, type Part } from '../../Domain/AvatarLook';
import { useI18n } from '../i18n/I18n';

type Row = 'model' | Part;
const ROWS: readonly Row[] = ['model', ...PARTS];

export function AvatarPicker({ catalog, draft, enabled, onChange, onSave, onCancel, touch }: { catalog: AvatarCatalog; draft: AvatarLook; enabled?: readonly string[]; onChange: (look: AvatarLook) => void; onSave: () => void; onCancel: () => void; touch: boolean }) {
  const { t } = useI18n();
  const [row, setRow] = useState<Row>('model');
  const model = catalog.models.find((m) => m.id === draft.model)!;
  const colorable = (part: Part) => model.parts.includes(part);

  const change = (r: Row, step: 1 | -1) => {
    if (r === 'model') onChange(cycleModel(catalog, draft, step, enabled));
    else if (colorable(r)) onChange(cycleColor(catalog, draft, r, step));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const i = ROWS.indexOf(row);
      if (e.key === 'ArrowUp') setRow(ROWS[(i + ROWS.length - 1) % ROWS.length]);
      else if (e.key === 'ArrowDown') setRow(ROWS[(i + 1) % ROWS.length]);
      else if (e.key === 'ArrowLeft') change(row, -1);
      else if (e.key === 'ArrowRight') change(row, 1);
      else if (e.key === 'Enter') onSave();
      else if (e.key === 'Escape') onCancel();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const pack = catalog.packs.find((p) => p.id === model.pack)!;
  const list = availableModels(catalog, enabled);
  return (
    <div className="picker" role="dialog" aria-label={t('picker.title')} data-testid="picker">
      <h2>{t('picker.title')}</h2>
      <p className="hint">{touch ? t('picker.hintTouch') : t('picker.hint')}</p>
      <div className={`picker-row${row === 'model' ? ' current' : ''}`} data-testid="row-model">
        <span className="label">{t('picker.model')}</span>
        <button type="button" aria-label={t('picker.previous')} onClick={() => change('model', -1)}>
          ◀
        </button>
        <span className="value" data-testid="model-name">
          {t(`packs.${pack.id}`)} · {model.id.split(':')[1]} <small>({list.indexOf(model) + 1}/{list.length})</small>
        </span>
        <button type="button" aria-label={t('picker.next')} onClick={() => change('model', 1)}>
          ▶
        </button>
      </div>
      {PARTS.map((part) => (
        <div key={part} className={`picker-row${row === part ? ' current' : ''}`} data-testid={`row-${part}`}>
          <span className="label">{t(`parts.${part}`)}</span>
          {colorable(part) ? (
            <div className="swatches" role="radiogroup" aria-label={t(`parts.${part}`)}>
              <button type="button" role="radio" aria-checked={draft[part] === null} className="swatch original" title={t('picker.original')} aria-label={t('picker.original')} onClick={() => onChange({ ...draft, [part]: null })}>
                ∅
              </button>
              {paletteOf(catalog, part).map((hex, i) => (
                <button key={hex} type="button" role="radio" aria-checked={draft[part] === i} className="swatch" style={{ background: hex }} aria-label={hex} onClick={() => onChange({ ...draft, [part]: i })} />
              ))}
            </div>
          ) : (
            <span className="value muted">{t('picker.notColorable')}</span>
          )}
        </div>
      ))}
      <div className="picker-actions">
        <button type="button" className="primary" data-testid="save" onClick={onSave}>
          {!touch && <kbd>Enter</kbd>} {t('picker.save')}
        </button>
        <button type="button" onClick={onCancel}>
          {!touch && <kbd>Esc</kbd>} {t('picker.cancel')}
        </button>
      </div>
    </div>
  );
}

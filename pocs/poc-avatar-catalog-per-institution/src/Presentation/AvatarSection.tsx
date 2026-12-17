// A seção "Avatares" do admin da instituição (US91): a grade dos personagens do catálogo, agrupada por pacote, com a
// miniatura de cada um. A caixa de cada personagem libera ou tira; a caixa do pacote marca ou desmarca todos dele; o
// botão de rádio escolhe o padrão entre os liberados. Tudo com controles nativos: o Tab passa pelas caixas, o Espaço
// marca, as setas andam entre os rádios do padrão (só os liberados) e o Enter salva.
import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { AvatarCatalog } from '../Domain/AvatarLook';
import { chooseDefault, packState, toggleModel, togglePack, type AvatarSettings } from '../Domain/InstitutionAvatars';
import { displayName } from './avatarCatalog';
import { useI18n } from './I18n';
import type { Thumb } from './thumbnails/ThumbnailRenderer';

interface Props {
  catalog: AvatarCatalog;
  draft: AvatarSettings;
  nothingSaved: boolean;
  thumbs: Readonly<Record<string, Thumb>>;
  onChange: (next: AvatarSettings) => void;
  onSave: () => void;
  onDiscard: () => void;
  onReset: () => void;
}

function PackBox({ label, state, onToggle, testId }: { label: string; state: 'all' | 'none' | 'some'; onToggle: () => void; testId: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some';
  }, [state]);
  return (
    <label className="pack-box">
      <input ref={ref} type="checkbox" checked={state === 'all'} onChange={onToggle} data-testid={testId} />
      {label}
    </label>
  );
}

export function AvatarSection({ catalog, draft, nothingSaved, thumbs, onChange, onSave, onDiscard, onReset }: Props) {
  const { t } = useI18n();
  const enabled = new Set(draft.enabled);

  // Enter salva de qualquer caixa da seção (numa caixa de seleção, o navegador não envia o formulário sozinho).
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter' || e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    onSave();
  };

  return (
    <form
      className="card"
      aria-labelledby="section-title"
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <h2 id="section-title">{t('section.title')}</h2>
      <p className="summary" data-testid="summary">
        {t('section.summary', { on: draft.enabled.length, total: catalog.models.length, default: displayName(draft.defaultModel) })}
      </p>
      {nothingSaved && <p className="muted">{t('section.nothingSaved')}</p>}
      <p id="default-locked" className="muted small">
        {t('section.defaultLocked')}
      </p>
      {catalog.packs.map((pack) => {
        const models = catalog.models.filter((m) => m.pack === pack.id);
        const on = models.filter((m) => enabled.has(m.id)).length;
        return (
          <fieldset key={pack.id} className="pack" data-testid={`pack-${pack.id}`}>
            <legend>
              <PackBox
                label={t('section.pack', { pack: t(`packs.${pack.id}`), on, total: models.length })}
                state={packState(catalog, draft.enabled, pack.id)}
                onToggle={() => onChange(togglePack(catalog, draft, pack.id))}
                testId={`pack-box-${pack.id}`}
              />
              <small className="muted">
                {pack.author} · {pack.license}
              </small>
            </legend>
            <ul className="models">
              {models.map((m) => {
                const name = displayName(m.id);
                const isOn = enabled.has(m.id);
                const isDefault = draft.defaultModel === m.id;
                const thumb = thumbs[m.id];
                return (
                  <li key={m.id} className={`model${isOn ? ' on' : ''}${isDefault ? ' default' : ''}`} data-testid={`model-${m.id}`}>
                    <div className="thumb" aria-hidden="true">
                      {thumb ? <img src={thumb.url} alt="" width={96} height={96} data-testid={`thumb-${m.id}`} /> : <span className="initials">{name.slice(0, 2)}</span>}
                    </div>
                    <label className="enable">
                      <input
                        type="checkbox"
                        checked={isOn}
                        disabled={isDefault}
                        aria-describedby={isDefault ? 'default-locked' : undefined}
                        onChange={() => onChange(toggleModel(draft, m.id))}
                        data-testid={`enable-${m.id}`}
                      />
                      <span className="visually-hidden">{t('section.enable', { name })}</span>
                      <span aria-hidden="true">{name}</span>
                    </label>
                    <label className="default-radio">
                      <input
                        type="radio"
                        name="default"
                        value={m.id}
                        checked={isDefault}
                        disabled={!isOn}
                        aria-label={t('section.defaultOf', { name })}
                        onChange={() => onChange(chooseDefault(draft, m.id))}
                        data-testid={`default-${m.id}`}
                      />
                      <span aria-hidden="true">{t('section.default')}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        );
      })}
      <div className="actions">
        <button type="submit" className="primary" data-testid="save">
          {t('section.save')}
        </button>
        <button type="button" onClick={onDiscard} data-testid="discard">
          {t('section.discard')}
        </button>
        <button type="button" onClick={onReset} data-testid="reset">
          {t('section.reset')}
        </button>
      </div>
    </form>
  );
}

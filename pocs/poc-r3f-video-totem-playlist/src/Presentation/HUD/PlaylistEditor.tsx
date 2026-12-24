// O que o autor do curso faz no editor do mundo (US37) para um totem (US120): monta a lista de vídeos, cada um com o
// título em português e em inglês e o link, acrescenta, sobe, desce e tira vídeos, e publica. O campo do link diz a
// plataforma que reconheceu; o link que não é de uma plataforma aceita fica marcado, e a publicação recusa sem gravar
// nada, apontando o item. Com um vídeo só, o totem volta a ser o de sempre (vale o título do totem).
import { useId, useState } from 'react';
import { LOCALES, MAX_VIDEOS, moveItem, type Locale } from '../../Domain/Playlist';
import { draftsOf, publishTotemVideos, type DraftVideo, type Room } from '../../Domain/Room';
import { parseVideoLink, sourceOf } from '../../Domain/VideoSource';
import { useI18n } from '../i18n/I18n';

const EMPTY: DraftVideo = { title: { 'pt-BR': '', 'en-US': '' }, link: '' };

function LinkField({ index, link, onChange }: { index: number; link: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  const id = useId();
  const hint = useId();
  const ref = parseVideoLink(link);
  const invalid = link.trim() !== '' && ref === null;
  return (
    <div className="field">
      <label htmlFor={id}>{t('editor.link', { n: index + 1 })}</label>
      <input id={id} value={link} inputMode="url" autoComplete="off" aria-invalid={invalid || undefined} aria-describedby={hint} data-testid="video-link" onChange={(e) => onChange(e.target.value)} />
      <p id={hint} className={invalid ? 'small error-text' : 'small muted'} role={invalid ? 'alert' : undefined}>
        {invalid ? t('editor.linkInvalid') : ref ? t('editor.recognized', { platform: sourceOf(ref).label }) : t('editor.linkHint')}
      </p>
    </div>
  );
}

export function PlaylistEditor({ room, onPublish }: { room: Room; onPublish: (room: Room) => void }) {
  const { t } = useI18n();
  const ids = { title: useId(), totem: useId() };
  const [totemId, setTotemId] = useState(room.totems[0]?.id ?? '');
  const totem = room.totems.find((x) => x.id === totemId) ?? room.totems[0];
  const [drafts, setDrafts] = useState<DraftVideo[]>(() => (totem ? draftsOf(room, totem) : []));
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const pick = (id: string) => {
    const next = room.totems.find((x) => x.id === id);
    if (!next) return;
    setTotemId(id);
    setDrafts(draftsOf(room, next));
    setResult(null);
  };
  const edit = (i: number, patch: Partial<DraftVideo>) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const editTitle = (i: number, locale: Locale, v: string) => setDrafts((d) => d.map((x, j) => (j === i ? { ...x, title: { ...x.title, [locale]: v } } : x)));

  const publish = () => {
    const r = publishTotemVideos(room, totemId, drafts);
    if (r.ok) {
      onPublish(r.room);
      setResult({ ok: true, text: t('editor.published', { count: drafts.length }) });
    } else {
      const problems = r.problems.map((p) => `${t(`editor.problems.${p.code}`)} (${p.path})`).join('; ');
      setResult({ ok: false, text: t('editor.refused', { problems }) });
    }
  };

  const many = drafts.length > 1;
  return (
    <section className="card config" aria-labelledby={ids.title} data-testid="playlist-editor">
      <h2 id={ids.title}>{t('editor.title')}</h2>
      <div className="config-grid">
        <label htmlFor={ids.totem}>{t('editor.totem')}</label>
        <select id={ids.totem} value={totemId} onChange={(e) => pick(e.target.value)}>
          {room.totems.map((x) => (
            <option key={x.id} value={x.id}>
              {room.texts['pt-BR'][x.titleKey] ?? x.id}
            </option>
          ))}
        </select>
      </div>
      <p className="muted small">{many ? t('editor.manyHint', { max: MAX_VIDEOS }) : t('editor.oneHint')}</p>
      <ol className="draft-list">
        {drafts.map((d, i) => (
          <li key={i} className="draft" data-testid="video-draft">
            <div className="draft-head">
              <strong>{t('editor.video', { n: i + 1 })}</strong>
              <div className="draft-actions">
                <button type="button" disabled={i === 0} onClick={() => setDrafts((x) => moveItem(x, i, i - 1))} aria-label={t('editor.upLabel', { n: i + 1 })}>
                  ↑
                </button>
                <button type="button" disabled={i === drafts.length - 1} onClick={() => setDrafts((x) => moveItem(x, i, i + 1))} aria-label={t('editor.downLabel', { n: i + 1 })}>
                  ↓
                </button>
                <button type="button" disabled={drafts.length === 1} onClick={() => setDrafts((x) => x.filter((_, j) => j !== i))} aria-label={t('editor.removeLabel', { n: i + 1 })}>
                  {t('editor.remove')}
                </button>
              </div>
            </div>
            {many &&
              LOCALES.map((l) => (
                <div className="field" key={l}>
                  <label>
                    {t(`editor.titleIn.${l}`, { n: i + 1 })}
                    <input value={d.title[l]} onChange={(e) => editTitle(i, l, e.target.value)} data-testid={`video-title-${l}`} />
                  </label>
                </div>
              ))}
            <LinkField index={i} link={d.link} onChange={(v) => edit(i, { link: v })} />
          </li>
        ))}
      </ol>
      <div className="editor-actions">
        <button type="button" disabled={drafts.length >= MAX_VIDEOS} onClick={() => setDrafts((d) => [...d, EMPTY])} data-testid="add-video">
          {t('editor.add')}
        </button>
        <button type="button" className="publish" onClick={publish}>
          {t('editor.publish')}
        </button>
      </div>
      <p className={result?.ok === false ? 'config-result error-text' : 'config-result'} role="status" data-testid="config-result">
        {result?.text ?? ''}
      </p>
    </section>
  );
}

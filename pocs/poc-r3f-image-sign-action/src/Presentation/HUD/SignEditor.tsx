// O editor das placas (o que o admin da instituição faz no editor do mundo, US81). Cada placa: na parede ou no chão, a
// imagem da biblioteca, o texto alternativo (pt-BR e en-US, obrigatório) e a ação (nenhuma, um arquivo da biblioteca
// ou um site https). "Acrescentar placa": a imagem por arquivo (o tipo conferido pelos primeiros bytes, antes de
// qualquer envio) ou por link. As mudanças ficam num rascunho: a sala só muda se o domínio não achar problema.
//
// A demo não grava nada no servidor: a imagem enviada fica no navegador (blob:), e o link não é baixado. No produto, o
// servidor baixa o link uma vez para a pasta da instituição, com as travas contra SSRF, e regrava a imagem (o que o
// php/ desta PoC prova no verify.php).
import { useId, useState, type ChangeEvent } from 'react';
import { checkImageFile, IMAGE_HEAD_BYTES, MAX_SIDE_PX } from '../../Domain/ImageCheck';
import { actionOf, applyRoom, freeOffset, movePlacement, placementOf, replaceItem, SIGN_ACTIONS, WALLS, type LocalizedText, type Room, type RoomItem, type RoomProblem, type SignAction, type Wall } from '../../Domain/Room';
import { checkSiteLink } from '../../Domain/SiteLink';
import { textOf, useI18n } from '../i18n/I18n';
import { asLibrary, type LibraryEntry } from '../library';

type Status = { kind: 'ok'; text: string } | { kind: 'refused'; problems: RoomProblem[] } | { kind: 'error'; text: string } | null;

interface Props {
  room: Room;
  files: readonly LibraryEntry[];
  onPublish: (room: Room) => void;
  onAddFile: (file: LibraryEntry) => void;
}

/** Lê a largura e a altura da imagem no navegador (sem elas, a placa fica quadrada). */
function naturalSize(url: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onerror = () => resolve(null);
    img.src = url;
    setTimeout(() => resolve(null), 3000);
  });
}

const kb = (bytes: number) => Math.max(1, Math.round(bytes / 1024));

export function SignEditor({ room, files, onPublish, onAddFile }: Props) {
  const { t, language } = useI18n();
  const formId = useId();
  const [draft, setDraft] = useState<Room>(room);
  const [status, setStatus] = useState<Status>(null);
  const [base, setBase] = useState(room);
  const [source, setSource] = useState<'upload' | 'link'>('upload');
  const [picked, setPicked] = useState<LibraryEntry | null>(null);
  const [link, setLink] = useState('');
  const [newAlt, setNewAlt] = useState<LocalizedText>({ 'pt-BR': '', 'en-US': '' });
  const [newWall, setNewWall] = useState<Wall>('east');
  if (base !== room) {
    // A sala publicada mudou: o rascunho recomeça dela.
    setBase(room);
    setDraft(room);
  }

  const library = asLibrary(files);
  const images = files.filter((f) => f.kind === 'image');
  const uploaded = files.reduce((sum, f) => sum + (f.uploadedBytes ?? 0), 0);
  const nameOf = (id: string) => {
    const it = draft.items.find((i) => i.id === id) ?? room.items.find((i) => i.id === id);
    if (it?.kind === 'sign') return `“${textOf(it.alt, language) || it.id}”`;
    if (it?.textKey) return `“${t(it.textKey)}”`;
    const st = room.stations.find((s) => s.id === id);
    return st ? t(st.labelKey) : id;
  };
  const change = (item: RoomItem) => setDraft((d) => replaceItem(d, item));
  const number = (v: string) => (v.trim() === '' ? NaN : Number(v));
  const publish = (next: Room, okText: string): boolean => {
    const r = applyRoom(next, library);
    if (r.ok) {
      onPublish(r.room);
      setStatus({ kind: 'ok', text: okText });
    } else setStatus({ kind: 'refused', problems: r.problems });
    return r.ok;
  };
  const setAction = (it: RoomItem, kind: SignAction['kind']) => {
    const previous = actionOf(it);
    const action: SignAction =
      kind === 'none' ? { kind: 'none' } : kind === 'file' ? { kind: 'file', fileId: previous.kind === 'file' ? previous.fileId : (files.find((f) => f.kind === 'pdf')?.id ?? '') } : { kind: 'site', url: previous.kind === 'site' ? previous.url : 'https://' };
    change({ ...it, action });
  };

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setPicked(null);
    if (!file) return;
    const head = new Uint8Array(await file.slice(0, IMAGE_HEAD_BYTES).arrayBuffer());
    const check = checkImageFile(file.size, head);
    if (!check.ok) {
      setStatus({ kind: 'error', text: t(`editor.fileProblems.${check.reason}`, { name: file.name }) });
      return;
    }
    const url = URL.createObjectURL(file);
    const size = await naturalSize(url);
    setPicked({ id: `img-enviada-${files.length + 1}`, kind: 'image', name: file.name, url, uploadedBytes: file.size, ...(size ?? {}) });
    setStatus(null);
  };

  const addSign = () => {
    if (source === 'link') {
      const c = checkSiteLink(link);
      setStatus(c.ok ? { kind: 'ok', text: t('editor.linkDemo', { domain: c.domain, max: MAX_SIDE_PX }) } : { kind: 'error', text: t(`editor.linkProblems.${c.reason}`) });
      return;
    }
    if (!picked) {
      setStatus({ kind: 'error', text: t('editor.pickFirst') });
      return;
    }
    const n = room.items.filter((i) => i.id.startsWith('placa-nova-')).length + 1;
    const sign: RoomItem = { id: `placa-nova-${n}`, kind: 'sign', image: picked.id, alt: newAlt, width: 1.6, wall: newWall, offset: freeOffset(room, newWall, 1.6) };
    // A imagem só entra na biblioteca se a placa entrar na sala.
    const r = applyRoom({ ...room, items: [...room.items, sign] }, asLibrary([...files, picked]));
    if (!r.ok) {
      setStatus({ kind: 'refused', problems: r.problems });
      return;
    }
    onAddFile(picked);
    onPublish(r.room);
    setPicked(null);
    setNewAlt({ 'pt-BR': '', 'en-US': '' });
    setStatus({ kind: 'ok', text: t('editor.added', { wall: t(`editor.walls.${newWall}`) }) });
  };

  const signs = draft.items.filter((i) => i.kind === 'sign');
  return (
    <section className="card editor" aria-labelledby="editor-title" data-testid="editor">
      <h2 id="editor-title">{t('editor.title')}</h2>
      <p className="muted">{t('editor.intro')}</p>
      <div className="editor-items">
        {signs.map((it) => {
          const floor = placementOf(it) === 'floor';
          const action = actionOf(it);
          const linkCheck = action.kind === 'site' ? checkSiteLink(action.url) : null;
          return (
            <fieldset key={it.id} className="editor-item" data-item={it.id}>
              <legend>{textOf(it.alt, language) || it.id}</legend>
              <div className="group" role="radiogroup" aria-label={t('editor.placement')}>
                {(['wall', 'floor'] as const).map((p) => (
                  <label key={p} className="toggle">
                    <input type="radio" name={`place-${it.id}`} data-testid={`place-${it.id}-${p}`} checked={placementOf(it) === p} onChange={() => change(movePlacement(it, p))} />
                    {t(`editor.${p}`)}
                  </label>
                ))}
              </div>
              <div className="fields">
                {floor ? (
                  <>
                    <label>
                      {t('editor.x')} <input type="number" step="0.1" data-testid={`x-${it.id}`} value={Number.isFinite(it.x) ? it.x : ''} onChange={(e) => change({ ...it, x: number(e.target.value) })} />
                    </label>
                    <label>
                      {t('editor.z')} <input type="number" step="0.1" data-testid={`z-${it.id}`} value={Number.isFinite(it.z) ? it.z : ''} onChange={(e) => change({ ...it, z: number(e.target.value) })} />
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      {t('editor.whichWall')}{' '}
                      <select data-testid={`wall-${it.id}`} value={it.wall} onChange={(e) => change({ ...it, wall: e.target.value as Wall })}>
                        {WALLS.map((w) => (
                          <option key={w} value={w}>
                            {t(`editor.walls.${w}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('editor.offset')} <input type="number" step="0.1" data-testid={`offset-${it.id}`} value={Number.isFinite(it.offset) ? it.offset : ''} onChange={(e) => change({ ...it, offset: number(e.target.value) })} />
                    </label>
                  </>
                )}
                <label>
                  {t('editor.image')}{' '}
                  <select data-testid={`image-${it.id}`} value={it.image} onChange={(e) => change({ ...it, image: e.target.value })}>
                    {images.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>
                {(['pt-BR', 'en-US'] as const).map((lang) => (
                  <label key={lang} className="wide">
                    {t(`editor.alt.${lang}`)}{' '}
                    <input type="text" data-testid={`alt-${it.id}-${lang}`} value={it.alt?.[lang] ?? ''} onChange={(e) => change({ ...it, alt: { 'pt-BR': '', 'en-US': '', ...it.alt, [lang]: e.target.value } })} />
                  </label>
                ))}
                <label>
                  {t('editor.action')}{' '}
                  <select data-testid={`action-${it.id}`} value={action.kind} onChange={(e) => setAction(it, e.target.value as SignAction['kind'])}>
                    {SIGN_ACTIONS.map((k) => (
                      <option key={k} value={k}>
                        {t(`editor.actions.${k}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {action.kind === 'file' && (
                  <label>
                    {t('editor.file')}{' '}
                    <select data-testid={`file-${it.id}`} value={action.fileId} onChange={(e) => change({ ...it, action: { kind: 'file', fileId: e.target.value } })}>
                      {files.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {action.kind === 'site' && (
                  <label className="wide">
                    {t('editor.url')}{' '}
                    <input type="url" data-testid={`url-${it.id}`} value={action.url} aria-invalid={linkCheck?.ok === false || undefined} onChange={(e) => change({ ...it, action: { kind: 'site', url: e.target.value } })} />
                    <span className={`small ${linkCheck?.ok ? 'muted' : 'error-text'}`} data-testid={`url-${it.id}-check`}>
                      {linkCheck?.ok ? t('editor.linkOk', { domain: linkCheck.domain }) : linkCheck ? t(`editor.linkProblems.${linkCheck.reason}`) : ''}
                    </span>
                  </label>
                )}
              </div>
            </fieldset>
          );
        })}
      </div>
      <div className="group">
        <button type="button" className="primary" data-testid="publish" onClick={() => publish(draft, t('editor.published'))}>
          {t('editor.publish')}
        </button>
        <button type="button" onClick={() => (setDraft(room), setStatus(null))}>
          {t('editor.discard')}
        </button>
      </div>

      <h3>{t('editor.addTitle')}</h3>
      <div className="group" role="radiogroup" aria-label={t('editor.source')}>
        {(['upload', 'link'] as const).map((s) => (
          <label key={s} className="toggle">
            <input type="radio" name={`${formId}-source`} data-testid={`source-${s}`} checked={source === s} onChange={() => setSource(s)} />
            {t(`editor.sources.${s}`)}
          </label>
        ))}
      </div>
      <div className="fields">
        {source === 'upload' ? (
          <label className="wide">
            {t('editor.pick')} <input type="file" data-testid="pick-image" accept=".jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif" onChange={(e) => void onPick(e)} />
            <span className="small muted">{t('editor.pickHint', { max: MAX_SIDE_PX })}</span>
          </label>
        ) : (
          <label className="wide">
            {t('editor.imageLink')} <input type="url" data-testid="image-link" value={link} placeholder="https://" onChange={(e) => setLink(e.target.value)} />
          </label>
        )}
        {(['pt-BR', 'en-US'] as const).map((lang) => (
          <label key={lang} className="wide">
            {t(`editor.alt.${lang}`)} <input type="text" data-testid={`new-alt-${lang}`} value={newAlt[lang]} onChange={(e) => setNewAlt((a) => ({ ...a, [lang]: e.target.value }))} />
          </label>
        ))}
        <label>
          {t('editor.whichWall')}{' '}
          <select data-testid="new-wall" value={newWall} onChange={(e) => setNewWall(e.target.value as Wall)}>
            {WALLS.map((w) => (
              <option key={w} value={w}>
                {t(`editor.walls.${w}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {picked && (
        <figure className="preview" data-testid="preview">
          <img src={picked.url} alt={textOf(newAlt, language) || picked.name} />
          <figcaption className="small muted">{t('editor.preview', { name: picked.name, kb: kb(picked.uploadedBytes ?? 0) })}</figcaption>
        </figure>
      )}
      <div className="group">
        <button type="button" data-testid="add-sign" onClick={addSign}>
          {t('editor.add')}
        </button>
      </div>
      <p className="small muted" data-testid="uploaded">
        {t('editor.uploaded', { kb: uploaded > 0 ? kb(uploaded) : 0 })}
      </p>
      <div aria-live="polite" data-testid="editor-status">
        {status?.kind === 'ok' && <p className="said-ok">{status.text}</p>}
        {status?.kind === 'error' && (
          <p role="alert" className="said-refused">
            {status.text}
          </p>
        )}
        {status?.kind === 'refused' && (
          <div role="alert" className="said-refused">
            <p>{t('editor.refused')}</p>
            <ul data-testid="editor-problems">
              {status.problems.map((p, k) => (
                <li key={k} data-code={p.code} data-item={p.itemId}>
                  {t(`editor.problems.${p.code}`, { item: nameOf(p.itemId), wall: p.wall ? t(`editor.walls.${p.wall}`) : '', target: p.target ? nameOf(p.target) : '', link: p.linkProblem ? t(`editor.linkProblems.${p.linkProblem}`) : '' })}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

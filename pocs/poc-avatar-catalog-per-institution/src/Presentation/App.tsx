// A página da PoC (US91): a seção "Avatares" do admin, o que o servidor recusa, a turma simulada e os números das
// miniaturas. A lista salva fica no localStorage (o "servidor" da demo); a editada fica só na tela até o Salvar.
import { useMemo, useState } from 'react';
import type { AvatarCatalog } from '../Domain/AvatarLook';
import { affectedBy, settingsOrAll, type AvatarSettings, type SavedLook } from '../Domain/InstitutionAvatars';
import studentsJson from '../Content/students.json';
import { AvatarSection } from './AvatarSection';
import { CATALOG, displayName } from './avatarCatalog';
import { ConfirmDialog } from './ConfirmDialog';
import { useI18n } from './I18n';
import { clearSettings, loadSettings, serverSave } from './settingsStore';
import { Students } from './Students';
import { useThumbnails, type ThumbStats } from './thumbnails/useThumbnails';

const STUDENTS = studentsJson.students as readonly { person: string; look: string | null }[];

/** Ao fechar a confirmação, o foco volta ao botão que a abriu. */
const focusSave = () => queueMicrotask(() => document.querySelector<HTMLButtonElement>('[data-testid="save"]')?.focus());

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);

function ThumbPanel({ stats }: { stats: ThumbStats }) {
  const { t } = useI18n();
  return (
    <section className="card" aria-labelledby="thumbs-title" data-testid="thumb-panel">
      <h2 id="thumbs-title">{t('thumbs.title')}</h2>
      {stats.unavailable ? (
        <p>{t('thumbs.unavailable')}</p>
      ) : stats.done < stats.total ? (
        <p>{t('thumbs.loading', { done: stats.done, total: stats.total })}</p>
      ) : (
        <>
          <p data-testid="thumbs-done">{t('thumbs.done', { total: stats.total, ms: stats.ms, avg: Math.round(stats.ms / stats.total), first: stats.first })}</p>
          <p>{t('thumbs.bytes', { glb: kb(stats.downloaded), thumbs: kb(stats.thumbBytes) })}</p>
          {stats.memory && <p>{t('thumbs.memory', stats.memory)}</p>}
        </>
      )}
    </section>
  );
}

export function App({ catalog = CATALOG, thumbnails = true }: { catalog?: AvatarCatalog; thumbnails?: boolean }) {
  const { t, language, setLanguage } = useI18n();
  const [saved, setSaved] = useState<AvatarSettings | null>(() => loadSettings());
  const [draft, setDraft] = useState<AvatarSettings>(() => settingsOrAll(catalog, loadSettings()));
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<SavedLook[] | null>(null);
  const looks = useMemo(() => STUDENTS.filter((s) => s.look !== null) as SavedLook[], []);
  const { thumbs, stats } = useThumbnails(catalog.models, thumbnails);

  const write = (settings: AvatarSettings) => {
    const result = serverSave(catalog, settings);
    if (!result.ok) {
      setMessage(t('server.refused', { codes: result.problems.map((p) => t(`problems.${p}`)).join('; ') }));
      return;
    }
    setSaved(result.saved);
    setDraft(result.saved);
    setMessage(t('section.saved', { on: result.saved.enabled.length, default: displayName(result.saved.defaultModel) }));
  };

  const save = () => {
    const current = settingsOrAll(catalog, saved);
    const same = current.defaultModel === draft.defaultModel && current.enabled.length === draft.enabled.length && draft.enabled.every((id) => current.enabled.includes(id));
    if (saved && same) {
      setMessage(t('section.noChanges'));
      return;
    }
    const affected = affectedBy(catalog, saved, draft, looks);
    if (affected.length > 0) setConfirm(affected);
    else write(draft);
  };

  return (
    <main className="page">
      <nav className="labs-nav">
        <a className="btn" href="../../../">
          {t('nav.back')}
        </a>
        <button type="button" onClick={() => setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR')} data-testid="language">
          {t('nav.language')}
        </button>
      </nav>
      <p className="eyebrow">{t('page.eyebrow')}</p>
      <h1>{t('page.title')}</h1>
      <p className="lead">{t('page.lead')}</p>
      <p className="muted">{t('page.keys')}</p>
      <p role="status" className="status" data-testid="status">
        {message}
      </p>
      <AvatarSection
        catalog={catalog}
        draft={draft}
        nothingSaved={saved === null}
        thumbs={thumbs}
        onChange={setDraft}
        onSave={save}
        onDiscard={() => {
          setDraft(settingsOrAll(catalog, saved));
          setMessage(t('section.discarded'));
        }}
        onReset={() => {
          clearSettings();
          setSaved(null);
          setDraft(settingsOrAll(catalog, null));
          setMessage(t('section.resetDone'));
        }}
      />
      <section className="card" aria-labelledby="server-title">
        <h2 id="server-title">{t('server.title')}</h2>
        <p className="muted">{t('server.hint')}</p>
        <div className="actions">
          <button type="button" onClick={() => write({ enabled: [], defaultModel: draft.defaultModel })} data-testid="server-empty">
            {t('server.empty')}
          </button>
          <button
            type="button"
            onClick={() => write({ enabled: [catalog.models.find((m) => m.id !== draft.defaultModel)!.id], defaultModel: draft.defaultModel })}
            data-testid="server-outside"
          >
            {t('server.outside')}
          </button>
        </div>
      </section>
      <Students catalog={catalog} saved={saved} students={STUDENTS} />
      <ThumbPanel stats={stats} />
      {confirm && (
        <ConfirmDialog
          body={t('confirm.body', { count: confirm.length, names: confirm.map((s) => s.person).join(', '), default: displayName(draft.defaultModel) })}
          onCancel={() => {
            setConfirm(null);
            focusSave();
          }}
          onConfirm={() => {
            setConfirm(null);
            write(draft);
            focusSave();
          }}
        />
      )}
    </main>
  );
}

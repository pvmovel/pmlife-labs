// A turma simulada (US91): a escolha salva de cada aluno, o personagem com que ele aparece com a lista SALVA (não a que
// está sendo editada) e o aviso que ele vê ao entrar, como o campus vai mostrar.
import type { AvatarCatalog } from '../Domain/AvatarLook';
import { decodeLook, PARTS, paletteOf, resolveLook } from '../Domain/AvatarLook';
import { notice, type AvatarSettings } from '../Domain/InstitutionAvatars';
import { displayName } from './avatarCatalog';
import { useI18n } from './I18n';

export function Students({ catalog, saved, students }: { catalog: AvatarCatalog; saved: AvatarSettings | null; students: readonly { person: string; look: string | null }[] }) {
  const { t } = useI18n();
  return (
    <section className="card" aria-labelledby="students-title">
      <h2 id="students-title">{t('students.title')}</h2>
      <p className="muted">{t('students.hint')}</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">{t('students.person')}</th>
              <th scope="col">{t('students.saved')}</th>
              <th scope="col">{t('students.sees')}</th>
            </tr>
          </thead>
          <tbody>
            {students.map((s) => {
              const look = resolveLook(catalog, s.look, saved);
              const chosen = decodeLook(s.look);
              const valid = !!chosen && catalog.models.some((m) => m.id === chosen.model);
              const choice = s.look === null ? t('students.never') : valid ? displayName(chosen!.model) : t('students.broken');
              const n = notice(catalog, s.look, saved);
              return (
                <tr key={s.person} data-testid={`student-${s.person}`}>
                  <th scope="row">{s.person}</th>
                  <td>{choice}</td>
                  <td>
                    <span data-testid={`sees-${s.person}`}>{displayName(look.model)}</span>{' '}
                    {PARTS.map((p) =>
                      look[p] === null ? null : <span key={p} className="dot" style={{ background: paletteOf(catalog, p)[look[p]!] }} title={p} aria-hidden="true" />,
                    )}
                    <p className={n ? 'notice' : 'muted small'} data-testid={`notice-${s.person}`}>
                      {n ? t('students.notice', { lost: displayName(n.lost), now: displayName(n.now) }) : t('students.noNotice')}
                    </p>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

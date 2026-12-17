// O editor e os runners vêm num chunk à parte, baixado só quando o aluno abre o primeiro exercício.
import { lazy, Suspense } from 'react';
import type { Exercise } from '../../Domain/Exercise';
import { useI18n } from '../i18n/I18n';

const CodeExercise = lazy(() => import('./CodeExercise'));

export function CodeExerciseLoader({ exercise }: { exercise: Exercise }) {
  const { t } = useI18n();
  return (
    <Suspense fallback={<p className="muted" data-testid="editor-loading">{t('editor.loading')}</p>}>
      <CodeExercise exercise={exercise} />
    </Suspense>
  );
}

// O editor (CodeMirror 6, MIT): só o necessário (números de linha, histórico, realce, parênteses e indentação), sem o
// basicSetup (busca e autocompletar pesariam mais). Ctrl+Enter roda; Tab indenta; Esc e depois Tab saem do editor (o
// "tab focus mode" do CodeMirror, para quem usa só o teclado). Funciona no toque do celular (contenteditable).
import { useEffect, useRef } from 'react';
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state';
import { EditorView, drawSelection, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, defaultHighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { oneDark } from '@codemirror/theme-one-dark';
import type { Language } from '../../Domain/Exercise';

// O realce de cada linguagem é um chunk à parte: o aluno só baixa o da linguagem do exercício que abriu. O editor já
// funciona antes dele chegar (sem cor), e a cor entra sozinha.
const LANGUAGE_SUPPORT: Record<Language, () => Promise<Extension>> = {
  javascript: () => import('./lang/langJavascript').then((m) => m.support()),
  sql: () => import('./lang/langSql').then((m) => m.support()),
  python: () => import('./lang/langPython').then((m) => m.support()),
};

export interface CodeEditorProps {
  language: Language;
  /** O texto inicial; muda de fora só quando `docVersion` muda (Recomeçar, Usar a solução). */
  doc: string;
  docVersion: number;
  onChange: (code: string) => void;
  onRun: () => void;
  label: string;
}

export function CodeEditor({ language, doc, docVersion, onChange, onRun, label }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const handlers = useRef({ onChange, onRun });
  handlers.current = { onChange, onRun };

  useEffect(() => {
    const languageSlot = new Compartment();
    const editor = new EditorView({
      parent: host.current as HTMLDivElement,
      state: EditorState.create({
        doc,
        extensions: [
          Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => (handlers.current.onRun(), true) }])),
          lineNumbers(),
          history(),
          drawSelection(),
          highlightActiveLine(),
          indentOnInput(),
          bracketMatching(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          languageSlot.of([]),
          oneDark,
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': label, 'data-testid': 'editor', 'data-autofocus': 'true', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' }),
          EditorView.updateListener.of((u) => u.docChanged && handlers.current.onChange(u.state.doc.toString())),
        ],
      }),
    });
    view.current = editor;
    editor.focus();
    let alive = true;
    void LANGUAGE_SUPPORT[language]().then((support) => {
      if (alive) editor.dispatch({ effects: languageSlot.reconfigure(support) });
    });
    return () => {
      alive = false;
      editor.destroy();
      view.current = null;
    };
    // O editor nasce uma vez por exercício; o texto de fora entra pelo efeito abaixo.
  }, [language]);

  useEffect(() => {
    const editor = view.current;
    if (!editor || docVersion === 0) return;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: doc } });
    editor.focus();
    // Só a versão manda trocar o texto (digitar muda o `doc` do pai, e isso não pode voltar ao editor).
  }, [docVersion]);

  return <div ref={host} className="code-editor" />;
}

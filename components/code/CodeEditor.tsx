'use client';

import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';
import { drawSelection, dropCursor, EditorView, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { yCollab, ySyncAnnotation, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cursorIndex, type CodeConnection, type CodeState, type Participant } from '@/lib/codeConnection';
import type { Host } from '@/lib/codeSessions';
import { closeSuggestion, MAX_SUGGESTION, sharePlaces, suggest, suggestionsIn, type OpenSuggestion } from '@/lib/codeSuggestions';
import { cn } from '@/lib/utils';
import Avatar from '../Avatar';
import Hint from '../Hint';
import { editorTheme } from './editorTheme';
import { asLanguage, languages } from './languages';
import { liveCursors } from './liveCursors';
import { RunButton, RunPanel, useRunner } from './RunPanel';
import { suggestionMarks } from './suggestionMarks';
import { SuggestButton, SuggestionList, SuggestionsButton, useSuggestions } from './Suggestions';
import { useAlerts } from './useAlerts';

// The sync server refuses changes over 1 MiB
const MAX_LENGTH = 100_000;
const tooLong = () => void toast('That is too much code for one session.');

const sizeLimit = EditorState.changeFilter.of((change) => {
  const { newDoc, startState } = change;
  const fits = newDoc.length <= MAX_LENGTH || newDoc.length <= startState.doc.length || Boolean(change.annotation(ySyncAnnotation));
  if (!fits) tooLong();
  return fits;
});

const languageSlot = new Compartment();
const lockSlot = new Compartment();
const open = placeholder('Type some code. Everyone here sees it right away.');
const viewOnly = [EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.contentAttributes.of({ tabindex: '0' })];

/** The session's language, shared with everyone like the code itself. */
function useLanguage(doc: Y.Doc) {
  const settings = doc.getMap('settings');
  const saved = useSyncExternalStore(
    (onChange) => {
      settings.observe(onChange);
      return () => settings.unobserve(onChange);
    },
    () => settings.get('language'),
  );
  return [asLanguage(saved), (next: string) => void settings.set('language', next)] as const;
}

/** The shared code, with the language menu and everyone who is here above it. */
export default function CodeEditor({ roomId, connection, state, host }: { roomId: string; connection: CodeConnection; state: CodeState; host: Host }) {
  const holder = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(undefined);
  const history = useRef<Y.UndoManager>(undefined);
  const [language, setLanguage] = useLanguage(connection.doc);
  const { me, people } = state;
  const canEdit = state.role !== 'viewer' && !state.full;
  const suggestions = useSuggestions(connection.doc);
  useAlerts(connection, state, canEdit, holder);
  const canRun = languages[language].canRun;
  const runner = useRunner(roomId, connection, state, language);
  const nameOf = (id: string) => people.find((person) => person.id === id)?.name ?? (id === host.id ? host.name : 'Someone');

  useEffect(() => {
    const text = connection.doc.getText('code');
    history.current = new Y.UndoManager([text, suggestionsIn(connection.doc)]); // undoes only our own edits
    history.current.on('stack-item-popped', () => sharePlaces(connection.doc));
    const view = new EditorView({
      parent: holder.current!,
      state: EditorState.create({
        doc: text.toString(),
        extensions: [
          languageSlot.of([]),
          lockSlot.of([]),
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          drawSelection(),
          dropCursor(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          keymap.of([...closeBracketsKeymap, ...yUndoManagerKeymap, ...defaultKeymap, indentWithTab]),
          yCollab(text, null, { undoManager: history.current }),
          liveCursors(text, connection.presence),
          suggestionMarks(connection.doc),
          sizeLimit,
          editorTheme,
          EditorView.contentAttributes.of({ 'aria-label': 'Code', 'aria-describedby': 'code-keys' }),
        ],
      }),
    });
    editor.current = view;
    // On phones this would only open the keyboard over the code
    if (window.matchMedia('(pointer: fine)').matches) view.focus();
    return () => view.destroy();
  }, [connection]);

  useEffect(() => {
    editor.current?.dispatch({
      effects: [languageSlot.reconfigure(languages[language].setup()), lockSlot.reconfigure(canEdit ? open : viewOnly)],
    });
    // Undo changes the shared text directly, which a locked editor doesn't stop
    if (!canEdit) history.current?.clear();
  }, [connection, language, canEdit]);

  function goTo(person: Participant) {
    const theirs = Array.from(connection.presence.getStates().values()).find(({ user, cursor }) => user?.id === person.id && cursor);
    const index = theirs && cursorIndex(connection.doc.getText('code'), theirs.cursor.head);
    if (typeof index === 'number') editor.current?.dispatch({ effects: EditorView.scrollIntoView(index, { y: 'center' }) });
  }

  function selected() {
    const { state } = editor.current!;
    const { from, to } = state.selection.main;
    return { from, to, code: state.sliceDoc(from, to) };
  }

  function suggestEdit(after: string) {
    const { from, to, code } = selected();
    if (code.length > MAX_SUGGESTION) return 'Select a smaller piece of code.';
    if (after === code) return code ? 'Change the code first.' : 'Type some code first.';
    history.current?.stopCapturing(); // so it gets an undo of its own
    suggest(connection.doc, { id: me, name: people.find((person) => person.id === me)?.name ?? 'Someone' }, from, to, after);
    history.current?.stopCapturing();
  }

  const list = {
    suggestions,
    me,
    isHost: state.role === 'owner',
    canEdit,
    onClose(id: string, status: 'accepted' | 'rejected' | 'withdrawn') {
      const one = suggestions.find((suggestion) => suggestion.id === id);
      const length = connection.doc.getText('code').length;
      if (one && status === 'accepted' && length - one.before.length + one.after.length > MAX_LENGTH) return tooLong();
      history.current?.stopCapturing();
      closeSuggestion(connection.doc, id, status);
      history.current?.stopCapturing();
    },
    onShow({ start }: OpenSuggestion) {
      editor.current?.dispatch({ effects: EditorView.scrollIntoView(start, { y: 'center' }) });
    },
  };

  return (
    <section aria-label="Editor" className="flex min-h-0 flex-col bg-dark-200">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:pl-5">
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="hidden font-code text-[13px] font-medium text-blue-100 sm:block">{languages[language].file}</span>
          <Select value={language} onValueChange={setLanguage} disabled={!canEdit}>
            <SelectTrigger
              aria-label="Language"
              className="h-8 w-fit gap-1.5 rounded-lg border-none bg-dark-350 px-3 text-[13px] font-medium text-blue-100 ring-offset-dark-200 transition-colors hover:bg-dark-500 hover:text-white focus:ring-0 focus:ring-offset-0 focus-visible:ring-2 focus-visible:ring-blue-400 [@media(pointer:coarse)]:h-11"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl border-dark-500 bg-dark-350 text-blue-100 shadow-xl">
              {Object.entries(languages).map(([id, { label }]) => (
                <SelectItem key={id} value={id} className="cursor-pointer rounded-lg py-2 focus:bg-dark-500 focus:text-white [@media(pointer:coarse)]:py-3">
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {canRun && canEdit && <RunButton runner={runner} />}
          {canEdit && <SuggestButton getSelected={() => selected().code} onSuggest={suggestEdit} onDone={() => editor.current?.focus()} />}
          <SuggestionsButton {...list} />
        </div>

        <ul aria-label="People here" className="flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {people.map((person) => (
            <li key={person.id} className="animate-in fade-in-0 zoom-in-90 slide-in-from-bottom-2">
              <Hint label={person.id === me ? 'Go to your cursor' : `Go to ${person.name}'s cursor`}>
                <button
                  type="button"
                  onClick={() => goTo(person)}
                  className="flex h-8 items-center gap-2 whitespace-nowrap rounded-full bg-dark-350 pl-1 pr-3 text-[13px] font-medium text-white transition-colors hover:bg-dark-500 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-400 [@media(pointer:coarse)]:h-11"
                >
                  <Avatar color={person.color} photo={person.id === host.id ? host.photo : undefined} />
                  {person.name}
                  {person.id === me && ' (you)'}
                </button>
              </Hint>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          ref={holder}
          className={cn(
            'min-w-0 flex-1 [--code-gutter:60px] [--code-line:24px] [--code-size:14px]',
            'max-[860px]:[--code-gutter:46px] max-[860px]:[--code-line:25px] max-[860px]:[--code-size:16px]',
          )}
        />
        {suggestions.length > 0 && (
          <aside className="w-80 shrink-0 overflow-y-auto border-l border-dark-350 px-4 py-5 max-[860px]:hidden">
            <SuggestionList {...list} />
          </aside>
        )}
      </div>
      {canRun && <RunPanel runner={runner} nameOf={nameOf} />}
      <p id="code-keys" className="sr-only">
        Tab indents the code. To leave the editor with the keyboard, press Escape and then Tab.
      </p>
    </section>
  );
}

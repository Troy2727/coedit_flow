'use client';

import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';
import { drawSelection, dropCursor, EditorView, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { PenTool, Sparkles } from 'lucide-react';
import { nanoid } from 'nanoid';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { yCollab, ySyncAnnotation, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { Button } from '@/components/ui/button';
import { describeBoard } from '@/lib/boardDescription';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cursorIndex, type CodeConnection, type CodeState, type GetPass, type Participant } from '@/lib/codeConnection';
import { MAX_TEST_LENGTH, MAX_TESTS } from '@/lib/codeRuns';
import type { Host } from '@/lib/codeSessions';
import { sharedElements } from '@/lib/drawing';
import { questionCode, type Question } from '@/lib/questions';
import { closeSuggestion, MAX_SUGGESTION, sharePlaces, suggest, suggestionsIn, type OpenSuggestion } from '@/lib/codeSuggestions';
import { cn } from '@/lib/utils';
import Avatar from '../Avatar';
import Hint from '../Hint';
import AiAssistant, { type AiTarget, useAiForEveryone } from './AiAssistant';
import { editorTheme } from './editorTheme';
import { asLanguage, languages } from './languages';
import { liveCursors } from './liveCursors';
import QuestionPicker from './QuestionPicker';
import { RunButton, RunPanel, useRunner } from './RunPanel';
import { suggestionMarks } from './suggestionMarks';
import { SuggestButton, SuggestionList, SuggestionsButton, useSuggestions } from './Suggestions';
import { useAlerts } from './useAlerts';
import { useBoardNews } from './useBoardNews';

// Excalidraw is large and needs a browser, so it only loads when someone opens it
const DrawingBoard = dynamic(() => import('./DrawingBoard'), {
  ssr: false,
  loading: () => <p role="status" className="p-5 text-sm text-blue-100">Opening the whiteboard...</p>,
});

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

const CHANGED = 'The code changed while the assistant was working. Select it again and retry.';

type Props = {
  roomId: string;
  connection: CodeConnection;
  state: CodeState;
  host: Host;
  getPass: GetPass;
  /** Whether the server can run the AI assistant, and (for the host) whether everyone may use it. */
  aiEnabled?: boolean;
  aiForEveryone?: boolean;
};

/** The shared code, with the language menu and everyone who is here above it. */
export default function CodeEditor({ roomId, connection, state, host, getPass, aiEnabled = false, aiForEveryone: savedAi }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState(false);
  const unseen = useBoardNews(connection.doc, drawing);
  const editor = useRef<EditorView>(undefined);
  const history = useRef<Y.UndoManager>(undefined);
  const [language, setLanguage] = useLanguage(connection.doc);
  const { me, people } = state;
  const canEdit = state.role !== 'viewer' && !state.full;
  const suggestions = useSuggestions(connection.doc);
  useAlerts(connection, state, canEdit, holder);
  const canRun = languages[language].canRun;
  const runner = useRunner(roomId, connection, state, language);
  const isOwner = state.role === 'owner';
  const [aiForEveryone, setAiForEveryone] = useAiForEveryone(connection.doc, isOwner, canEdit, savedAi);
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

  /** What the AI assistant works on: the selection, or the whole file when nothing is selected. */
  function aiTarget(): AiTarget {
    const { from, to, code } = selected();
    if (code.trim()) return { from, to, code, wholeFile: false };
    const all = editor.current!.state.doc.toString();
    return { from: 0, to: all.length, code: all, wholeFile: true };
  }

  /** Puts the assistant's code in through the editor, so everyone sees it, the replay keeps it, and undo works. */
  function applyAi({ from, to, code }: AiTarget, after: string, how: 'replace' | 'insert') {
    const view = editor.current!;
    if (view.state.sliceDoc(from, to) !== code) return CHANGED;
    history.current?.stopCapturing(); // so it gets an undo of its own
    if (how === 'replace') {
      view.dispatch({ changes: { from, to, insert: after }, selection: { anchor: from, head: from + after.length } });
    } else {
      // After the last line of the code, even when the selection ends at the start of the next one
      const end = to > from && code.endsWith('\n') ? to - 1 : to;
      const at = view.state.doc.lineAt(end).to;
      view.dispatch({ changes: { from: at, insert: `\n${after}` }, selection: { anchor: at + 1, head: at + 1 + after.length } });
    }
    history.current?.stopCapturing();
    view.focus();
  }

  function suggestAi({ from, to, code }: AiTarget, after: string) {
    if (editor.current!.state.sliceDoc(from, to) !== code) return CHANGED;
    if (code.length > MAX_SUGGESTION || after.length > MAX_SUGGESTION) return 'That is too much code to suggest. Select a smaller piece.';
    if (after === code) return 'The assistant left the code as it was.';
    history.current?.stopCapturing();
    suggest(connection.doc, { id: me, name: people.find((person) => person.id === me)?.name ?? 'Someone' }, from, to, after);
    history.current?.stopCapturing();
  }

  function addAiTests(added: { call: string; expected: string }[]) {
    const fresh = added
      .filter(({ call, expected }) => call.length <= MAX_TEST_LENGTH && expected.length <= MAX_TEST_LENGTH)
      .filter(({ call, expected }) => !runner.tests.some((test) => test.call === call && test.expected === expected))
      .map((test) => ({ id: nanoid(10), ...test }));
    return runner.saveTests([...runner.tests, ...fresh].slice(0, MAX_TESTS), runner.hidden);
  }

  /** Through the editor, like typing, so everyone sees it, the replay keeps it, and undo brings the code back. */
  function putQuestion(question: Question) {
    const view = editor.current!;
    history.current?.stopCapturing();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: questionCode(question, language) } });
    history.current?.stopCapturing();
    const tests = question.tests[language].map(([call, expected]) => ({ id: nanoid(10), call, expected }));
    void runner.saveTests(tests, []).then((saved) => saved || toast('The old hidden tests could not be cleared.'));
  }

  const canUseAi = aiEnabled && canEdit && (isOwner || aiForEveryone);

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
        {/* On a phone the tools scroll sideways rather than push the page wider */}
        <div className="-m-1 flex min-w-0 items-center gap-2 overflow-x-auto p-1 [scrollbar-width:none] sm:gap-3">
          <Button
            onClick={() => setDrawing(!drawing)}
            aria-pressed={drawing}
            className="h-8 shrink-0 gap-1.5 rounded-lg bg-dark-350 px-3 text-[13px] font-medium text-blue-100 transition-colors hover:bg-dark-500 hover:text-white aria-pressed:bg-dark-500 aria-pressed:text-white [@media(pointer:coarse)]:h-11"
          >
            <PenTool className="size-4" aria-hidden />
            Whiteboard
            {unseen && (
              <>
                <span className="size-2 rounded-full bg-blue-400" aria-hidden />
                <span className="sr-only">(something new on it)</span>
              </>
            )}
          </Button>
          {/* Hidden rather than removed, so the AI assistant keeps what it was doing */}
          <div className={drawing ? 'hidden' : 'contents'}>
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
            {isOwner && canEdit && (
              <QuestionPicker
                hasWork={() => Boolean(editor.current!.state.doc.length || runner.tests.length || runner.hidden.length)}
                onPick={putQuestion}
              />
            )}
            {canEdit && <SuggestButton getSelected={() => selected().code} onSuggest={suggestEdit} onDone={() => editor.current?.focus()} />}
            {canUseAi && (
              <AiAssistant
                roomId={roomId}
                doc={connection.doc}
                getPass={getPass}
                me={me}
                isOwner={isOwner}
                forEveryone={aiForEveryone}
                onForEveryone={setAiForEveryone}
                language={language}
                latestRun={runner.latest}
                getTarget={aiTarget}
                onApply={applyAi}
                onSuggest={suggestAi}
                onAddTests={isOwner ? addAiTests : undefined}
              />
            )}
            <SuggestionsButton {...list} />
          </div>
          {drawing && canUseAi && (
            <AiAssistant
              board
              roomId={roomId}
              doc={connection.doc}
              getPass={getPass}
              me={me}
              isOwner={isOwner}
              forEveryone={aiForEveryone}
              onForEveryone={setAiForEveryone}
              language={language}
              getTarget={() => ({ from: 0, to: 0, code: describeBoard(sharedElements(connection.doc)), wholeFile: true })}
              onApply={() => undefined} // a review changes nothing
            />
          )}
          {aiEnabled && aiForEveryone && (
            <Hint label="Everyone here can use the AI assistant. Each use is recorded for the host and the replay.">
              <p role="note" tabIndex={0} className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-blue-400/40 px-3 text-[13px] font-medium text-blue-100 [@media(pointer:coarse)]:h-11">
                <Sparkles className="size-4 text-blue-400" aria-hidden />
                AI on<span className="max-[860px]:hidden"> for everyone</span>
              </p>
            </Hint>
          )}
        </div>

        <ul aria-label="People here" className="flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {people.map((person) => (
            <li key={person.id} className="animate-in fade-in-0 zoom-in-90 slide-in-from-bottom-2">
              <Hint label={person.id === me ? 'Go to your cursor' : `Go to ${person.name}'s cursor`}>
                <button
                  type="button"
                  onClick={() => goTo(person)}
                  className="flex h-10 items-center gap-2 whitespace-nowrap rounded-full bg-dark-350 pl-0.5 pr-3.5 text-[13px] font-medium text-white transition-colors hover:bg-dark-500 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-400 [@media(pointer:coarse)]:h-11"
                >
                  <Avatar color={person.color} photo={person.id === host.id ? host.photo : undefined} className="size-9" />
                  {person.name}
                  {person.id === me && ' (you)'}
                </button>
              </Hint>
            </li>
          ))}
        </ul>
      </div>

      <div className="relative flex min-h-0 flex-1">
        {/* Over the code, which stays as it was underneath */}
        {drawing && (
          <div className="absolute inset-0 z-10">
            <DrawingBoard doc={connection.doc} presence={connection.presence} host={host} canEdit={canEdit} />
          </div>
        )}
        <div
          ref={holder}
          inert={drawing}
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
      {canRun && !drawing && <RunPanel runner={runner} nameOf={nameOf} />}
      <p id="code-keys" className="sr-only">
        Tab indents the code. To leave the editor with the keyboard, press Escape and then Tab.
      </p>
    </section>
  );
}

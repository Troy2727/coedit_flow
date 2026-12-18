'use client';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isRootNode,
  $isTextNode,
  $setSelection,
  type LexicalEditor,
  type Point,
  type RangeSelection,
} from 'lexical';
import { AlignLeft, Languages, Loader2, Sparkles, WandSparkles } from 'lucide-react';
import { nanoid } from 'nanoid';
import { useId, useRef, useState } from 'react';

import Hint from '@/components/Hint';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AI_LANGUAGES, type AiAction, type AiLanguage, MAX_AI_INPUT } from '@/lib/aiOptions';
import { $createSuggestionNode } from './nodes/SuggestionNode';
import { $suggestTyping, suggestingAuthor } from './plugins/suggestingCore';
import { BLOCK_SUGGESTION } from './suggestions';

/** What was selected when the menu opened: the result replaces exactly this. */
type Snapshot = { text: string; selection: RangeSelection };

type State =
  | { step: 'menu' }
  | { step: 'loading'; label: string }
  | { step: 'result'; text: string }
  | { step: 'error'; message: string };

const CHANGED = 'The selected text changed while the assistant was working. Select it again and retry.';

/** The point still lands inside its node (a collaborator may have changed or removed it). */
function $isValid(point: Point): boolean {
  const node = $getNodeByKey(point.key);
  if (!node) return false;
  if ($isTextNode(node)) return point.type === 'text' && point.offset <= node.getTextContentSize();
  return point.type === 'element' && $isElementNode(node) && point.offset <= node.getChildrenSize();
}

const paragraphsOf = (text: string) =>
  text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

/** Replaces the snapshot's selection with `text`, through the editor so it syncs and can be undone.
 * In suggesting mode it becomes a suggestion instead. */
function replaceSelection(editor: LexicalEditor, snapshot: Snapshot, text: string): boolean {
  let done = false;
  editor.update(() => {
    const { anchor, focus } = snapshot.selection;
    if (!$isValid(anchor) || !$isValid(focus)) return;
    const selection = snapshot.selection.clone();
    $setSelection(selection);
    if (selection.getTextContent() !== snapshot.text) return;

    const author = suggestingAuthor(editor);
    if (author) {
      // Line breaks rather than new paragraphs, so that rejecting leaves nothing behind
      $suggestTyping(paragraphsOf(text).join('\n'), author);
    } else {
      paragraphsOf(text).forEach((line, i) => {
        const current = $getSelection();
        if (!$isRangeSelection(current)) return;
        if (i > 0) current.insertParagraph();
        const next = $getSelection();
        if ($isRangeSelection(next)) next.insertText(line);
      });
    }
    done = true;
  });
  return done;
}

/** Adds `text` as new paragraphs after the block where the selection ends. */
function insertBelow(editor: LexicalEditor, snapshot: Snapshot, text: string): boolean {
  let done = false;
  editor.update(() => {
    const { anchor, focus } = snapshot.selection;
    if (!$getNodeByKey(anchor.key) || !$getNodeByKey(focus.key)) return;
    // The block where the selection ends, whichever way it was made
    const node = (focus.isBefore(anchor) ? anchor : focus).getNode();
    const author = suggestingAuthor(editor);
    const id = `${BLOCK_SUGGESTION}${nanoid()}`;
    const paragraphs = paragraphsOf(text).map((line) => {
      const content = $createTextNode(line);
      return $createParagraphNode().append(author ? $createSuggestionNode('insert', id, author).append(content) : content);
    });
    if (paragraphs.length === 0) return;
    if ($isRootNode(node)) {
      $getRoot().append(...paragraphs);
    } else {
      let after = node.getTopLevelElementOrThrow();
      for (const paragraph of paragraphs) after = after.insertAfter(paragraph) as typeof after;
    }
    paragraphs[paragraphs.length - 1].selectEnd();
    done = true;
  });
  return done;
}

/** "AI" in the toolbar: improve, summarize, or translate the selected text, then review the result before it goes in. */
export default function AiAssistant({ roomId }: { roomId: string }) {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  const gradientId = useId();
  const [state, setState] = useState<State>({ step: 'menu' });
  const [language, setLanguage] = useState<AiLanguage>('Spanish');
  const snapshot = useRef<Snapshot | null>(null);
  const request = useRef<AbortController | null>(null);

  const selectedText = () => snapshot.current?.text ?? '';

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    request.current?.abort();
    request.current = null;
    setState({ step: 'menu' });
    if (!next) return;
    snapshot.current = editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) || selection.isCollapsed()) return null;
      const text = selection.getTextContent();
      return text.trim() ? { text, selection: selection.clone() } : null;
    });
  };

  const close = () => {
    onOpenChange(false);
    editor.focus();
  };

  async function run(action: AiAction, label: string) {
    const text = selectedText();
    if (!text) return;
    const controller = new AbortController();
    request.current = controller;
    setState({ step: 'loading', label });
    try {
      const response = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId, action, text, language }),
        signal: controller.signal,
      });
      const body = await response.text();
      if (controller.signal.aborted) return;
      setState(
        response.ok
          ? { step: 'result', text: body }
          : { step: 'error', message: body.trim() || 'The AI assistant is not available right now. Try again later.' },
      );
    } catch {
      if (!controller.signal.aborted) setState({ step: 'error', message: 'Could not reach the AI assistant. Check your connection and try again.' });
    }
  }

  const apply = (how: 'replace' | 'insert') => {
    if (state.step !== 'result' || !snapshot.current) return;
    const ok = (how === 'replace' ? replaceSelection : insertBelow)(editor, snapshot.current, state.text);
    if (!ok) return setState({ step: 'error', message: CHANGED });
    close();
  };

  const text = selectedText();
  const tooLong = text.length > MAX_AI_INPUT;
  const actionButton =
    'flex items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm ring-1 ring-inset transition-colors disabled:opacity-50';
  // Each action has its own tint; Replace and the toolbar button share the violet-to-indigo AI gradient
  const tint = {
    improve: 'bg-violet-500/10 text-violet-100 ring-violet-400/25 hover:bg-violet-500/20',
    summarize: 'bg-cyan-500/10 text-cyan-100 ring-cyan-400/25 hover:bg-cyan-500/20',
    translate: 'bg-emerald-500/10 text-emerald-100 ring-emerald-400/25 hover:bg-emerald-500/20',
  };
  const quietButton = 'rounded-md px-3 py-1.5 text-sm text-violet-100 hover:bg-violet-500/15';

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Hint label="AI writing assistant">
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm transition-[filter] hover:brightness-125"
            aria-label="AI writing assistant"
          >
            {/* The sparkles and the label share the violet-pink-cyan AI gradient */}
            <svg width="0" height="0" className="absolute" aria-hidden>
              <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#a78bfa" />
                <stop offset="50%" stopColor="#f0abfc" />
                <stop offset="100%" stopColor="#67e8f9" />
              </linearGradient>
            </svg>
            <Sparkles className="size-5" stroke={`url(#${gradientId})`} />
            <span className="hidden bg-gradient-to-br from-violet-400 via-fuchsia-300 to-cyan-300 bg-clip-text font-medium text-transparent min-[1360px]:inline">
              AI
            </span>
          </button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent
        align="end"
        className="w-96 border-violet-400/30 bg-dark-200 bg-[radial-gradient(30rem_14rem_at_100%_0%,rgb(139_92_246/0.16),transparent_70%),radial-gradient(24rem_12rem_at_0%_100%,rgb(34_211_238/0.08),transparent_70%)] p-3 text-white shadow-[0_8px_30px_rgb(124_58_237/0.18)]"
        // Keep the document's selection visible instead of focusing the first button
        onOpenAutoFocus={(e) => e.preventDefault()}
        aria-label="AI writing assistant"
      >
        {!text ? (
          <p className="text-sm text-blue-100">Select some text in the document, then open the assistant.</p>
        ) : tooLong ? (
          <p role="alert" className="text-sm text-red-400">
            The selection is too long. Select at most {MAX_AI_INPUT.toLocaleString('en-US')} characters at a time.
          </p>
        ) : state.step === 'menu' ? (
          <div className="flex flex-col gap-2">
            <button type="button" className={`${actionButton} ${tint.improve}`} onClick={() => run('improve', 'Improving writing…')}>
              <WandSparkles className="size-4 text-violet-300" />
              Improve writing
            </button>
            <button type="button" className={`${actionButton} ${tint.summarize}`} onClick={() => run('summarize', 'Summarizing…')}>
              <AlignLeft className="size-4 text-cyan-300" />
              Summarize
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                className={`${actionButton} ${tint.translate} flex-1`}
                onClick={() => run('translate', `Translating into ${language}…`)}
              >
                <Languages className="size-4 text-emerald-300" />
                Translate
              </button>
              <select
                aria-label="Language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as AiLanguage)}
                className="rounded-md bg-emerald-500/10 px-2 py-1.5 text-sm text-emerald-50 outline-none ring-1 ring-inset ring-emerald-400/25 focus:ring-emerald-400"
              >
                {AI_LANGUAGES.map((name) => (
                  // The opened list takes these, not the select's own: without them it is white on white
                  <option key={name} value={name} className="bg-dark-200 text-white">
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-violet-200/80">You can review the result before it changes the document.</p>
          </div>
        ) : state.step === 'loading' ? (
          <p role="status" className="flex items-center gap-2 text-sm text-violet-100">
            <Loader2 className="size-4 animate-spin text-violet-300" />
            {state.label}
          </p>
        ) : state.step === 'error' ? (
          <div className="flex flex-col gap-2">
            <p role="alert" className="text-sm text-red-400">
              {state.message}
            </p>
            <button type="button" className={`self-end ${quietButton}`} onClick={() => setState({ step: 'menu' })}>
              Back
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div
              role="region"
              aria-label="AI result"
              className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md bg-violet-500/[0.07] px-3 py-2 text-sm ring-1 ring-inset ring-violet-400/20"
            >
              {state.text}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className={quietButton} onClick={close}>
                Discard
              </button>
              <button type="button" className={quietButton} onClick={() => apply('insert')}>
                Insert below
              </button>
              <button type="button" className="rounded-md bg-gradient-to-r from-violet-600 to-indigo-600 px-3 py-1.5 text-sm font-medium shadow-[0_2px_12px_rgb(124_58_237/0.35)] hover:from-violet-500 hover:to-indigo-500" onClick={() => apply('replace')}>
                Replace
              </button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

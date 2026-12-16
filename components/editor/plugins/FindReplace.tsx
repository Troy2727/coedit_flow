'use client';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $getRoot } from 'lexical';
import { ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';

import Hint from '@/components/Hint';
import {
  $replaceAll,
  $replaceOne,
  buildSearchRegex,
  clearHighlights,
  findMatches,
  isBadRegex,
  showHighlights,
} from './findReplaceCore';

const toggleClass = (on: boolean) =>
  'rounded px-1.5 py-0.5 font-mono text-xs ' + (on ? 'bg-blue-500/30 text-white' : 'text-blue-100 hover:bg-dark-400');

/**
 * Ctrl+F finds in the document, Ctrl+H also replaces (editors only), as in Google Docs.
 * Matches are highlighted in place; Enter and Shift+Enter move between them.
 */
export default function FindReplace({ canEdit }: { canEdit: boolean }) {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  const [withReplace, setWithReplace] = useState(false);
  const [term, setTerm] = useState('');
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [isRegex, setIsRegex] = useState(false);
  const [index, setIndex] = useState(0);
  const [text, setText] = useState('');
  const findInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);

  const showReplace = withReplace && canEdit;

  useEffect(() => {
    setText(editor.getEditorState().read(() => $getRoot().getTextContent()));
    return editor.registerTextContentListener(setText);
  }, [editor]);

  const matches = useMemo(
    () => (open ? findMatches(text, term, caseSensitive, isRegex) : []),
    [open, text, term, caseSensitive, isRegex],
  );
  const current = matches.length > 0 ? Math.min(index, matches.length - 1) : 0;
  const badRegex = isRegex && term !== '' && isBadRegex(term);

  // Draw the highlights, and redraw them whenever the editor re-renders (their ranges go stale).
  useEffect(() => {
    if (!open) return clearHighlights();
    showHighlights(editor, matches, current, true);
    const stop = editor.registerUpdateListener(() => showHighlights(editor, matches, current, false));
    return () => {
      stop();
      clearHighlights();
    };
  }, [editor, open, matches, current]);

  const openBox = (replace: boolean) => {
    // Start from the selected word, if any
    const selected = window.getSelection()?.toString() ?? '';
    if (selected && !selected.includes('\n')) setTerm(selected);
    setWithReplace(replace);
    setOpen(true);
    setTimeout(() => (replace && canEdit ? replaceInput : findInput).current?.select(), 0);
  };

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const letter = event.key.toLowerCase();
      if (letter === 'f' || (letter === 'h' && canEdit)) {
        event.preventDefault();
        openBox(letter === 'h');
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const move = (step: number) => {
    if (matches.length > 0) setIndex((current + step + matches.length) % matches.length);
  };

  const close = () => {
    setOpen(false);
    editor.focus();
  };

  const regexForReplace = () => (isRegex ? buildSearchRegex(term, caseSensitive) : null);

  const replaceOne = () => {
    if (matches.length === 0) return;
    const match = matches[current];
    editor.update(() => $replaceOne(match, replacement, regexForReplace()), { discrete: true });
  };

  const replaceAll = () => {
    if (matches.length === 0) return;
    editor.update(() => $replaceAll(matches, replacement, regexForReplace()), { discrete: true });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' && event.target === findInput.current) {
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Enter' && event.target === replaceInput.current) {
      event.preventDefault();
      replaceOne();
    }
  };

  const count = badRegex
    ? 'Invalid pattern'
    : term === ''
      ? ''
      : matches.length === 0
        ? 'No results'
        : `${current + 1} of ${matches.length}`;

  return (
    <>
      <Hint label={canEdit ? 'Find and replace (Ctrl+F, Ctrl+H)' : 'Find (Ctrl+F)'}>
        <button
          type="button"
          onClick={() => (open ? close() : openBox(false))}
          className="flex items-center rounded-lg px-2 py-1.5 text-blue-100 hover:bg-dark-300"
          aria-label="Find and replace"
          aria-expanded={open}
        >
          <Search className="size-5" />
        </button>
      </Hint>

      {open && (
        <div
          role="dialog"
          aria-label="Find and replace"
          onKeyDown={onKeyDown}
          className="fixed right-4 top-[150px] z-50 w-[calc(100vw-2rem)] max-w-[26rem] rounded-lg border border-dark-400 bg-dark-200 p-2 text-sm text-white shadow-lg"
        >
          <div className="flex items-center gap-1">
            {canEdit && (
              <button
                type="button"
                onClick={() => setWithReplace(!withReplace)}
                className="rounded p-1 text-blue-100 hover:bg-dark-400"
                aria-label="Show replace"
                aria-pressed={showReplace}
                title="Show replace (Ctrl+H)"
              >
                <Replace className="size-4" />
              </button>
            )}
            <input
              ref={findInput}
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setIndex(0);
              }}
              placeholder="Find in document"
              aria-label="Find"
              className="min-w-0 flex-1 rounded border border-dark-400 bg-dark-100 px-2 py-1 outline-none focus:border-blue-500"
            />
            <button type="button" onClick={() => { setCaseSensitive(!caseSensitive); setIndex(0); }} className={toggleClass(caseSensitive)} aria-label="Match case" aria-pressed={caseSensitive} title="Match case">
              Aa
            </button>
            <button type="button" onClick={() => { setIsRegex(!isRegex); setIndex(0); }} className={toggleClass(isRegex)} aria-label="Use regular expression" aria-pressed={isRegex} title="Use regular expression">
              .*
            </button>
          </div>

          {showReplace && (
            <div className="mt-1.5 flex items-center gap-1 pl-7">
              <input
                ref={replaceInput}
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                placeholder="Replace with"
                aria-label="Replace with"
                className="min-w-0 flex-1 rounded border border-dark-400 bg-dark-100 px-2 py-1 outline-none focus:border-blue-500"
              />
              <button type="button" onClick={replaceOne} disabled={matches.length === 0} className="rounded px-2 py-1 text-xs text-blue-100 hover:bg-dark-400 disabled:opacity-40">
                Replace
              </button>
              <button type="button" onClick={replaceAll} disabled={matches.length === 0} className="rounded px-2 py-1 text-xs text-blue-100 hover:bg-dark-400 disabled:opacity-40">
                Replace all
              </button>
            </div>
          )}

          <div className={'mt-1.5 flex items-center gap-1' + (canEdit ? ' pl-7' : '')}>
            <span className={'flex-1 text-xs ' + (badRegex || count === 'No results' ? 'text-[#ff9ca2]' : 'text-blue-100/70')} aria-live="polite">
              {count}
            </span>
            <button type="button" onClick={() => move(-1)} disabled={matches.length === 0} className="rounded p-1 text-blue-100 hover:bg-dark-400 disabled:opacity-40" aria-label="Previous match" title="Previous match (Shift+Enter)">
              <ChevronUp className="size-4" />
            </button>
            <button type="button" onClick={() => move(1)} disabled={matches.length === 0} className="rounded p-1 text-blue-100 hover:bg-dark-400 disabled:opacity-40" aria-label="Next match" title="Next match (Enter)">
              <ChevronDown className="size-4" />
            </button>
            <button type="button" onClick={close} className="rounded p-1 text-blue-100 hover:bg-dark-400" aria-label="Close" title="Close (Escape)">
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

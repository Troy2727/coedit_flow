'use client';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useRoom, useSelf } from '@liveblocks/react/suspense';
import { MessageSquareDiff, PencilLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import Hint from '@/components/Hint';
import { registerSuggestingMode } from './suggestingCore';

/**
 * The Editing / Suggesting switch in the toolbar. In Suggesting, what you type or delete
 * becomes a suggestion for the Suggestions panel. Each person picks their own mode,
 * remembered per document on this device; the suggestions themselves sync to everyone.
 */
export default function SuggestingModeToggle() {
  const [editor] = useLexicalComposerContext();
  const room = useRoom();
  const self = useSelf();
  const storageKey = `livedocs-suggesting:${room.id}`;
  const [suggesting, setSuggesting] = useState(false);

  const author = useRef({ id: self.id, name: self.info?.name ?? 'Someone' });
  useEffect(() => {
    author.current = { id: self.id, name: self.info?.name ?? 'Someone' };
  }, [self.id, self.info?.name]);

  // Read after mounting, as the server can't know it
  useEffect(() => setSuggesting(localStorage.getItem(storageKey) === 'on'), [storageKey]);

  useEffect(() => {
    if (suggesting) return registerSuggestingMode(editor, () => author.current);
  }, [editor, suggesting]);

  const toggle = () => {
    const next = !suggesting;
    setSuggesting(next);
    if (next) localStorage.setItem(storageKey, 'on');
    else localStorage.removeItem(storageKey);
    editor.focus();
  };

  const Icon = suggesting ? MessageSquareDiff : PencilLine;

  return (
    <Hint label={suggesting ? 'Suggesting: your edits become suggestions' : 'Editing: switch to suggesting changes'}>
      <button
        type="button"
        className={`toolbar-item spaced items-center gap-1.5${suggesting ? ' active' : ''}`}
        aria-label="Suggesting mode"
        aria-pressed={suggesting}
        onClick={toggle}
      >
        <Icon className={`toolbar-icon${suggesting ? ' !text-green-300' : ''}`} />
        <span className={`hidden text-sm sm:inline ${suggesting ? 'text-green-300' : 'text-white/80'}`}>
          {suggesting ? 'Suggesting' : 'Editing'}
        </span>
      </button>
    </Hint>
  );
}

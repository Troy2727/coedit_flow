'use client';

import { $isListItemNode, $isListNode } from '@lexical/list';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $isHeadingNode } from '@lexical/rich-text';
import { $isTableNode } from '@lexical/table';
import { $getRoot } from 'lexical';
import { useEffect, useRef } from 'react';
import { savePreview } from '@/lib/actions/room.actions';
import { firstLines } from '@/lib/preview';

/** The start of the document, a line for each block. `#` marks a heading, `[x]` and `[ ]` a checkbox. */
function $startOfDocument(): string {
  const lines: string[] = [];
  for (const block of $getRoot().getChildren()) {
    if (lines.length >= 8) break;
    if ($isTableNode(block)) continue;
    if ($isListNode(block)) {
      const isCheckList = block.getListType() === 'check';
      for (const item of block.getChildren()) {
        const text = item.getTextContent().split('\n')[0].trim();
        if (text) lines.push(isCheckList && $isListItemNode(item) ? `[${item.getChecked() ? 'x' : ' '}] ${text}` : `• ${text}`);
      }
      continue;
    }
    const text = block.getTextContent().replace(/\s+/g, ' ').trim();
    if (text) lines.push($isHeadingNode(block) ? `# ${text}` : text);
  }
  return firstLines(lines, 8);
}

/** Keeps the document's card on the home page up to date. Whoever types saves it, so it's done once. */
export default function CardPreview({ roomId, isCreator, saved = '' }: { roomId: string; isCreator: boolean; saved?: string }) {
  const [editor] = useLexicalComposerContext();
  const last = useRef(saved);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    function save() {
      clearTimeout(timer);
      timer = undefined;
      const preview = editor.getEditorState().read($startOfDocument);
      if (preview === last.current) return;
      last.current = preview;
      void savePreview(roomId, preview);
    }

    // Documents from before there were cards get theirs when the owner opens them
    if (isCreator) timer = setTimeout(save, 2000);
    const stop = editor.registerUpdateListener(({ dirtyElements, dirtyLeaves, tags }) => {
      if (tags.has('collaboration') || dirtyElements.size + dirtyLeaves.size === 0) return;
      timer ??= setTimeout(save, 5000);
    });
    return () => {
      stop();
      if (timer) save();
    };
  }, [editor, roomId, isCreator]);

  return null;
}

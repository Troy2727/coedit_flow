import { $dfs, $findMatchingParent, mergeRegister } from '@lexical/utils';
import {
  $createLineBreakNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_CRITICAL,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  COPY_COMMAND,
  CUT_COMMAND,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  DROP_COMMAND,
  type ElementNode,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  PASTE_COMMAND,
  type RangeSelection,
  REMOVE_TEXT_COMMAND,
  type TextNode,
} from 'lexical';
import { nanoid } from 'nanoid';

import {
  $createSuggestionNode,
  $isSuggestionNode,
  type SuggestionAuthor,
  type SuggestionKind,
  type SuggestionNode,
} from '../nodes/SuggestionNode';

/*
 * Suggesting mode: typing and deleting become suggestions instead of edits. They use the
 * same suggestion nodes as the Suggest edit button, so the Suggestions panel accepts and
 * rejects them the same way. The $ functions run inside an editor update.
 */

export type DeleteGranularity = 'character' | 'word' | 'lineboundary';

/** Where to put typed text: inside a text node, or between the children of a suggestion. */
type Target = { text: TextNode; offset: number } | { parent: SuggestionNode; index: number };

const suggestionOf = (node: LexicalNode | null): SuggestionNode | null =>
  node === null ? null : ($findMatchingParent(node, $isSuggestionNode) as SuggestionNode | null);

const isOwn = (node: LexicalNode | null | undefined, kind: SuggestionKind, author: SuggestionAuthor): node is SuggestionNode =>
  $isSuggestionNode(node) && node.getKind() === kind && node.getAuthorId() === author.id;

/** Puts a collapsed caret right before or after `node`, outside it. */
function $caretBefore(node: LexicalNode) {
  const prev = node.getPreviousSibling();
  if ($isTextNode(prev)) return prev.select();
  const index = node.getIndexWithinParent();
  node.getParentOrThrow().select(index, index);
}

function $caretAfter(node: LexicalNode) {
  const next = node.getNextSibling();
  if ($isTextNode(next)) return next.select(0, 0);
  const index = node.getIndexWithinParent() + 1;
  node.getParentOrThrow().select(index, index);
}

function $caretAtEndOf(node: LexicalNode) {
  if ($isTextNode(node)) node.select();
  else $caretAfter(node);
}

/** Text as text nodes (with the caret's formatting) and line breaks. */
function $textNodes(text: string, format: number, style: string): LexicalNode[] {
  const nodes: LexicalNode[] = [];
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach((line, i) => {
      if (i > 0) nodes.push($createLineBreakNode());
      if (line) nodes.push($createTextNode(line).setFormat(format).setStyle(style));
    });
  return nodes;
}

const startOf = (suggestion: SuggestionNode): Target => {
  const first = suggestion.getFirstChild();
  return $isTextNode(first) ? { text: first, offset: 0 } : { parent: suggestion, index: 0 };
};

const endOf = (suggestion: SuggestionNode): Target => {
  const last = suggestion.getLastChild();
  return $isTextNode(last)
    ? { text: last, offset: last.getTextContentSize() }
    : { parent: suggestion, index: suggestion.getChildrenSize() };
};

/** The caret's spot inside, or right next to, one of this author's own insertions. */
function $ownInsertionAt(selection: RangeSelection, author: SuggestionAuthor): Target | null {
  const { offset } = selection.anchor;
  const node = selection.anchor.getNode();

  if ($isTextNode(node)) {
    if (isOwn(node.getParent(), 'insert', author)) return { text: node, offset };
    const prev = node.getPreviousSibling();
    const next = node.getNextSibling();
    if (offset === 0 && isOwn(prev, 'insert', author)) return endOf(prev);
    if (offset === node.getTextContentSize() && isOwn(next, 'insert', author)) return startOf(next);
    return null;
  }

  if (!$isElementNode(node)) return null;
  if (isOwn(node, 'insert', author)) return { parent: node, index: offset };
  const prev = node.getChildAtIndex(offset - 1);
  const next = node.getChildAtIndex(offset);
  if (isOwn(prev, 'insert', author)) return endOf(prev);
  if (isOwn(next, 'insert', author)) return startOf(next);
  return null;
}

/** One of this author's deletions at the caret that has no replacement text yet. */
function $loneDeletionAt(selection: RangeSelection, author: SuggestionAuthor): SuggestionNode | null {
  const { offset } = selection.anchor;
  const node = selection.anchor.getNode();
  const candidates: (LexicalNode | null)[] = [suggestionOf(node)];

  if ($isTextNode(node)) {
    if (offset === 0) candidates.push(node.getPreviousSibling());
    if (offset === node.getTextContentSize()) candidates.push(node.getNextSibling());
  } else if ($isElementNode(node)) {
    candidates.push(node.getChildAtIndex(offset - 1), node.getChildAtIndex(offset));
  }

  const deletion = candidates.find((n): n is SuggestionNode => isOwn(n, 'delete', author));
  if (!deletion) return null;
  const id = deletion.getSuggestionId();
  const hasInsertion = $dfs($getRoot()).some(
    ({ node: n }) => $isSuggestionNode(n) && n.getKind() === 'insert' && n.getSuggestionId() === id,
  );
  return hasInsertion ? null : deletion;
}

function $insertAt(target: Target, text: string, format: number, style: string) {
  if ('text' in target) {
    const { text: node, offset } = target;
    if (!text.includes('\n') && node.getFormat() === format && node.getStyle() === style) {
      node.spliceText(offset, 0, text, true);
      return;
    }
    let index = node.getIndexWithinParent();
    if (offset >= node.getTextContentSize()) index += 1;
    else if (offset > 0) {
      node.splitText(offset);
      index += 1;
    }
    return $spliceInto(node.getParentOrThrow(), index, text, format, style);
  }
  $spliceInto(target.parent, target.index, text, format, style);
}

function $spliceInto(parent: ElementNode, index: number, text: string, format: number, style: string) {
  const nodes = $textNodes(text, format, style);
  if (nodes.length === 0) return;
  parent.splice(index, 0, nodes);
  $caretAtEndOf(nodes[nodes.length - 1]);
}

/** A new insertion suggestion, placed after `after` or else at the caret. */
function $newInsertion(text: string, author: SuggestionAuthor, id: string, format: number, style: string, after?: LexicalNode) {
  const nodes = $textNodes(text, format, style);
  if (nodes.length === 0) return;
  const insertion = $createSuggestionNode('insert', id, author);
  insertion.append(...nodes);

  if (after) {
    after.insertAfter(insertion);
  } else {
    // Never inside another suggestion: step out of it, to whichever side the caret is nearer
    let selection = $getSelection();
    if (!$isRangeSelection(selection)) return;
    const anchorNode = selection.anchor.getNode();
    const around = suggestionOf(anchorNode);
    if (around) {
      const atStart = selection.anchor.offset === 0 && (anchorNode === around || anchorNode === around.getFirstDescendant());
      if (atStart) $caretBefore(around);
      else $caretAfter(around);
      selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
    }
    selection.insertNodes([insertion]);
  }

  $caretAtEndOf(insertion.getLastChildOrThrow());
}

/**
 * Marks the selected text as a deletion suggestion. Text this author suggested adding is
 * simply removed, text already suggested for deletion (or added by someone else) is left
 * alone. Returns the deletion nodes, and leaves the caret before (`isBackward`) or after them.
 */
function $markDeletion(selection: RangeSelection, author: SuggestionAuthor, isBackward: boolean): SuggestionNode[] {
  const nodes = selection.extract();
  const texts = nodes.filter($isTextNode);
  if (texts.length === 0) return [];

  if (texts.every((node) => isOwn(node.getParent(), 'insert', author))) {
    selection.removeText();
    return [];
  }

  const id = nanoid();
  const deletions: SuggestionNode[] = [];
  // Nodes that stay, in document order, for placing the caret afterwards
  const kept: LexicalNode[] = [];
  const ownInserted: TextNode[] = [];
  let run: TextNode[] = [];

  const wrapRun = () => {
    if (run.length === 0) return;
    let deletion = $createSuggestionNode('delete', id, author);
    run[0].insertBefore(deletion);
    deletion.append(...run);
    run = [];

    // Consecutive Backspace / Delete presses grow one deletion instead of making many
    const prev = deletion.getPreviousSibling();
    const next = deletion.getNextSibling();
    if (isOwn(prev, 'delete', author)) {
      prev.append(...deletion.getChildren());
      deletion.remove();
      deletion = prev;
    }
    if (isOwn(next, 'delete', author)) {
      const first = next.getFirstChildOrThrow();
      for (const child of deletion.getChildren()) first.insertBefore(child);
      deletion.remove();
      deletion = next;
    }
    if (!deletions.includes(deletion)) deletions.push(deletion);
    if (!kept.includes(deletion)) kept.push(deletion);
  };

  for (const node of texts) {
    const suggestion = suggestionOf(node);
    if (suggestion) {
      wrapRun();
      if (isOwn(suggestion, 'insert', author)) ownInserted.push(node);
      else if (!kept.includes(suggestion)) kept.push(suggestion);
      continue;
    }
    if (run.length > 0 && run[run.length - 1].getNextSibling() !== node) wrapRun();
    run.push(node);
  }
  wrapRun();

  // Before placing the caret, which may land next to them
  for (const node of ownInserted) node.remove();

  if (kept.length > 0) {
    if (isBackward) $caretBefore(kept[0]);
    else $caretAfter(kept[kept.length - 1]);
  }
  return deletions;
}

/** Typed or pasted text (also replacing a selection) as an insertion suggestion. */
export function $suggestTyping(text: string, author: SuggestionAuthor) {
  let selection = $getSelection();
  if (!$isRangeSelection(selection)) return;
  const { format, style } = selection;

  if (!selection.isCollapsed()) {
    const deletions = $markDeletion(selection, author, false);
    if (deletions.length > 0) {
      // A replacement: the new text shares the deletion's id, as with Suggest edit
      const last = deletions[deletions.length - 1];
      return $newInsertion(text, author, last.getSuggestionId(), format, style, last);
    }
    selection = $getSelection();
    if (!$isRangeSelection(selection)) return;
    // Nothing could be marked (say, just a paragraph break): type after the selection
    if (!selection.isCollapsed()) {
      const end = selection.isBackward() ? selection.anchor : selection.focus;
      selection.anchor.set(end.key, end.offset, end.type);
      selection.focus.set(end.key, end.offset, end.type);
    }
  }
  if (!text) return;

  const own = $ownInsertionAt(selection, author);
  if (own) return $insertAt(own, text, format, style);

  const deletion = $loneDeletionAt(selection, author);
  if (deletion) return $newInsertion(text, author, deletion.getSuggestionId(), format, style, deletion);

  $newInsertion(text, author, nanoid(), format, style);
}

/**
 * Backspace / Delete (by character, word or line), or cutting: the text is marked for
 * deletion instead of removed. With nothing deletable in that direction (the start of a
 * paragraph, or text already marked) the caret just moves over it.
 */
export function $suggestDeletion(isBackward: boolean, granularity: DeleteGranularity | null, author: SuggestionAuthor) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return;

  if (selection.isCollapsed()) {
    if (!granularity) return;
    selection.modify('extend', isBackward, granularity);
  }

  const extended = $getSelection();
  if (!$isRangeSelection(extended) || extended.isCollapsed()) return;

  // Where the caret goes when there is nothing to mark, such as a paragraph break
  const { key, offset, type } = extended.focus;
  const deletions = $markDeletion(extended, author, isBackward);

  const after = $getSelection();
  if (deletions.length === 0 && $isRangeSelection(after) && !after.isCollapsed()) {
    after.anchor.set(key, offset, type);
    after.focus.set(key, offset, type);
  }
}

export type TextSnapshot = { key: NodeKey; text: string; siblings: NodeKey[] };

/** The plain text node at the caret, to compare against after the browser edited it on its own. */
export function $snapshotAtCaret(): TextSnapshot | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  const node = selection.anchor.getNode();
  if (!$isTextNode(node) || suggestionOf(node)) return null;
  const parent = node.getParentOrThrow();
  return { key: node.getKey(), text: node.getTextContent(), siblings: parent.getChildrenKeys() };
}

const plain = (text: string) => text.replace(/\u200b/g, '');

/**
 * Some typing never reaches Lexical's commands: phone keyboards compose words in the page
 * directly, and Android Chrome deletes on its own. Afterwards this compares the text with
 * the snapshot and turns what changed into suggestions.
 */
export function $suggestNativeEdit(snapshot: TextSnapshot, author: SuggestionAuthor) {
  const selection = $getSelection();
  const node = $getNodeByKey(snapshot.key);
  if (!$isRangeSelection(selection) || !$isTextNode(node) || !node.isAttached() || suggestionOf(node)) return;

  // The text went into a new node next to it
  const caretNode = selection.anchor.getNode();
  if (
    caretNode !== node &&
    $isTextNode(caretNode) &&
    !suggestionOf(caretNode) &&
    caretNode.getParent() === node.getParent() &&
    !snapshot.siblings.includes(caretNode.getKey())
  ) {
    const text = plain(caretNode.getTextContent());
    if (!text) return;
    const insertion = $createSuggestionNode('insert', nanoid(), author);
    caretNode.insertBefore(insertion);
    insertion.append(caretNode.setTextContent(text));
    caretNode.select();
    return;
  }
  if (caretNode !== node) return;

  const before = snapshot.text;
  const now = node.getTextContent();
  if (before === now) return;

  let start = 0;
  while (start < before.length && start < now.length && before[start] === now[start]) start++;
  let end = 0;
  while (end < before.length - start && end < now.length - start && before[before.length - 1 - end] === now[now.length - 1 - end]) end++;

  const deleted = before.slice(start, before.length - end);
  const inserted = plain(now.slice(start, now.length - end));
  const prefix = now.slice(0, start);
  const suffix = now.slice(now.length - end);
  const format = node.getFormat();
  const style = node.getStyle();
  const id = nanoid();

  const added: LexicalNode[] = [];
  let deletion: SuggestionNode | null = null;
  let insertion: SuggestionNode | null = null;
  if (deleted) {
    deletion = $createSuggestionNode('delete', id, author);
    deletion.append($createTextNode(deleted).setFormat(format).setStyle(style));
    added.push(deletion);
  }
  if (inserted) {
    insertion = $createSuggestionNode('insert', id, author);
    insertion.append($createTextNode(inserted).setFormat(format).setStyle(style));
    added.push(insertion);
  }
  if (suffix) added.push($createTextNode(suffix).setFormat(format).setStyle(style));

  let ref: LexicalNode = node;
  for (const n of added) {
    ref.insertAfter(n);
    ref = n;
  }

  if (prefix) node.setTextContent(prefix);
  if (insertion) $caretAtEndOf(insertion.getLastChildOrThrow());
  else if (deletion) $caretBefore(deletion);
  if (!prefix) node.remove();
}

/** Who is suggesting, while an editor is in suggesting mode. */
const suggesting = new WeakMap<LexicalEditor, () => SuggestionAuthor>();

/** For changes that don't come from typing, such as the AI assistant: they must be suggestions too. */
export const suggestingAuthor = (editor: LexicalEditor): SuggestionAuthor | undefined => suggesting.get(editor)?.();

// How long to let the browser and Lexical settle after a phone keyboard edited the page itself
const NATIVE_EDIT_DELAY_MS = 50;

/**
 * Turns suggesting mode on until the returned function is called: typing, deleting,
 * pasting and cutting become suggestions by `getAuthor()`. Formatting, headings, lists,
 * tables, Enter and undo still apply directly; dropping things into the document is blocked.
 */
export function registerSuggestingMode(editor: LexicalEditor, getAuthor: () => SuggestionAuthor) {
  suggesting.set(editor, getAuthor);
  // Edits the browser makes on its own (see $suggestNativeEdit) are compared with a
  // snapshot; `handled` says one of the commands below already took care of it.
  let snapshot: TextSnapshot | null = null;
  let handled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const take = () => {
    snapshot = editor.read(() => $snapshotAtCaret());
    handled = false;
  };
  const fixUpLater = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const taken = snapshot;
      snapshot = null;
      if (!taken || handled || editor.isComposing()) return;
      editor.update(() => $suggestNativeEdit(taken, getAuthor()), { tag: HISTORY_MERGE_TAG });
    }, NATIVE_EDIT_DELAY_MS);
  };

  // Lexical lets the browser type plain characters itself, without a command. Catch them
  // first (capture phase) and insert them as a suggestion instead.
  const onBeforeInput = (event: InputEvent) => {
    if (!editor.isEditable() || event.isComposing || editor.isComposing()) return;

    const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? '';
    if (event.inputType === 'insertText' && text && text !== '\n' && text !== '\n\n') {
      event.preventDefault();
      event.stopImmediatePropagation();
      handled = true;
      editor.update(
        () => {
          const selection = $getSelection();
          const [range] = event.getTargetRanges();
          if ($isRangeSelection(selection) && selection.isCollapsed() && range) selection.applyDOMRange(range);
          $suggestTyping(text, getAuthor());
        },
        { discrete: true },
      );
      return;
    }
    take();
  };
  const onInput = () => {
    if (snapshot && !editor.isComposing()) fixUpLater();
  };

  const listen = (root: HTMLElement) => {
    root.addEventListener('beforeinput', onBeforeInput, true);
    root.addEventListener('compositionstart', take, true);
    root.addEventListener('compositionend', fixUpLater);
    root.addEventListener('input', onInput);
  };
  const unlisten = (root: HTMLElement) => {
    root.removeEventListener('beforeinput', onBeforeInput, true);
    root.removeEventListener('compositionstart', take, true);
    root.removeEventListener('compositionend', fixUpLater);
    root.removeEventListener('input', onInput);
  };

  const handle = (fn: () => void) => {
    handled = true;
    fn();
    return true;
  };
  const deleting = (granularity: DeleteGranularity | null) => (isBackward: boolean) =>
    handle(() => $suggestDeletion(isBackward, granularity, getAuthor()));

  let root: HTMLElement | null = null;
  const unregister = mergeRegister(
    editor.registerRootListener((next, prev) => {
      if (prev) unlisten(prev);
      if (next) listen(next);
      root = next;
    }),
    editor.registerCommand(
      CONTROLLED_TEXT_INSERTION_COMMAND,
      (payload) => {
        // Phone keyboards and IMEs compose in the page; that is handled when they finish
        if (editor.isComposing()) return false;
        const text = typeof payload === 'string' ? payload : (payload.data ?? payload.dataTransfer?.getData('text/plain') ?? '');
        return handle(() => $suggestTyping(text, getAuthor()));
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        // Pasted as plain text, so the suggestion is one run of text
        const data = 'clipboardData' in event ? event.clipboardData : 'dataTransfer' in event ? event.dataTransfer : null;
        event.preventDefault();
        return handle(() => $suggestTyping(data?.getData('text/plain') ?? '', getAuthor()));
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(DELETE_CHARACTER_COMMAND, deleting('character'), COMMAND_PRIORITY_CRITICAL),
    editor.registerCommand(DELETE_WORD_COMMAND, deleting('word'), COMMAND_PRIORITY_CRITICAL),
    editor.registerCommand(DELETE_LINE_COMMAND, deleting('lineboundary'), COMMAND_PRIORITY_CRITICAL),
    editor.registerCommand(REMOVE_TEXT_COMMAND, () => deleting(null)(false), COMMAND_PRIORITY_CRITICAL),
    editor.registerCommand(
      CUT_COMMAND,
      (event) => {
        // Copied as usual, then marked for deletion instead of removed
        editor.dispatchCommand(COPY_COMMAND, event);
        return deleting(null)(false);
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      DROP_COMMAND,
      (event) => {
        event.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
  );

  return () => {
    suggesting.delete(editor);
    unregister();
    if (root) unlisten(root);
    clearTimeout(timer);
  };
}

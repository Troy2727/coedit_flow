/**
 * Find and replace, copied from Lexical's example editor (lexical-playground,
 * src/plugins/FindReplaceExtension/index.tsx) and moved to Lexical 0.35:
 * $dfsWithSlotsIterator became $dfs, and only the CSS highlight path is kept.
 * Copyright (c) Meta Platforms, Inc. and affiliates. MIT license.
 */
import { createDOMRange } from '@lexical/selection';
import { $dfs } from '@lexical/utils';
import {
  $getNodeByKeyOrThrow,
  $isBlockElementNode,
  $isDecoratorNode,
  $isElementNode,
  $isLineBreakNode,
  $isTextNode,
  DecoratorNode,
  type LexicalEditor,
  type NodeKey,
} from 'lexical';

export interface TextMatch {
  end: number;
  matchText: string;
  start: number;
}

interface OffsetEntry {
  globalEnd: number;
  globalStart: number;
  key: NodeKey;
}

interface MatchPoints {
  anchorKey: NodeKey;
  anchorOffset: number;
  focusKey: NodeKey;
  focusOffset: number;
  format: number;
}

/** Every match of the search in the document's text ($getRoot().getTextContent()). */
export function findMatches(text: string, searchTerm: string, caseSensitive: boolean, isRegex: boolean): TextMatch[] {
  if (!searchTerm || !text) return [];

  const pattern = isRegex ? searchTerm : escapeRegExp(searchTerm);
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, 'g' + (caseSensitive ? '' : 'i'));
  } catch {
    return [];
  }

  const matches: TextMatch[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex++;
      continue;
    }
    matches.push({ end: match.index + match[0].length, matchText: match[0], start: match.index });
  }
  return matches;
}

function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isBadRegex(searchTerm: string): boolean {
  try {
    RegExp(searchTerm);
    return false;
  } catch {
    return true;
  }
}

/** With a regular expression, the replacement may use $1, $2... */
export function buildSearchRegex(searchTerm: string, caseSensitive: boolean): RegExp | null {
  try {
    return new RegExp(searchTerm, caseSensitive ? '' : 'i');
  } catch {
    return null;
  }
}

/** Where each text node sits in the document's text, which puts '\n\n' between blocks. */
function $buildOffsetMap(): OffsetEntry[] {
  const entries: OffsetEntry[] = [];
  let offset = 0;

  for (const { node } of $dfs()) {
    if ($isBlockElementNode(node.getPreviousSibling())) {
      offset += 2;
    }
    if ($isTextNode(node)) {
      const len = node.getTextContentSize();
      entries.push({ globalEnd: offset + len, globalStart: offset, key: node.__key });
      offset += len;
    } else if ($isLineBreakNode(node)) {
      offset += 1;
    } else if ($isElementNode(node)) {
      // Elements add only the '\n\n' handled above.
    } else if ($isDecoratorNode(node)) {
      offset += node.getTextContent === DecoratorNode.prototype.getTextContent ? 0 : node.getTextContentSize();
    }
  }
  return entries;
}

function $resolveMatchToPoints(match: TextMatch, offsetMap: OffsetEntry[]): MatchPoints | null {
  const anchorEntry = findEntryForOffset(offsetMap, match.start);
  const focusEntry = findEntryForOffset(offsetMap, match.end - 1);
  if (!anchorEntry || !focusEntry) return null;

  const anchorNode = $getNodeByKeyOrThrow(anchorEntry.key);
  const isSingleNode = anchorEntry.key === focusEntry.key;
  return {
    anchorKey: anchorEntry.key,
    anchorOffset: match.start - anchorEntry.globalStart,
    focusKey: focusEntry.key,
    focusOffset: match.end - focusEntry.globalStart,
    format: isSingleNode && $isTextNode(anchorNode) ? anchorNode.getFormat() : 0,
  };
}

function findEntryForOffset(offsetMap: OffsetEntry[], offset: number): OffsetEntry | null {
  let lo = 0;
  let hi = offsetMap.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const entry = offsetMap[mid];
    if (offset < entry.globalStart) hi = mid - 1;
    else if (offset >= entry.globalEnd) lo = mid + 1;
    else return entry;
  }
  return null;
}

function $replaceMatch(points: MatchPoints, replacementText: string, match: TextMatch, searchRegex: RegExp | null) {
  const finalText = searchRegex ? match.matchText.replace(searchRegex, replacementText) : replacementText;
  const anchorNode = $getNodeByKeyOrThrow(points.anchorKey);
  const focusNode = $getNodeByKeyOrThrow(points.focusKey);
  if (!$isTextNode(anchorNode) || !$isTextNode(focusNode)) return;

  if (points.anchorKey === points.focusKey) {
    anchorNode.spliceText(points.anchorOffset, points.focusOffset - points.anchorOffset, finalText, true);
    return;
  }
  const selection = anchorNode.select(0, 0);
  selection.setTextNodeRange(anchorNode, points.anchorOffset, focusNode, points.focusOffset);
  selection.format = points.format;
  selection.insertText(finalText);
}

/** Replaces one match. Call inside editor.update(). */
export function $replaceOne(match: TextMatch, replacementText: string, searchRegex: RegExp | null) {
  const points = $resolveMatchToPoints(match, $buildOffsetMap());
  if (points) $replaceMatch(points, replacementText, match, searchRegex);
}

/** Replaces every match, last first so earlier offsets stay right. Call inside editor.update(). */
export function $replaceAll(matches: TextMatch[], replacementText: string, searchRegex: RegExp | null) {
  const offsetMap = $buildOffsetMap();
  for (let i = matches.length - 1; i >= 0; i--) {
    const points = $resolveMatchToPoints(matches[i], offsetMap);
    if (points) $replaceMatch(points, replacementText, matches[i], searchRegex);
  }
}

// ---------- Highlights, drawn with the browser's CSS Custom Highlight API

const ALL = 'find-match';
const CURRENT = 'find-current';

const supportsHighlights = () => typeof Highlight !== 'undefined' && typeof CSS !== 'undefined' && 'highlights' in CSS;

export function clearHighlights() {
  if (!supportsHighlights()) return;
  CSS.highlights.delete(ALL);
  CSS.highlights.delete(CURRENT);
}

/** Marks every match, and the current one in a stronger color, scrolling it into view. */
export function showHighlights(editor: LexicalEditor, matches: TextMatch[], currentIndex: number, scroll: boolean) {
  clearHighlights();
  if (!supportsHighlights() || matches.length === 0 || !editor.getRootElement()) return;

  const all = new Highlight();
  const current = new Highlight();
  editor.getEditorState().read(() => {
    const offsetMap = $buildOffsetMap();
    matches.forEach((match, i) => {
      const points = $resolveMatchToPoints(match, offsetMap);
      if (!points) return;
      const range = createDOMRange(
        editor,
        $getNodeByKeyOrThrow(points.anchorKey),
        points.anchorOffset,
        $getNodeByKeyOrThrow(points.focusKey),
        points.focusOffset,
      );
      if (!range) return;
      all.add(range);
      if (i === currentIndex) {
        current.add(range);
        if (scroll) range.startContainer.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  });
  CSS.highlights.set(ALL, all);
  CSS.highlights.set(CURRENT, current);
}

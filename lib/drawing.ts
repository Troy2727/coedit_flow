import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import * as Y from 'yjs';
import { iconOf } from './boardComponents';

// Pictures need their files shared too, and embeds would let a guest put any web page on
// everyone's screen. Neither is kept. The cards' icons are the exception: see isShared.
const SHARED_TYPES = ['rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'text', 'frame'];
/** An icon is only a name that each browser draws for itself, so it needs no file. */
const isShared = (element: OrderedExcalidrawElement) =>
  SHARED_TYPES.includes(element?.type) || (element?.type === 'image' && !!element.fileId && !!iconOf(element.fileId));
// The sync server takes messages of up to 1 MB, and an update grows by a third on the way
const BATCH = 200_000;
export const MAX_ELEMENT = 500_000;

/** The session's drawing: every element by its id, deleted ones too, so that deleting reaches everyone. */
export const drawingIn = (doc: Y.Doc) => doc.getMap<OrderedExcalidrawElement>('drawing');

/** The shared elements, bottom one first. */
export function sharedElements(doc: Y.Doc): OrderedExcalidrawElement[] {
  return Array.from(drawingIn(doc).values())
    .filter(isShared)
    .sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0));
}

/**
 * Saves the elements that are newer here than in the shared drawing. Of two changes made at
 * the same time, the one Excalidraw would keep wins. Returns false if one was too big to share.
 */
export function shareElements(doc: Y.Doc, elements: readonly OrderedExcalidrawElement[], origin: unknown): boolean {
  const map = drawingIn(doc);
  let batch: OrderedExcalidrawElement[] = [];
  let size = 0;
  let allFit = true;
  const save = () => {
    if (batch.length) doc.transact(() => batch.forEach((element) => map.set(element.id, element)), origin);
    batch = [];
    size = 0;
  };
  for (const element of elements) {
    if (!isShared(element)) continue;
    const saved = map.get(element.id);
    const newer =
      !saved || element.version > saved.version || (element.version === saved.version && element.versionNonce < saved.versionNonce);
    if (!newer) continue;
    // A copy, because Excalidraw goes on changing its own
    const json = JSON.stringify(element);
    if (json.length > MAX_ELEMENT) {
      allFit = false;
      continue;
    }
    if (size + json.length > BATCH) save();
    batch.push(JSON.parse(json));
    size += json.length;
  }
  save();
  return allFit;
}

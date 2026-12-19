import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';

const BOXES = ['rectangle', 'diamond', 'ellipse'];

/**
 * The whiteboard in words, for the AI design review: the shapes by their names, what the arrows
 * connect, and any text on its own. Empty if there is nothing to review.
 */
export function describeBoard(elements: readonly OrderedExcalidrawElement[]): string {
  const live = elements.filter((element) => !element.isDeleted);
  const texts = new Map<string, string>(); // the text inside a shape or on an arrow, by its id
  const notes: string[] = [];
  let strokes = 0;
  for (const element of live) {
    if (element.type === 'freedraw') strokes++;
    if (element.type !== 'text') continue;
    const text = String(element.text).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (element.containerId) texts.set(element.containerId, text);
    else notes.push(text);
  }

  // A shape made of several grouped parts counts once: the part with the name stands for the rest
  const boxes = live.filter(({ type }) => BOXES.includes(type));
  const named = boxes.filter(({ id }) => texts.has(id));
  const group = ({ groupIds }: OrderedExcalidrawElement) => groupIds?.[0];
  const standsFor = new Map<string, string>(); // part id -> the id that stands for it
  const names = new Map<string, string>(); // by that id
  const taken = new Map<string, number>();
  for (const box of boxes) {
    const siblings = group(box) ? named.filter((other) => group(other) === group(box)) : [];
    const main = !texts.has(box.id) && siblings.length === 1 ? siblings[0] : box;
    standsFor.set(box.id, main.id);
  }
  for (const id of Array.from(new Set(standsFor.values()))) {
    const name = texts.get(id) ?? `unnamed ${boxes.find((box) => box.id === id)!.type}`;
    const n = (taken.get(name) ?? 0) + 1;
    taken.set(name, n);
    names.set(id, n > 1 ? `${name} #${n}` : name);
  }

  const nameOf = (id?: string) => (id && names.get(standsFor.get(id) ?? '')) || '(not attached)';
  const links = live.flatMap((element) => {
    if (element.type !== 'arrow') return [];
    const label = texts.get(element.id);
    return `${nameOf(element.startBinding?.elementId)} -> ${nameOf(element.endBinding?.elementId)}${label ? ` (${label})` : ''}`;
  });

  if (!names.size && !notes.length && !links.length) return '';
  const list = (title: string, lines: string[]) => (lines.length ? `${title}:\n${lines.map((line) => `- ${line}`).join('\n')}` : '');
  return [
    list('Components', Array.from(names.values())),
    list('Arrows', links),
    list('Notes on the board', notes),
    strokes ? `There ${strokes === 1 ? 'is also 1 hand-drawn stroke' : `are also ${strokes} hand-drawn strokes`} that cannot be read.` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

import type { Replay } from './replay';
import { brightColors, lightColors } from './utils';

// What the cards on the home page show. Saved on the room, where each value may be 256 characters long.

export const MAX_PREVIEW = 240;
const MAX_LINE = 90;
const COLUMNS = 34;

/** The first lines that fit, without cutting an emoji in half. */
export const firstLines = (lines: string[], max: number): string =>
  lines
    .slice(0, max)
    .map((line) => line.trimEnd().slice(0, MAX_LINE))
    .join('\n')
    .slice(0, MAX_PREVIEW)
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, '')
    .trimEnd();

const SHOWN_PEOPLE = 3;

/** Who typed, for the faces on the card: how many, then up to three of them as a color (one character) and a name. */
const peopleOf = (people: Replay['people']): string =>
  [people.length, ...people.slice(0, SHOWN_PEOPLE).map(({ color, name }) => Math.max(0, brightColors.indexOf(color)).toString(36) + name.replace(/\|/g, '').slice(0, 60))]
    .join('|')
    .slice(0, MAX_PREVIEW);

/** The faces saved by `peopleOf`, and how many more typed. */
export function readPeople(saved = ''): { faces: { name: string; color: string }[]; more: number } {
  const [count, ...shown] = saved.split('|');
  const faces = shown.filter(Boolean).map((person) => ({ name: person.slice(1), color: brightColors[parseInt(person[0], 36)] ?? brightColors[0] }));
  return { faces, more: Math.max(0, (Number(count) || 0) - faces.length) };
}

/** The start of the final code, who was typing when (two characters a column, for the color and the height), and who typed. */
export function previewOfReplay({ frames, people, shortTimes }: Replay): { preview: string; timeline: string; people: string } {
  const end = shortTimes[shortTimes.length - 1];
  const columns = Array.from({ length: COLUMNS }, () => people.map(() => 0));
  frames.forEach(({ person, size, drew }, index) => {
    // A change to the whiteboard counts as one character, so that drawing shows too
    if (index > 0) columns[Math.min(COLUMNS - 1, Math.floor((shortTimes[index] / end) * COLUMNS))][person] += Math.min(size || Number(drew), 40);
  });
  const busiest = Math.max(1, ...columns.flat());
  const timeline = columns.map((sizes) => {
    const most = Math.max(0, ...sizes);
    if (most === 0) return '00';
    const color = Math.max(0, brightColors.indexOf(people[sizes.indexOf(most)].color));
    return color.toString(36) + Math.max(1, Math.round(Math.sqrt(most / busiest) * 9));
  });
  return { preview: firstLines(frames[frames.length - 1].code.toString().trimStart().split('\n'), 7), timeline: timeline.join(''), people: peopleOf(people) };
}

/** The columns of a saved timeline. `level` goes from 0, when nobody typed, to 9. */
export const readTimeline = (timeline: string): { color: string; level: number }[] =>
  (timeline.match(/[0-9a-z]\d/g) ?? []).map((column) => ({
    color: lightColors[brightColors[parseInt(column[0], 36)]] ?? lightColors[brightColors[0]],
    level: Number(column[1]),
  }));

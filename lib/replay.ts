import { ChangeSet, Text } from '@codemirror/state';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import * as Y from 'yjs';
import { addedAlerts, type Alert, alertsIn } from './codeAlerts';
import { codeAiLabels } from './codeAiOptions';
import { addedRuns, runsIn, runText } from './codeRuns';
import { fromBase64, type GetPass } from './codeConnection';
import type { Host } from './codeSessions';
import { drawingIn, sharedElements } from './drawing';
import { readSuggestion, suggestionsIn } from './codeSuggestions';
import { getCursorColor, lightColors, pickColor } from './utils';

/** Someone who wrote code in the session. `light` is their color for text and thin lines. */
export type Person = { name: string; color: string; light: string; photo?: string };

/** The session right after one change to the code. All times are in milliseconds from the start. */
export type Frame = {
  at: number;
  /** Who made the change, as an index in `people`. */
  person: number;
  /** Whom to keep in view. With two people typing at once, this doesn't jump between them. */
  follow: number;
  /** From the frame before this one. */
  changes: ChangeSet;
  /** How many characters were added and removed. */
  size: number;
  /** How many lines came in at once, if that was more than typing. */
  block: number;
  /** The host accepted a suggestion. The change counts as work of whoever suggested it. */
  accepted: boolean;
  code: Text;
  /** The code again, with each character replaced by its author's letter. */
  authors: Text;
  /** Where each person's last change was. Nothing for people who haven't typed yet. */
  cursors: (number | undefined)[];
  /** The whiteboard after this change. The same list from frame to frame until someone draws again. */
  board: readonly OrderedExcalidrawElement[];
  /** This change was to the whiteboard, not the code. */
  drew: boolean;
};

/** Something worth jumping to. Only those with a color get a mark on the timeline. */
export type Moment = { at: number; text: string; color?: string; isBlock?: boolean };

export type Replay = {
  people: Person[];
  /** Starts with the empty page. */
  frames: Frame[];
  /** When each frame starts, and when the session ends. */
  times: number[];
  /** The same moments when quiet time is skipped. */
  shortTimes: number[];
  /** The start, when each edit was finished (about a word), and the end. */
  stops: number[];
  moments: Moment[];
  language: unknown;
};

/** A change as the sync server saved it. `at` is when. */
type SavedChange = { user: string; name: string; at: number; data: string };

const LEAD_IN = 1000;
const QUIET = 2500;
const SKIPPED_QUIET = 550;

// In `authors`, person 0 writes 'a', person 1 'b' and so on. White space belongs to nobody.
const FIRST_LETTER = 'a'.charCodeAt(0);

/** Loads everything that happened in a session. 'refused' means this person may not see it. */
export async function loadReplay(roomId: string, getPass: GetPass, host: Host): Promise<Replay | 'refused'> {
  const changes: SavedChange[] = [];
  let pass = '';
  let passUntil = 0;
  for (;;) {
    if (Date.now() > passUntil) {
      const answer = await getPass();
      if (answer === 'refused') return 'refused';
      pass = answer.pass;
      passUntil = Date.now() + 40_000; // it lasts a minute
    }
    // Changes are numbered from 1 without gaps, so this asks for the next page
    const response = await fetch(`${process.env.NEXT_PUBLIC_SYNC_URL}/rooms/${roomId}/history?after=${changes.length}`, {
      headers: { Authorization: `Bearer ${pass}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`No history: ${response.status}`);
    const { updates, more, endedAt } = await response.json();
    changes.push(...updates);
    if (!more) return buildReplay(changes, endedAt, host);
  }
}

/** Plays every change through Yjs once, and keeps how the session looked after each of them. */
export function buildReplay(changes: SavedChange[], endedAt: number, host: Host): Replay {
  const doc = new Y.Doc();
  const text = doc.getText('code');
  const settings = doc.getMap('settings');

  const people: Person[] = [];
  const places = new Map<string, number>(); // in `people`, by id
  const frames: Frame[] = [
    { at: 0, person: 0, follow: 0, changes: ChangeSet.empty(0), size: 0, block: 0, accepted: false, code: Text.empty, authors: Text.empty, cursors: [], board: [], drew: false },
  ];
  const stops = [0];
  const typing: { stop: number; at: number; finished: boolean; drew?: boolean }[] = []; // by person
  const suggestions = suggestionsIn(doc);
  const suggesters = new Map<string, SavedChange>(); // the change that made each suggestion, by its id
  const news: { change: SavedChange; text: string }[] = []; // about suggestions, alerts and runs
  let start = 0;
  let change: SavedChange;

  function whoIs({ user, name }: SavedChange): number {
    let place = places.get(user);
    if (place === undefined) {
      place = people.length;
      places.set(user, place);
      const isHost = user === host.id;
      // The same colors as in the live session, where the host came first
      const color = isHost ? host.color : pickColor(getCursorColor(user, undefined), [host.color, ...people.map((person) => person.color)]);
      people.push({ name, color, light: lightColors[color], photo: isHost ? host.photo : undefined });
    }
    people[place].name = name; // the latest one, if they came back with another
    return place;
  }

  suggestions.observe(({ keysChanged }) => {
    keysChanged.forEach((id) => {
      const status = readSuggestion(doc, id)?.status;
      const maker = suggesters.get(id);
      if (!status) return;
      const name = people[whoIs(change)].name;
      if (!maker) {
        suggesters.set(id, change);
        if (status === 'open') news.push({ change, text: `${name} suggests a change` });
        return;
      }
      const whose = maker.user === change.user ? 'their own' : `${maker.name}'s`;
      if (status === 'accepted') news.push({ change, text: `${name} accepts ${whose} change` });
      if (status === 'rejected') news.push({ change, text: `${name} rejects ${whose} change` });
      if (status === 'withdrawn') news.push({ change, text: `${name} takes a suggestion back` });
      if (status === 'open') news.push({ change, text: `${name} reopens ${whose} suggestion` });
    });
  });

  // Who it was comes from the sync server, not from what the alert says
  alertsIn(doc).observe((event) => {
    for (const alert of addedAlerts(event)) news.push({ change, text: alertText(people[whoIs(change)].name, alert) });
  });
  runsIn(doc).observe((event) => {
    for (const run of addedRuns(event)) news.push({ change, text: runText(people[whoIs(change)].name, run) });
  });

  /** The change that made the suggestion which this transaction accepts, if it does. */
  function acceptedIn(transaction: Y.Transaction): SavedChange | undefined {
    const ids = Array.from(transaction.changed.get(suggestions as Y.AbstractType<any>) ?? []);
    const id = ids.find((one) => one !== null && suggesters.has(one) && readSuggestion(doc, one)?.status === 'accepted');
    return id ? suggesters.get(id) : undefined;
  }

  text.observe(({ delta }, transaction) => {
    const before = frames[frames.length - 1];
    const suggested = acceptedIn(transaction);
    const person = whoIs(suggested ?? change);
    const letter = String.fromCharCode(FIRST_LETTER + person);

    const codeEdits = [];
    const authorEdits = [];
    let from = 0;
    let added = '';
    let size = 0;
    for (const { retain = 0, delete: removed = 0, insert } of delta) {
      if (insert !== undefined) {
        const piece = typeof insert === 'string' ? insert : '￼'; // Yjs counts anything else as one character
        codeEdits.push({ from, insert: Text.of(piece.split('\n')) });
        authorEdits.push({ from, insert: Text.of(piece.replace(/\S/g, letter).split('\n')) });
        added += piece;
      }
      const to = from + retain + removed;
      if (removed) {
        codeEdits.push({ from, to });
        authorEdits.push({ from, to });
      }
      size += removed;
      from = to;
    }
    size += added.length;

    if (frames.length === 1) start = change.at - LEAD_IN;
    const at = Math.max(change.at - start, before.at + 1);

    const set = ChangeSet.of(codeEdits, before.code.length);
    const cursors = before.cursors.map((place) => place !== undefined ? set.mapPos(place, -1) : undefined);
    set.iterChangedRanges((_fromA, _toA, _fromB, toB) => void (cursors[person] = toB - afterCursor(added)));

    frames.push({
      at,
      person,
      follow: at - typing[before.follow]?.at < 2000 ? before.follow : person,
      changes: set,
      size,
      block: !suggested && added.replace(/\s/g, '').length >= 20 ? added.trim().split('\n').length : 0,
      accepted: Boolean(suggested),
      code: set.apply(before.code),
      authors: ChangeSet.of(authorEdits, before.authors.length).apply(before.authors),
      cursors,
      board: before.board,
      drew: false,
    });

    const isTyping = size <= 2 && !suggested;
    const last = typing[person];
    const stop = last && isTyping && !last.finished && at - last.at < 700 ? last.stop : stops.length;
    stops[stop] = at;
    typing[person] = { stop, at, finished: !isTyping || /\s$/.test(added) };
  });

  // Drawing is part of the session too: each change to the whiteboard gets a frame, with the code as it was
  drawingIn(doc).observe(() => {
    const before = frames[frames.length - 1];
    const person = whoIs(change);
    if (frames.length === 1) start = change.at - LEAD_IN;
    const at = Math.max(change.at - start, before.at + 1);
    frames.push({
      ...before,
      at,
      person,
      follow: frames.length === 1 ? person : before.follow,
      changes: ChangeSet.empty(before.code.length),
      size: 0,
      block: 0,
      accepted: false,
      board: sharedElements(doc),
      drew: true,
    });
    // One step for a stretch of drawing, as for a word of typing
    const last = typing[person];
    const stop = last?.drew && at - last.at < 1000 ? last.stop : stops.length;
    stops[stop] = at;
    typing[person] = { stop, at, finished: true, drew: true };
  });

  for (change of changes) {
    try {
      Y.applyUpdate(doc, fromBase64(change.data));
    } catch {
      // Not valid Yjs data. The live editor skips it as well.
    }
  }

  const times = frames.map((frame) => frame.at);
  // Times count from the first change; with none, endedAt has nothing to count from
  const end = frames.length > 1 ? Math.max(endedAt - start, times[times.length - 1] + 1) : 1;
  times.push(end);
  stops.push(end);
  const shortTimes = [0];
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1];
    shortTimes.push(shortTimes[i - 1] + (gap > QUIET ? SKIPPED_QUIET : gap));
  }

  const suggestionMoments = news.map(({ change, text }) => ({
    at: Math.min(Math.max(change.at - start, 0), end - 1),
    text,
    color: people[whoIs(change)].light,
  }));

  return {
    people,
    frames,
    times,
    shortTimes,
    stops: stops.sort((a, b) => a - b),
    moments: [...findMoments(people, frames, times), ...suggestionMoments].sort((a, b) => a.at - b.at),
    language: settings.get('language'),
  };
}

/** Editors add the closing bracket by themselves and leave the cursor before it. This is how much comes after the cursor. */
function afterCursor(added: string): number {
  if (/^(\(\)|\[\]|\{\}|""|''|``)$/.test(added)) return 1;
  return /^\n[ \t]*(\n[ \t]*)$/.exec(added)?.[1].length ?? 0;
}

function findMoments(people: Person[], frames: Frame[], times: number[]): Moment[] {
  const moments: Moment[] = [];
  const lastTyped: number[] = []; // by person
  const drawers = new Set<number>();
  let togetherUntil = 0;
  for (let i = 1; i < frames.length; i++) {
    const { at, person, block, accepted } = frames[i];
    const { name, light } = people[person];
    const quiet = times[i + 1] - at;
    if (quiet > 55_000) moments.push({ at: at + 1, text: `Quiet for ${inWords(quiet)}` });
    if (frames[i].drew) {
      if (!drawers.has(person)) moments.push({ at, text: `${name} starts drawing`, color: light });
      drawers.add(person);
      continue;
    }
    if (accepted) continue; // nobody typed this now
    if (block) {
      moments.push({ at, text: `${name} adds ${count(block, 'line')} at once`, color: light, isBlock: true });
    } else if (lastTyped[person] === undefined) {
      moments.push({ at, text: `${name} starts typing`, color: light });
    }
    const other = lastTyped.findIndex((then, who) => who !== person && at - then < 1500);
    if (other !== -1) {
      if (at > togetherUntil) moments.push({ at, text: `${people[other].name} and ${name} type together` });
      togetherUntil = at + 15_000;
    }
    lastTyped[person] = at;
  }
  moments.push({ at: times[times.length - 1], text: 'Session ends' });
  return moments;
}

/** The stretches that one person wrote, in order. */
export function runsByAuthor(letters: string): { from: number; to: number; person: number }[] {
  const runs = [];
  const run = /(\S)(?:\s*\1)*/g;
  for (let match = run.exec(letters); match; match = run.exec(letters)) {
    runs.push({ from: match.index, to: run.lastIndex, person: match[1].charCodeAt(0) - FIRST_LETTER });
  }
  return runs;
}

/** How many of these letters belong to each person. */
export function countByAuthor(letters: string, people: Person[]): number[] {
  const counts = people.map(() => 0);
  for (let i = 0; i < letters.length; i++) {
    const person = letters.charCodeAt(i) - FIRST_LETTER;
    if (person in counts) counts[person]++;
  }
  return counts;
}

/** Whole percentages that add up to 100. Rounding each one by itself can end at 99 or 101. */
export function asPercentages(counts: number[]): number[] {
  const all = counts.reduce((sum, n) => sum + n, 0);
  if (!all) return counts;
  const exact = counts.map((n) => (n / all) * 100);
  const whole = exact.map(Math.floor);
  const missing = 100 - whole.reduce((sum, n) => sum + n, 0);
  // Whoever lost most by rounding down gets a point back
  const mostLost = counts.map((_, i) => i).sort((a, b) => exact[b] - whole[b] - (exact[a] - whole[a]));
  for (const i of mostLost.slice(0, missing)) whole[i]++;
  return whole;
}

/** Where `x` belongs in a list that only goes up: the last place whose value isn't above it. */
export function placeOf(values: number[], x: number): number {
  let low = 0;
  let high = values.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (values[middle] <= x) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Translates a moment from one list of times to the other, such as `times` to `shortTimes`. */
export function translate(from: number[], to: number[], x: number): number {
  const i = Math.min(placeOf(from, x), from.length - 2);
  return to[i] + ((x - from[i]) / (from[i + 1] - from[i])) * (to[i + 1] - to[i]);
}

/** The first frame of the edit that leads up to this one. */
export function editStart({ times, stops }: Replay, index: number): number {
  return placeOf(times, stops[placeOf(stops, times[index] - 1)]) + 1;
}

/** "5:40" or "1:02:03". */
export function asClock(time: number): string {
  const [hours, minutes, seconds] = clockParts(time);
  const two = (n: number) => String(n).padStart(2, '0');
  return hours ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

export function clockParts(time: number): [number, number, number] {
  const seconds = Math.floor(time / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
}

/** "Gabe pastes 12 lines" in the replay, or "Gabe pasted 12 lines" as it happens. */
export function alertText(name: string, alert: Alert, isLive = false): string {
  if (alert.kind === 'ai') {
    if (alert.question) return `${name} ${isLive ? 'asked' : 'asks'} AI: "${alert.question}"`;
    return `${name} ${isLive ? 'used' : 'uses'} AI: ${codeAiLabels[alert.action]}`;
  }
  if (alert.kind === 'paste') return `${name} ${isLive ? 'pasted' : 'pastes'} ${count(alert.lines, 'line')}`;
  return `${name} ${isLive ? 'left' : 'leaves'} the page for ${inWords(alert.seconds * 1000)}`;
}

export const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** "45 seconds", "12 minutes" or "3 hours". */
export function inWords(milliseconds: number): string {
  const minutes = milliseconds / 60_000;
  if (minutes < 1.5) return count(Math.round(minutes * 60), 'second');
  return minutes < 90 ? count(Math.round(minutes), 'minute') : count(Math.round(minutes / 60), 'hour');
}

import { nanoid } from 'nanoid';
import * as Y from 'yjs';
import { cursorIndex } from './codeConnection';

/** A change to the code that waits for the host. It is saved next to the code, which stays as it is until then. */
export type Suggestion = {
  id: string;
  /** Who suggested it, by id and name. */
  by: string;
  name: string;
  /** Around the code it replaces, as places that move along with the code. */
  from: unknown;
  to: unknown;
  /** The code it replaces, and the new code. Either one can be empty. */
  before: string;
  after: string;
  status: 'open' | 'accepted' | 'rejected' | 'withdrawn';
};

/** A suggestion that is still open, with where it is in the code right now. */
export type OpenSuggestion = Suggestion & {
  start: number;
  end: number;
  /** Someone changed the same code since, so it can't be accepted any more. */
  outdated: boolean;
};

export const MAX_SUGGESTION = 5000;

const statuses = ['open', 'accepted', 'rejected', 'withdrawn'];

export const suggestionsIn = (doc: Y.Doc) => doc.getMap('suggestions');
/** Newer places for suggestions, by id. Apart from the suggestions, so undo and redo don't touch them. */
export const placesIn = (doc: Y.Doc) => doc.getMap('suggestion-places');

// Tied to the first and last character, so code typed right next to it stays outside
function placesOf(text: Y.Text, start: number, end: number) {
  const place = (index: number, side: number) => Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, index, side));
  return { from: place(start, start === end ? -1 : 0), to: place(end, -1) };
}

/** Suggestions come straight from other people's browsers, so anything odd is left out. */
export function readSuggestion(doc: Y.Doc, id: string): Suggestion | undefined {
  const saved = suggestionsIn(doc).get(id) as Partial<Suggestion> | undefined;
  if (typeof saved?.before !== 'string' || typeof saved.after !== 'string' || !statuses.includes(saved.status as string)) return undefined;
  if (saved.after.length > MAX_SUGGESTION || saved.before.length > MAX_SUGGESTION) return undefined;
  return { ...(saved as Suggestion), id, by: String(saved.by), name: String(saved.name).slice(0, 40) };
}

/** Everything that waits for the host, in the order of the code. */
export function openSuggestions(doc: Y.Doc): OpenSuggestion[] {
  const text = doc.getText('code');
  const code = text.toString();
  const open: OpenSuggestion[] = [];
  suggestionsIn(doc).forEach((_, id) => {
    const suggestion = readSuggestion(doc, id);
    if (suggestion?.status !== 'open') return;
    const places = (placesIn(doc).get(id) ?? suggestion) as Pick<Suggestion, 'from' | 'to'>;
    const start = cursorIndex(text, places.from);
    const to = cursorIndex(text, places.to);
    if (start === null || to === null) return;
    const end = Math.max(start, to);
    open.push({ ...suggestion, start, end, outdated: code.slice(start, end) !== suggestion.before });
  });
  return open.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
}

export function suggest(doc: Y.Doc, person: { id: string; name: string }, start: number, end: number, after: string) {
  const text = doc.getText('code');
  const id = nanoid();
  const suggestion: Suggestion = {
    id,
    by: person.id,
    name: person.name,
    ...placesOf(text, start, end),
    before: text.toString().slice(start, end),
    after,
    status: 'open',
  };
  suggestionsIn(doc).set(id, suggestion);
}

/** Closes a suggestion. Accepting it changes the code in the same step, so one undo brings both back. */
export function closeSuggestion(doc: Y.Doc, id: string, status: 'accepted' | 'rejected' | 'withdrawn') {
  const suggestion = openSuggestions(doc).find((one) => one.id === id);
  if (!suggestion || (status === 'accepted' && suggestion.outdated)) return;
  const { start, end, outdated: _, ...saved } = suggestion;
  doc.transact(() => {
    if (status === 'accepted') {
      const text = doc.getText('code');
      text.delete(start, end - start);
      text.insert(start, saved.after);
    }
    suggestionsIn(doc).set(id, { ...saved, status });
  });
}

/**
 * Call this after an undo. Undo brings code back as new characters, and only this browser knows
 * that they stand for the old ones, so it tells everyone where the suggestions are now.
 */
export function sharePlaces(doc: Y.Doc) {
  const text = doc.getText('code');
  doc.transact(() => {
    for (const { id, from, to, start, end, outdated } of openSuggestions(doc)) {
      const now = placesOf(text, start, end);
      const known = placesIn(doc).get(id) ?? { from, to };
      if (!outdated && JSON.stringify(now) !== JSON.stringify(known)) placesIn(doc).set(id, now);
    }
  }, sharePlaces); // an origin of its own, so this can't be undone
}

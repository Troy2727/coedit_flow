import { Annotation, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import type { Participant } from '@/lib/codeConnection';

// y-codemirror.next can draw other people's cursors too, but it only shows their names on hover.

type Cursor = { anchor: unknown; head: unknown };

/** Where a cursor is in the editor. Null if it points at text we don't have yet, or at nonsense. */
export function cursorIndex(text: Y.Text, position: unknown): number | null {
  try {
    const at = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(position), text.doc!);
    return at?.type === text ? at.index : null;
  } catch {
    return null;
  }
}

/** A colored line with a name that fades when its owner stops moving. `style` can change when the name shows. */
export class PersonCursor extends WidgetType {
  constructor(private person: Pick<Participant, 'name' | 'color'>, private atLineEnd: boolean, private movedAt: number, private style = '') {
    super();
  }

  // A new movedAt makes a new element, and that starts the fading over
  eq(other: PersonCursor) {
    const { name, color } = other.person;
    const isSamePerson = name === this.person.name && color === this.person.color;
    return isSamePerson && other.atLineEnd === this.atLineEnd && other.movedAt === this.movedAt && other.style === this.style;
  }

  toDOM() {
    const line = document.createElement('span');
    line.className = `cm-person ${this.atLineEnd ? 'cm-person-at-end' : ''} ${this.style}`;
    line.style.setProperty('--person', this.person.color);
    line.setAttribute('aria-hidden', 'true');
    line.appendChild(document.createElement('span')).textContent = this.person.name;
    return line;
  }

  // Clicks next to a cursor belong to the code
  ignoreEvent() {
    return false;
  }
}

const presenceChanged = Annotation.define<true>();

/** Shows where everyone else is and what they have selected, and tells them the same about us. */
export const liveCursors = (text: Y.Text, presence: Awareness) =>
  ViewPlugin.define(
    (view) => {
      const moves = new Map<number, { cursor: string; at: number }>();

      function draw(): DecorationSet {
        const ranges: Range<Decoration>[] = [];
        presence.getStates().forEach(({ user, cursor }, client) => {
          if (client === presence.clientID || !user || !cursor) return;
          const anchor = cursorIndex(text, cursor.anchor);
          const head = cursorIndex(text, cursor.head);
          if (anchor === null || head === null) return;

          const now = JSON.stringify(cursor);
          if (moves.get(client)?.cursor !== now) moves.set(client, { cursor: now, at: Date.now() });

          if (anchor !== head) {
            const selection = Decoration.mark({ attributes: { style: `background-color: ${user.color}59` } });
            ranges.push(selection.range(Math.min(anchor, head), Math.max(anchor, head)));
          }
          const widget = new PersonCursor(user, view.state.doc.lineAt(head).to === head, moves.get(client)!.at);
          ranges.push(Decoration.widget({ widget, side: head > anchor ? -1 : 1 }).range(head));
        });
        return Decoration.set(ranges, true);
      }

      function tellOthers({ state }: ViewUpdate) {
        const known = presence.getLocalState();
        if (!known) return;
        // Tied to the character on the left, so a cursor stays put when someone else types right after it
        const at = (index: number) => Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, index, -1));
        const cursor: Cursor = { anchor: at(state.selection.main.anchor), head: at(state.selection.main.head) };
        if (JSON.stringify(cursor) !== JSON.stringify(known.cursor)) presence.setLocalStateField('cursor', cursor);
      }

      const onPresence = ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>) => {
        // Our own news comes from tellOthers, while the editor is still updating
        const others = [...added, ...updated, ...removed].some((client) => client !== presence.clientID);
        if (others) view.dispatch({ annotations: presenceChanged.of(true) });
      };
      presence.on('change', onPresence);

      return {
        decorations: draw(),
        update(update: ViewUpdate) {
          if (view.hasFocus && (update.selectionSet || update.docChanged || update.focusChanged)) tellOthers(update);
          if (update.docChanged || update.transactions.some((tr) => tr.annotation(presenceChanged))) this.decorations = draw();
        },
        destroy: () => presence.off('change', onPresence),
      };
    },
    { decorations: (plugin) => plugin.decorations },
  );

import { selectAll } from '@codemirror/commands';
import { EditorState, Prec, type Range, StateEffect, StateField, type Text } from '@codemirror/state';
import {
  Decoration, type DecorationSet, EditorView, gutter, GutterMarker, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, ViewPlugin, type ViewUpdate,
} from '@codemirror/view';
import { countByAuthor, editStart, type Frame, type Person, type Replay, runsByAuthor } from '@/lib/replay';
import { editorTheme } from './editorTheme';
import { asLanguage, languages } from './languages';
import { PersonCursor } from './liveCursors';

type Look = {
  /** Colors the code by who wrote it, instead of as code. */
  byAuthor: boolean;
  /** Shows only this person's work, as an index in `people`. */
  solo: number | null;
  /** Keeps the typing on screen. */
  following: boolean;
  /** New text doesn't light up while someone drags through the replay. */
  dragging: boolean;
};

/** Everything on screen besides the code itself. */
type Scene = Look & {
  people: Person[];
  frame: Frame;
  /** When each person last typed, as a frame number, if their name should still show. */
  typed: Map<number, number>;
  glow: DecorationSet;
};

const GLOW = 1100; // how long new text lights up, in milliseconds
const JUMP = 100; // more changes than this at once is a jump, not typing

const setScene = StateEffect.define<Scene>();
const scene = StateField.define<Scene | null>({
  create: () => null,
  update: (now, { effects }) => effects.reduce((latest, effect) => (effect.is(setScene) ? effect.value : latest), now),
  provide: (field) => [
    EditorView.decorations.compute([field], (state) => state.field(field)?.glow ?? Decoration.none),
    EditorView.decorations.compute([field], (state) => cursors(state.doc, state.field(field))),
  ],
});

/** Where everyone is. The name of whoever we follow stays, and other names fade when their owners stop typing. */
function cursors(doc: Text, now: Scene | null): DecorationSet {
  if (!now) return Decoration.none;
  const { people, frame, typed } = now;
  const widgets = people.flatMap((person, i) => {
    const at = frame.cursors[i];
    if (at === undefined) return [];
    const style = i === frame.follow ? 'cm-person-followed' : typed.has(i) ? '' : 'cm-person-quiet';
    const widget = new PersonCursor(person, doc.lineAt(at).to === at, typed.get(i) ?? 0, style);
    return Decoration.widget({ widget, side: 1 }).range(at);
  });
  return Decoration.set(widgets, true);
}

/** Who wrote what, as text colors. The highest precedence makes these win from the colors of the code. */
const authorColors = Prec.highest(
  ViewPlugin.define(
    (view) => ({
      decorations: colorAuthors(view),
      update({ view, state, startState, viewportChanged }: ViewUpdate) {
        if (viewportChanged || state.field(scene) !== startState.field(scene)) this.decorations = colorAuthors(view);
      },
    }),
    { decorations: (plugin) => plugin.decorations },
  ),
);

function colorAuthors({ state, visibleRanges }: EditorView): DecorationSet {
  const now = state.field(scene);
  if (!now || (!now.byAuthor && now.solo === null)) return Decoration.none;
  const marks: Range<Decoration>[] = [];
  for (const { from, to } of visibleRanges) {
    for (const run of runsByAuthor(now.frame.authors.sliceString(from, to))) {
      const isFaded = now.solo !== null && run.person !== now.solo;
      if (!isFaded && !now.byAuthor) continue;
      const color = isFaded ? '#667AA3' : now.people[run.person].light;
      marks.push(Decoration.mark({ attributes: { style: `color: ${color}` } }).range(from + run.from, from + run.to));
    }
  }
  return Decoration.set(marks);
}

/** A stripe next to each line number, in the color of whoever wrote most of that line. */
class Stripe extends GutterMarker {
  constructor(private color: string) {
    super();
  }

  eq(other: Stripe) {
    return other.color === this.color;
  }

  toDOM() {
    const stripe = document.createElement('div');
    stripe.style.backgroundColor = this.color;
    return stripe;
  }
}

const stripes = gutter({
  class: 'cm-authors',
  lineMarker({ state }, line) {
    const now = state.field(scene);
    if (!now) return null;
    const letters = countByAuthor(now.frame.authors.lineAt(line.from).text, now.people);
    const most = Math.max(0, ...letters);
    return most > 0 ? new Stripe(now.people[letters.indexOf(most)].light) : null;
  },
  lineMarkerChange: ({ state, startState }) => state.field(scene) !== startState.field(scene),
});

const theme = EditorView.theme({
  '.cm-gutter.cm-authors': { width: '3px', margin: '0 6px 0 -9px' },
  '.cm-authors .cm-gutterElement': { padding: '2px 0' },
  '.cm-authors .cm-gutterElement div': { height: '100%', borderRadius: '2px' },
  '.cm-fresh': { animation: `fresh ${GLOW}ms ease-out forwards` },
  '@keyframes fresh': { from: { backgroundColor: 'var(--fresh)' }, to: { backgroundColor: 'transparent' } },
  '.cm-person-followed span': { animation: 'none' },
  '.cm-person-quiet:not(:hover) span': { animation: 'none', opacity: '0' },
});

/** The code at one moment of a replay, with who wrote what and where everyone is. Nobody can type in it. */
export class ReplayView {
  private readonly view: EditorView;
  private index?: number;
  private typed = new Map<number, number>();
  private glow = Decoration.none;
  private glowCount = 0;
  private glowTimer?: ReturnType<typeof setTimeout>;
  private following = false;
  private gently = false;
  private goal = { top: 0, left: 0 }; // where the code should be scrolled to
  private scrolling = 0;

  /** `onScrollAway` hears about it when someone starts reading another part of the code. */
  constructor(parent: HTMLElement, private readonly replay: Replay, onScrollAway: () => void) {
    this.view = new EditorView({
      parent,
      extensions: [
        scene,
        authorColors,
        lineNumbers(),
        stripes,
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        languages[asLanguage(replay.language)].setup(),
        editorTheme,
        theme,
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({ tabindex: '0', 'aria-label': 'Code at this moment' }),
        // Only the lines on screen are in the page, so the browser's own "select all" would miss the rest
        keymap.of([{ key: 'Mod-a', run: selectAll }]),
        EditorView.updateListener.of(({ geometryChanged }) => geometryChanged && this.keepInView()),
      ],
    });
    const { scrollDOM } = this.view;
    scrollDOM.addEventListener('wheel', onScrollAway, { passive: true });
    scrollDOM.addEventListener('touchmove', onScrollAway, { passive: true });
    scrollDOM.addEventListener('pointerdown', (event) => event.target === scrollDOM && onScrollAway()); // on a scrollbar
    scrollDOM.addEventListener('keydown', ({ key }) => /^(Arrow(Up|Down)|Page(Up|Down))$/.test(key) && onScrollAway());
  }

  destroy() {
    clearTimeout(this.glowTimer);
    cancelAnimationFrame(this.scrolling);
    this.view.destroy();
  }

  /** Shows the session right after change number `index`. */
  show(index: number, look: Look) {
    const { people, frames } = this.replay;
    const { index: before, view } = this;
    const frame = frames[index];
    const isTyping = before !== undefined && index > before && index - before <= JUMP;
    const first = isTyping ? before + 1 : editStart(this.replay, index); // after a jump, the edit we land on is new
    const recent = frames.slice(first, index + 1);

    if (index !== before) {
      if (!isTyping) this.typed = new Map();
      recent.forEach(({ person }, i) => this.typed.set(person, first + i));
      if (look.dragging || before === undefined) this.glow = Decoration.none;
      else this.lightUp(recent, isTyping);
    }

    this.index = index;
    view.dispatch({
      // Real changes keep everything else on screen as it is. After a jump, one replacement does the same.
      changes: isTyping ? recent.map((step) => step.changes).reduce((all, next) => all.compose(next)) : difference(view.state.doc, frame.code),
      selection: { anchor: frame.cursors[frame.follow] ?? 0 },
      effects: setScene.of({ ...look, people, frame, typed: new Map(this.typed), glow: this.glow }),
    });

    if (look.following && !this.following) this.goal = { top: view.scrollDOM.scrollTop, left: view.scrollDOM.scrollLeft };
    this.following = look.following;
    this.gently = isTyping && !look.dragging && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.keepInView();
  }

  /** Lights up what these changes added, in their authors' colors. */
  private lightUp(recent: Frame[], keepOld: boolean) {
    const now = performance.now();
    this.glow = keepOld ? this.glow.update({ filter: (_from, _to, mark) => mark.spec.until > now }) : Decoration.none;
    for (const { person, changes } of recent) {
      const added: Range<Decoration>[] = [];
      changes.iterChangedRanges((_fromA, _toA, from, to) => {
        if (to === from) return;
        // Each has its own number, or neighbors would turn into one element that fades as one
        const attributes = { style: `--fresh: ${this.replay.people[person].light}59`, 'data-fresh': String(this.glowCount++) };
        added.push(Decoration.mark({ class: 'cm-fresh', attributes, until: now + GLOW }).range(from, to));
      });
      this.glow = this.glow.map(changes).update({ add: added, sort: true });
    }
    clearTimeout(this.glowTimer);
    this.glowTimer = setTimeout(() => {
      this.glow = Decoration.none;
      this.view.dispatch({ effects: setScene.of({ ...this.view.state.field(scene)!, glow: this.glow }) });
    }, GLOW);
  }

  /** Scrolls to the typing once it gets near an edge, so the code doesn't move with every new line. */
  private keepInView() {
    cancelAnimationFrame(this.scrolling);
    if (!this.following) return;
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const { scrollDOM: box, contentDOM, documentPadding, state } = view;
        const { clientHeight: height, clientWidth: width } = box;
        const at = state.selection.main.head;
        const y = documentPadding.top + view.lineBlockAt(at).top;
        if (y < this.goal.top + height * 0.18 || y > this.goal.top + height * 0.78) this.goal.top = y - height * 0.6;
        this.goal.top = Math.max(0, Math.min(this.goal.top, box.scrollHeight - height));

        const caret = view.coordsAtPos(at); // null until its line is on screen
        if (!caret) return;
        const x = caret.left - box.getBoundingClientRect().left + box.scrollLeft;
        const gutter = contentDOM.offsetLeft; // covers what's behind it
        const isFinished = this.index === this.replay.frames.length - 1; // then the code is there to read, from the start of its lines
        if (isFinished || x < width - 40) this.goal.left = 0;
        else if (x < this.goal.left + gutter || x > this.goal.left + width - 40) this.goal.left = x - width + 120;
      },
      write: () => this.scroll(),
    });
  }

  private scroll = () => {
    const { scrollDOM: box } = this.view;
    const [down, right] = [this.goal.top - box.scrollTop, this.goal.left - box.scrollLeft];
    const isClose = Math.abs(down) < 1 && Math.abs(right) < 1;
    if (isClose || !this.gently) return box.scrollTo(this.goal);
    // Part of the way each time. The half pixel keeps it going where browsers round.
    box.scrollTop += down * 0.16 + Math.sign(down) * 0.5;
    box.scrollLeft += right * 0.16 + Math.sign(right) * 0.5;
    this.scrolling = requestAnimationFrame(this.scroll);
  };
}

/** The one replacement that turns one text into the other. */
function difference(before: Text, after: Text) {
  const [a, b] = [before.toString(), after.toString()];
  const shortest = Math.min(a.length, b.length);
  let start = 0;
  while (start < shortest && a[start] === b[start]) start++;
  let end = 0; // how much is the same at the end
  while (end < shortest - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { from: start, to: a.length - end, insert: after.slice(start, b.length - end) };
}

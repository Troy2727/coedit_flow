import { Annotation, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import * as Y from 'yjs';
import { openSuggestions, placesIn, suggestionsIn } from '@/lib/codeSuggestions';

/** The suggested code, shown after the code it would replace, or below it for whole lines. It isn't part of the code yet. */
class NewCode extends WidgetType {
  constructor(private code: string, private below: boolean) {
    super();
  }

  eq(other: NewCode) {
    return other.code === this.code && other.below === this.below;
  }

  toDOM() {
    const element = document.createElement('ins');
    element.className = `cm-suggested-new ${this.below ? 'cm-suggested-below' : ''}`;
    element.textContent = this.below ? this.code.replace(/^\n/, '') : this.code;
    return element;
  }

  // Clicks on it belong to the code
  ignoreEvent() {
    return false;
  }
}

const suggestionsChanged = Annotation.define<true>();
const oldCode = Decoration.mark({ tagName: 'del', class: 'cm-suggested-old' });

/** Shows open suggestions in the code: the old code in red, the new code in green. */
export const suggestionMarks = (doc: Y.Doc) =>
  ViewPlugin.define(
    (view) => {
      function draw(): DecorationSet {
        const ranges: Range<Decoration>[] = [];
        for (const { start, end, after, outdated } of openSuggestions(doc)) {
          if (outdated) continue; // the list says so
          if (end > start) ranges.push(oldCode.range(start, end));
          if (!after) continue;
          const code = view.state.doc;
          const isWholeLines = end > start && !code.sliceString(code.lineAt(start).from, start).trim();
          const below = code.lineAt(end).to === end && (isWholeLines || after.startsWith('\n'));
          ranges.push(Decoration.widget({ widget: new NewCode(after, below), side: 1 }).range(end));
        }
        return Decoration.set(ranges, true);
      }

      const maps = [suggestionsIn(doc), placesIn(doc)];
      const onChange = () => view.dispatch({ annotations: suggestionsChanged.of(true) });
      maps.forEach((map) => map.observe(onChange));

      return {
        decorations: draw(),
        update({ docChanged, changes, transactions, state }: ViewUpdate) {
          if (!docChanged && !transactions.some((tr) => tr.annotation(suggestionsChanged))) return;
          // When one step changes the code as well, this can run before the editor has the new code
          const isBehind = state.doc.length !== doc.getText('code').length;
          this.decorations = isBehind ? this.decorations.map(changes) : draw();
        },
        destroy: () => maps.forEach((map) => map.unobserve(onChange)),
      };
    },
    { decorations: (plugin) => plugin.decorations },
  );

import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

// The size comes from CSS variables, so phones can have bigger text (see CodeEditor).
const look = EditorView.theme(
  {
    '&': { height: '100%', backgroundColor: '#0B1527', color: '#F3F7FF', fontSize: 'var(--code-size)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--font-code), Consolas, monospace', fontVariantLigatures: 'none', lineHeight: 'var(--code-line)' },
    '.cm-content': { padding: '30px 0 22vh' },
    '.cm-line': { padding: '0 40px 0 2px' },
    '.cm-cursor': { borderLeft: '2px solid #F3F7FF' },
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { background: 'rgb(51 113 255 / 0.4)' },
    '.cm-gutters': { backgroundColor: '#0B1527', color: '#6F81A8', border: 'none' },
    '.cm-lineNumbers .cm-gutterElement': { minWidth: 'var(--code-gutter)', padding: '0 16px 0 12px' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#F3F7FF' },
    '.cm-placeholder': { color: '#8598BF' },
    '&.cm-focused .cm-matchingBracket': { backgroundColor: '#2E3D5B' },

    // Other people (see liveCursors.ts)
    '.cm-person': { position: 'relative', display: 'inline-block', width: '2px', height: 'var(--code-line)', margin: '0 -1px', verticalAlign: 'top', backgroundColor: 'var(--person)' },
    '.cm-person::after': { content: '""', position: 'absolute', inset: '0 -5px' }, // easier to point at
    '.cm-person span': {
      position: 'absolute', zIndex: '1', left: '0', bottom: '100%', padding: '0 7px', borderRadius: '5px 5px 5px 0',
      font: '500 12px/18px var(--font-sans), sans-serif', whiteSpace: 'nowrap', color: '#fff', backgroundColor: 'var(--person)',
      pointerEvents: 'none', animation: 'person-name 3.8s forwards',
    },
    '.cm-person-at-end span': { left: '8px', bottom: '3px', borderRadius: '5px' },
    '.cm-person:hover span': { animation: 'none' },
    '@keyframes person-name': { '0%, 94%': { opacity: '1' }, '100%': { opacity: '0' } },

    // Suggestions (see suggestionMarks.ts)
    '.cm-suggested-old': { backgroundColor: 'rgb(239 68 68 / 0.22)', textDecoration: 'line-through', textDecorationColor: '#fca5a5' },
    '.cm-suggested-new': { display: 'inline-block', verticalAlign: 'top', whiteSpace: 'pre', textDecoration: 'none', color: '#86efac', backgroundColor: 'rgb(34 197 94 / 0.18)' },
    '.cm-suggested-below': { display: 'block', width: 'fit-content' },
  },
  { dark: true },
);

const colors = HighlightStyle.define([
  { tag: tags.keyword, color: '#8FB0FF' },
  { tag: [tags.string, tags.regexp], color: '#F2C27B' },
  { tag: tags.comment, color: '#8395BB', fontStyle: 'italic' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: '#F09FB4' },
  { tag: [tags.typeName, tags.className], color: '#8ADCC9' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#CFDDFF' },
]);

export const editorTheme = [look, syntaxHighlighting(colors)];

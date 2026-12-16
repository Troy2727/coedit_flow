import { go } from '@codemirror/lang-go';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { indentUnit } from '@codemirror/language';

/** What a session can be written in. This sets the colors, the indent and the file name, and whether Run is there: only JavaScript and TypeScript run, in the browser. */
export const languages = {
  typescript: { label: 'TypeScript', file: 'solution.ts', canRun: true, setup: () => [javascript({ typescript: true }), indentUnit.of('  ')] },
  javascript: { label: 'JavaScript', file: 'solution.js', canRun: true, setup: () => [javascript(), indentUnit.of('  ')] },
  python: { label: 'Python', file: 'solution.py', canRun: false, setup: () => [python(), indentUnit.of('    ')] },
  go: { label: 'Go', file: 'solution.go', canRun: false, setup: () => [go(), indentUnit.of('\t')] },
};

export type Language = keyof typeof languages;

/** The language saved in a session. It comes from people's browsers, so it can be anything. */
export const asLanguage = (saved: unknown): Language => (Object.keys(languages).includes(saved as string) ? (saved as Language) : 'typescript');

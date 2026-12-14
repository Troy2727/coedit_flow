import { go } from '@codemirror/lang-go';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { indentUnit } from '@codemirror/language';

/** What a session can be written in. This sets the colors, the indent and the file name. Code is never run. */
export const languages = {
  typescript: { label: 'TypeScript', file: 'solution.ts', setup: () => [javascript({ typescript: true }), indentUnit.of('  ')] },
  javascript: { label: 'JavaScript', file: 'solution.js', setup: () => [javascript(), indentUnit.of('  ')] },
  python: { label: 'Python', file: 'solution.py', setup: () => [python(), indentUnit.of('    ')] },
  go: { label: 'Go', file: 'solution.go', setup: () => [go(), indentUnit.of('\t')] },
};

export type Language = keyof typeof languages;

export const isLanguage = (value: unknown): value is Language => Object.keys(languages).includes(value as string);

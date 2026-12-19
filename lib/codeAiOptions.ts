// What the AI assistant in code sessions offers. Shared by the browser and the server (see lib/codeAi.ts).
// 'design' is the whiteboard's: its `code` is the drawing in words (see lib/boardDescription.ts).

export const CODE_AI_ACTIONS = ['explain', 'fix', 'improve', 'comment', 'tests', 'ask', 'design'] as const;
export type CodeAiAction = (typeof CODE_AI_ACTIONS)[number];

/** How each action is named on its button, and in the session's record of who used AI. */
export const codeAiLabels: Record<CodeAiAction, string> = {
  explain: 'Explain',
  fix: 'Fix bugs',
  improve: 'Improve',
  comment: 'Add comments',
  tests: 'Write tests',
  ask: 'Ask',
  design: 'Review design',
};

/** The actions whose answer is new code, shown before and after, ready to go into the editor. */
export const givesCode = (action: CodeAiAction) => action === 'fix' || action === 'improve' || action === 'comment';

/** The languages a session can be in, by the id the session saves (see components/code/languages.ts). */
export const CODE_AI_LANGUAGES = { typescript: 'TypeScript', javascript: 'JavaScript', python: 'Python', go: 'Go' } as const;
export type CodeAiLanguage = keyof typeof CODE_AI_LANGUAGES;

/** Longest code the assistant takes, in characters. */
export const MAX_AI_CODE = 12_000;
/** Longest question for Ask. */
export const MAX_AI_QUESTION = 1_000;
/** How much of the last run's output goes along, at most. */
export const MAX_AI_RUN_OUTPUT = 4_000;
/** How much of an Ask question the session's record keeps. */
export const RECORDED_QUESTION = 200;

/** "Write tests" answers one test per line: the call, this, and what it should give. */
export const TEST_ARROW = ' ==> ';

/** The tests in a "Write tests" answer, as Run's tests: a call and what it should give. */
export function readAiTests(answer: string): { call: string; expected: string }[] {
  return answer.split('\n').flatMap((line) => {
    const at = line.lastIndexOf(TEST_ARROW);
    if (at < 0) return [];
    const call = line.slice(0, at).trim();
    const expected = line.slice(at + TEST_ARROW.length).trim();
    return call && expected ? [{ call, expected }] : [];
  });
}

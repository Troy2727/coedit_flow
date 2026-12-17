// What the AI writing assistant offers. Shared by the browser and the server (see lib/ai.ts).

export const AI_ACTIONS = ['improve', 'summarize', 'translate'] as const;
export type AiAction = (typeof AI_ACTIONS)[number];

/** The languages "Translate" offers. */
export const AI_LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Japanese', 'Chinese'] as const;
export type AiLanguage = (typeof AI_LANGUAGES)[number];

/** Longest selection the assistant takes, in characters. */
export const MAX_AI_INPUT = 8_000;

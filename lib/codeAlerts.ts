import * as Y from 'yjs';
import { CODE_AI_ACTIONS, type CodeAiAction, RECORDED_QUESTION } from './codeAiOptions';

/**
 * Something the host may want to know about a guest: they pasted code, left the page for a while, or
 * used the AI assistant (anyone's AI use is saved, the host's too, with the start of an Ask question).
 * Saved next to the code, so the host sees it right away and the replay shows it on its timeline.
 */
export type Alert =
  | { by: string; kind: 'paste'; lines: number }
  | { by: string; kind: 'away'; seconds: number }
  | { by: string; kind: 'ai'; action: CodeAiAction; question?: string };

/** Pastes this small, like a name, aren't worth telling. */
export const PASTE_WORTH_TELLING = 20;
/** Nor is a look at another window this short. */
export const AWAY_WORTH_TELLING = 3;

export const alertsIn = (doc: Y.Doc) => doc.getArray<unknown>('alerts');

export function addAlert(doc: Y.Doc, alert: Alert) {
  alertsIn(doc).push([alert]);
}

const wholeNumber = (n: unknown, max: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 1), max) : undefined);

/** Alerts come straight from other people's browsers, so anything odd is left out. */
export function readAlert(saved: unknown): Alert | undefined {
  if (typeof saved !== 'object' || saved === null) return undefined;
  const { by, kind, lines, seconds } = saved as Record<string, unknown>;
  if (typeof by !== 'string') return undefined;
  if (kind === 'paste') {
    const n = wholeNumber(lines, 100_000);
    return n ? { by, kind, lines: n } : undefined;
  }
  if (kind === 'ai') {
    const { action, question } = saved as Record<string, unknown>;
    if (!CODE_AI_ACTIONS.includes(action as CodeAiAction)) return undefined;
    const asked = typeof question === 'string' && question.trim() ? question.replace(/\s+/g, ' ').trim().slice(0, RECORDED_QUESTION) : undefined;
    return { by, kind, action: action as CodeAiAction, ...(asked && { question: asked }) };
  }
  if (kind === 'away') {
    const n = wholeNumber(seconds, 7 * 24 * 3600);
    return n ? { by, kind, seconds: n } : undefined;
  }
  return undefined;
}

/** The alerts that a change to the shared list added. */
export function addedAlerts(event: Y.YArrayEvent<unknown>): Alert[] {
  return event.changes.delta.flatMap(({ insert }) => (Array.isArray(insert) ? insert : [])).flatMap((saved) => readAlert(saved) ?? []);
}

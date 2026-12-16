import * as Y from 'yjs';

/** A check the host sets: a call, like isPalindrome("level"), and what it should give, like true. */
export type Test = { id: string; call: string; expected: string };

/** How one test went in a run. */
export type TestResult = { call: string; expected: string; actual: string; passed: boolean };

export type OutputLine = { kind: 'log' | 'warn' | 'error'; text: string };

/** One press of Run: what the code printed, whether it broke, and how the visible tests went. */
export type Run = { by: string; output: OutputLine[]; error?: string; results: TestResult[] };

export const MAX_TESTS = 20;
export const MAX_TEST_LENGTH = 500;
const MAX_LINES = 100;
const MAX_LINE = 500;
// Each run is saved next to the code; older ones are dropped
const RUNS_KEPT = 10;

export const testsIn = (doc: Y.Doc) => doc.getArray<unknown>('tests');
export const runsIn = (doc: Y.Doc) => doc.getArray<unknown>('runs');

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined);

/** Tests and runs come straight from other people's browsers, so anything odd is left out. */
export function readTest(saved: unknown): Test | undefined {
  if (typeof saved !== 'object' || saved === null) return undefined;
  const { id, call, expected } = saved as Record<string, unknown>;
  const test = { id: text(id, 40), call: text(call, MAX_TEST_LENGTH)?.trim(), expected: text(expected, MAX_TEST_LENGTH)?.trim() };
  return test.id && test.call && test.expected ? (test as Test) : undefined;
}

export const readTests = (saved: unknown): Test[] => (Array.isArray(saved) ? saved.flatMap((one) => readTest(one) ?? []).slice(0, MAX_TESTS) : []);

export function readRun(saved: unknown): Run | undefined {
  if (typeof saved !== 'object' || saved === null) return undefined;
  const { by, output, error, results } = saved as Record<string, unknown>;
  if (typeof by !== 'string') return undefined;
  const lines = (Array.isArray(output) ? output : []).slice(0, MAX_LINES).flatMap((line): OutputLine[] => {
    const { kind, text: said } = (line ?? {}) as Record<string, unknown>;
    return typeof said === 'string' ? [{ kind: kind === 'warn' || kind === 'error' ? kind : 'log', text: said.slice(0, MAX_LINE) }] : [];
  });
  const checked = (Array.isArray(results) ? results : []).slice(0, MAX_TESTS).flatMap((result): TestResult[] => {
    const { call, expected, actual, passed } = (result ?? {}) as Record<string, unknown>;
    const parts = [text(call, MAX_TEST_LENGTH), text(expected, MAX_TEST_LENGTH), text(actual, MAX_LINE)];
    return parts.every((part) => part !== undefined) ? [{ call: parts[0]!, expected: parts[1]!, actual: parts[2]!, passed: passed === true }] : [];
  });
  return { by, output: lines, results: checked, ...(typeof error === 'string' && { error: error.slice(0, MAX_LINE) }) };
}

export function addRun(doc: Y.Doc, run: Run) {
  const runs = runsIn(doc);
  doc.transact(() => {
    runs.push([readRun(run)]);
    if (runs.length > RUNS_KEPT) runs.delete(0, runs.length - RUNS_KEPT);
  });
}

export function latestRun(doc: Y.Doc): Run | undefined {
  const runs = runsIn(doc);
  return runs.length ? readRun(runs.get(runs.length - 1)) : undefined;
}

/** The runs that a change to the shared list added. */
export function addedRuns(event: Y.YArrayEvent<unknown>): Run[] {
  return event.changes.delta.flatMap(({ insert }) => (Array.isArray(insert) ? insert : [])).flatMap((saved) => readRun(saved) ?? []);
}

/** "3 of 4 tests passed", or what went wrong. Without tests, just that the code ran. */
export function runSummary({ error, results }: Pick<Run, 'error' | 'results'>): string {
  if (error) return 'the code stopped with an error';
  if (results.length === 0) return 'the code ran';
  const passed = results.filter((result) => result.passed).length;
  return passed === results.length ? (results.length === 1 ? '1 test passed' : `all ${results.length} tests passed`) : `${passed} of ${results.length} ${results.length === 1 ? 'test' : 'tests'} passed`;
}

/** For the replay's list of moments. */
export const runText = (name: string, run: Run) => `${name} runs the code: ${runSummary(run)}`;

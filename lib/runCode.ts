import type { OutputLine, Test, TestResult } from './codeRuns';

/** How long code may run before it's stopped, so an endless loop can't hang anyone's page. */
export const TIME_LIMIT = 5000;

export type RunResult = { output: OutputLine[]; error?: string; results: TestResult[] };

/**
 * Runs in a worker inside a sandboxed frame: the code that's run was written by other people, so it gets
 * no cookies, no storage, no network and no way into this page. Tests are evaluated in the code's own scope.
 */
const WORKER = `
const show = (value) => {
  try {
    if (value === undefined) return 'undefined';
    if (typeof value === 'function') return '[function ' + (value.name || 'anonymous') + ']';
    if (typeof value === 'bigint') return value + 'n';
    if (value instanceof Error) return value.name + ': ' + value.message;
    if (value instanceof Map) value = Object.fromEntries(value);
    if (value instanceof Set) value = [...value];
    const json = JSON.stringify(value, (key, part) => typeof part === 'bigint' ? part + 'n' : part === undefined ? null : part);
    return json === undefined ? String(value) : json;
  } catch { return String(value); }
};
const same = (a, b) => {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => same(a[key], b[key]));
};
const output = [];
const say = (kind) => (...parts) => {
  if (output.length < 100) output.push({ kind, text: parts.map((part) => typeof part === 'string' ? part : show(part)).join(' ').slice(0, 500) });
};
console.log = console.info = console.debug = console.table = say('log');
console.warn = say('warn');
console.error = say('error');
const send = postMessage.bind(self);
onmessage = async ({ data: { program, tests } }) => {
  const results = [];
  let error;
  try {
    await (0, eval)(program)(tests, results, show, same);
  } catch (e) {
    error = e instanceof Error ? e.name + ': ' + e.message : 'Error: ' + show(e);
  }
  send({ output, error, results });
};
`;

const FRAME = `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:">
<script>
onmessage = ({ data }) => {
  const worker = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(WORKER)}], { type: 'text/javascript' })));
  worker.onmessage = ({ data }) => parent.postMessage(data, '*');
  worker.onerror = (event) => { event.preventDefault(); parent.postMessage({ output: [], error: event.message || 'Error', results: [] }, '*'); };
  worker.postMessage(data);
};
parent.postMessage('ready', '*');
</script>`;

// The code is put inside one function, so the tests can see what it declares. `__` names keep clear of the code's own.
const program = (code: string) => `(async function (__tests, __results, __show, __same) {
${code}
;for (const [__call, __expected, __callText, __expectedText] of __tests) {
  try {
    const __actual = await eval(__call);
    __results.push({ call: __callText, expected: __expectedText, actual: __show(__actual), passed: __same(__actual, await eval(__expected)) });
  } catch (__error) {
    __results.push({ call: __callText, expected: __expectedText, actual: __error instanceof Error ? __error.name + ': ' + __error.message : String(__error), passed: false });
  }
}
})`;

/** TypeScript becomes JavaScript first. `export` is dropped, since there's no other file to use it. */
async function toJavaScript(code: string, isTypeScript: boolean) {
  const plain = code.replace(/^(\s*)export\s+(default\s+)?(?=(async\s+)?(function|class|const|let|var|interface|type|enum)\b)/gm, '$1');
  if (!isTypeScript) return plain;
  const { transform } = await import('sucrase');
  return transform(plain, { transforms: ['typescript'], disableESTransforms: true }).code;
}

export function failed(error: string, tests: Test[]): RunResult {
  return { output: [], error, results: tests.map(({ call, expected }) => ({ call, expected, actual: 'Not run', passed: false })) };
}

/** Runs the code once, with the tests after it, and says what happened. */
export async function runCode(code: string, isTypeScript: boolean, tests: Test[]): Promise<RunResult> {
  let source: string;
  let checks: string[][];
  try {
    source = program(await toJavaScript(code, isTypeScript));
    checks = await Promise.all(
      tests.map(async ({ call, expected }) => [await toJavaScript(`(${call})`, isTypeScript), await toJavaScript(`(${expected})`, isTypeScript), call, expected]),
    );
  } catch (error) {
    return failed(`SyntaxError: ${error instanceof Error ? error.message : 'the code could not be read'}`, tests);
  }

  const frame = document.createElement('iframe');
  frame.sandbox.add('allow-scripts'); // and nothing else: no same origin, no forms, no pop-ups
  frame.hidden = true;
  frame.title = 'Code runner';
  frame.srcdoc = FRAME;
  return new Promise<RunResult>((resolve) => {
    const finish = (result: RunResult) => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      frame.remove(); // stops the worker too
      resolve(result);
    };
    const timer = setTimeout(() => finish(failed(`Stopped after ${TIME_LIMIT / 1000} seconds. Is there an endless loop?`, tests)), TIME_LIMIT);
    const onMessage = ({ source: from, data }: MessageEvent) => {
      if (from !== frame.contentWindow) return;
      if (data === 'ready') return frame.contentWindow?.postMessage({ program: source, tests: checks }, '*');
      finish(data as RunResult); // checked again with readRun before it's shared
    };
    window.addEventListener('message', onMessage);
    document.body.append(frame);
  });
}

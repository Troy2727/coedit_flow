import { loadedRunner } from './runLoaded';

/**
 * Go is Yaegi, a Go interpreter, built for the browser from go-runner/ (see its README). This page fetches it
 * and hands it to the worker, so the worker itself needs no network at all.
 */
const WORKER = `
let started;
const lines = (text, kind) => text.split('\\n').filter((line, i, all) => line || i < all.length - 1).map((line) => ({ kind, text: line.slice(0, 500) }));
onmessage = async ({ data }) => {
  if (data.setup) {
    try {
      (0, eval)(data.setup.glue);
      const go = new Go();
      const { instance } = await WebAssembly.instantiate(data.setup.wasm, go.importObject);
      go.run(instance); // sets runGo, then waits forever
      postMessage('loaded');
    } catch (error) {
      postMessage({ failed: String(error) });
    }
    return;
  }
  const { code, tests } = data;
  let answer;
  try {
    answer = runGo(code, tests);
  } catch (error) {
    return postMessage({ output: [], error: String(error), results: [] });
  }
  const output = [...lines(answer.stdout, 'log'), ...lines(answer.stderr, 'error')].slice(0, 100);
  postMessage({ output, error: answer.error, results: Array.from(answer.results, (r) => ({ call: r.call, expected: r.expected, actual: String(r.actual).slice(0, 500), passed: r.passed })) });
};
`;

async function files() {
  const [glue, wasm] = await Promise.all([
    fetch('/run/wasm_exec.js').then((response) => (response.ok ? response.text() : Promise.reject(response.status))),
    fetch('/run/go.wasm').then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(response.status))),
  ]);
  return { data: { glue, wasm }, transfer: [wasm] };
}

/** Runs the code once, with the tests after it, and says what happened. */
export const runGo = loadedRunner('Go', WORKER, { csp: '', setup: files });

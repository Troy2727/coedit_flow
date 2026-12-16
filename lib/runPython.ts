import { loadedRunner } from './runLoaded';

/** Python is Pyodide: Python built for the browser. It's about 6 MB, so it's fetched on the first Run and then kept. */
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';

/** Runs the code in a fresh namespace each time, then the tests in that namespace. */
const RUNNER = `
import traceback

def describe(error):
    if isinstance(error, SyntaxError):
        line = error.lineno
    else:
        line = next((frame.lineno for frame in reversed(traceback.extract_tb(error.__traceback__)) if frame.filename == 'solution.py'), None)
    return f"{type(error).__name__}: {error}" + (f" (line {line})" if line else "")

def run(code, tests):
    space = {'__name__': '__main__'}
    try:
        exec(compile(code, 'solution.py', 'exec'), space)
    except BaseException as error:
        return describe(error), []
    results = []
    for call, expected in tests:
        try:
            actual = eval(call, space)
        except BaseException as error:
            results.append([f"{type(error).__name__}: {error}", False])
            continue
        try:
            passed = bool(actual == eval(expected, space))
        except BaseException:
            passed = False
        results.append([repr(actual), passed])
    return None, results

run
`;

/** The one way out of its sandbox is fetching Python itself. */
const WORKER = `
importScripts('${PYODIDE}pyodide.js');
let output = [];
const say = (kind) => (text) => { if (output.length < 100) output.push({ kind, text: String(text).slice(0, 500) }); };
const python = loadPyodide({ indexURL: '${PYODIDE}', stdout: say('log'), stderr: say('error'), stdin: () => undefined })
  .then((py) => py.runPython(${JSON.stringify(RUNNER)}));
python.then(() => postMessage('loaded'), (error) => postMessage({ failed: String(error) }));
onmessage = async ({ data: { code, tests } }) => {
  const run = await python;
  output = [];
  let error, results = [];
  try {
    const answer = run(code, tests);
    [error, results] = answer.toJs();
    answer.destroy();
  } catch (e) {
    error = String(e);
  }
  postMessage({ output, error: error ?? undefined, results: results.map(([actual, passed], i) => ({ call: tests[i][0], expected: tests[i][1], actual: actual.slice(0, 500), passed })) });
};
`;

/** Runs the code once, with the tests after it, and says what happened. */
export const runPython = loadedRunner('Python', WORKER, { csp: `${PYODIDE}; connect-src ${PYODIDE}` });

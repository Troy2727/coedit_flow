import type { Test } from './codeRuns';
import { failed, TIME_LIMIT, type RunResult } from './runCode';

const LOAD_LIMIT = 60_000;

/**
 * Python and Go are big to load, so one copy is kept per page and used for every run, in a worker inside a
 * sandboxed frame, like JavaScript's. A run that goes on too long throws it away, and the next run loads it again.
 * The worker says 'loaded' when it's ready, or { failed }, and answers each run with a RunResult.
 */
export function loadedRunner(name: string, worker: string, { csp, setup }: { csp: string; setup?: () => Promise<{ data: unknown; transfer: Transferable[] }> }) {
  const frameHtml = `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: ${csp}; worker-src blob:">
<script>
const worker = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: 'text/javascript' })));
worker.onmessage = ({ data }) => parent.postMessage(data, '*');
worker.onerror = (event) => { event.preventDefault(); parent.postMessage({ failed: event.message || 'Error' }, '*'); };
onmessage = ({ data }) => worker.postMessage(data, data && data.transfer || []);
parent.postMessage('ready', '*');
</script>`;

  type Loaded = { frame: HTMLIFrameElement; loaded: Promise<void> };
  let current: Loaded | undefined;

  function start(): Loaded {
    const frame = document.createElement('iframe');
    frame.sandbox.add('allow-scripts'); // and nothing else: no same origin, no forms, no pop-ups
    frame.hidden = true;
    frame.title = `${name} runner`;
    frame.srcdoc = frameHtml;
    const loaded = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => done(`${name} didn't load. Check your connection and try again.`), LOAD_LIMIT);
      const onMessage = ({ source, data }: MessageEvent) => {
        if (source !== frame.contentWindow) return;
        if (data === 'ready' && setup) {
          setup().then(({ data: payload, transfer }) => frame.contentWindow?.postMessage({ setup: payload, transfer }, '*', transfer), () => done(`${name} didn't load. Check your connection and try again.`));
        } else if (data === 'loaded') done();
        else if (data?.failed) done(`${name} didn't load: ${data.failed}`);
      };
      function done(problem?: string) {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        if (problem) reject(problem);
        else resolve();
      }
      window.addEventListener('message', onMessage);
    });
    document.body.append(frame);
    return { frame, loaded };
  }

  function stop() {
    current?.frame.remove(); // stops the worker too
    current = undefined;
  }

  /** Runs the code once, with the tests after it, and says what happened. */
  return async function run(code: string, tests: Test[]): Promise<RunResult> {
    current ??= start();
    const { frame, loaded } = current;
    try {
      await loaded;
    } catch (problem) {
      stop();
      return failed(String(problem), tests);
    }
    return new Promise<RunResult>((resolve) => {
      const finish = (result: RunResult) => {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve(result);
      };
      const timer = setTimeout(() => {
        stop();
        finish(failed(`Stopped after ${TIME_LIMIT / 1000} seconds. Is there an endless loop?`, tests));
      }, TIME_LIMIT);
      const onMessage = ({ source, data }: MessageEvent) => {
        if (source !== frame.contentWindow || data === 'loaded' || data === 'ready') return;
        if (data?.failed) stop();
        finish(data?.failed ? failed(data.failed, tests) : (data as RunResult)); // checked again with readRun before it's shared
      };
      window.addEventListener('message', onMessage);
      frame.contentWindow?.postMessage({ code, tests: tests.map(({ call, expected }) => [call, expected]) }, '*');
    });
  };
}

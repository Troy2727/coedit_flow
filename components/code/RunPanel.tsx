'use client';

import { Check, FlaskConical, Loader2, Play, Plus, Trash2, X } from 'lucide-react';
import { nanoid } from 'nanoid';
import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { getHiddenTests, saveHiddenTests } from '@/lib/actions/room.actions';
import type { CodeConnection, CodeState } from '@/lib/codeConnection';
import { addRun, latestRun, MAX_TEST_LENGTH, MAX_TESTS, readRun, readTests, runsIn, runSummary, type Run, type Test, type TestResult, testsIn } from '@/lib/codeRuns';
import { runCode } from '@/lib/runCode';
import { runGo } from '@/lib/runGo';
import { runPython } from '@/lib/runPython';
import { cn } from '@/lib/utils';
import type { Language } from './languages';

/** Follows a shared list: the tests, or the runs. */
function useShared<T>(doc: Y.Doc, list: (doc: Y.Doc) => Y.Array<unknown>, read: (doc: Y.Doc) => T): T {
  const [value, setValue] = useState(() => read(doc));
  useEffect(() => {
    const shared = list(doc);
    const update = () => setValue(read(doc));
    update();
    shared.observe(update);
    return () => shared.unobserve(update);
  }, [doc, list, read]);
  return value;
}

const readShownTests = (doc: Y.Doc) => readTests(testsIn(doc).toArray());

/** Everything Run needs: the tests, the last run everyone sees, and the host's hidden tests. */
export function useRunner(roomId: string, connection: CodeConnection, { me, role, ready }: CodeState, language: Language) {
  const { doc } = connection;
  const tests = useShared(doc, testsIn, readShownTests);
  const latest = useShared(doc, runsIn, latestRun);
  const isHost = role === 'owner';
  const [hidden, setHidden] = useState<Test[]>([]);
  const [hiddenResults, setHiddenResults] = useState<TestResult[]>();
  const [isRunning, setIsRunning] = useState(false);

  // A save made while they were loading wins over what was loaded
  const edited = useRef(false);
  useEffect(() => {
    if (isHost && ready) void getHiddenTests(roomId).then((saved) => saved && !edited.current && setHidden(saved));
  }, [roomId, isHost, ready]);

  async function run() {
    setIsRunning(true);
    const shown = tests;
    const code = doc.getText('code').toString();
    const all = [...shown, ...hidden];
    const result = await (language === 'python' ? runPython(code, all) : language === 'go' ? runGo(code, all) : runCode(code, language === 'typescript', all));
    const checked = readRun({ ...result, by: me });
    setIsRunning(false);
    if (!checked) return;
    // Everyone sees the output and the visible tests. The hidden ones stay with the host.
    addRun(doc, { ...checked, results: checked.results.slice(0, shown.length) });
    setHiddenResults(hidden.length ? checked.results.slice(shown.length) : undefined);
  }

  function saveTests(shown: Test[], secret: Test[]) {
    doc.transact(() => {
      const list = testsIn(doc);
      list.delete(0, list.length);
      list.push(shown);
    });
    edited.current = true;
    setHidden(secret);
    setHiddenResults(undefined);
    return saveHiddenTests(roomId, secret);
  }

  return { tests, latest, hidden, hiddenResults, isHost, isRunning, run, saveTests };
}

type Runner = ReturnType<typeof useRunner>;

export function RunButton({ runner }: { runner: Runner }) {
  return (
    <Button
      onClick={runner.run}
      disabled={runner.isRunning}
      aria-label="Run"
      className="h-8 gap-1.5 rounded-lg bg-green-600 px-3 text-[13px] font-semibold text-white hover:bg-green-500 disabled:opacity-70 [@media(pointer:coarse)]:h-11"
    >
      {runner.isRunning ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-4 fill-current" aria-hidden />}
      {runner.isRunning ? 'Running...' : 'Run'}
    </Button>
  );
}

/** Under the code: what the last run printed, and how each test went. */
export function RunPanel({ runner, nameOf }: { runner: Runner; nameOf: (id: string) => string }) {
  const { latest, tests, hidden, hiddenResults, isHost } = runner;
  const results = latest?.results ?? [];
  return (
    <section aria-label="Output" className="flex max-h-[40%] min-h-[120px] shrink-0 flex-col border-t border-dark-350 bg-dark-200">
      <div className="flex items-center justify-between gap-3 px-4 py-2 sm:pl-5">
        <p role="status" className="min-w-0 truncate text-[13px] text-blue-100">
          <span className="font-semibold text-white">Output</span>
          {latest && <> · {nameOf(latest.by)} ran it: <Summary run={latest} /></>}
        </p>
        {isHost && <TestsEditor tests={tests} hidden={hidden} onSave={runner.saveTests} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 font-code text-[13px] leading-relaxed sm:pl-5">
        {!latest && <p className="font-sans text-blue-100/70">Press Run to run the code. What it prints{tests.length > 0 && ' and how the tests go'} shows here, for everyone.</p>}
        {latest?.output.map((line, i) => (
          <p key={i} className={cn('whitespace-pre-wrap break-words', line.kind === 'error' ? 'text-[#ff9ca2]' : line.kind === 'warn' ? 'text-amber-300' : 'text-white')}>
            {line.text}
          </p>
        ))}
        {latest?.error && <p role="alert" className="whitespace-pre-wrap break-words text-[#ff9ca2]">{latest.error}</p>}
        {tests.length > 0 && (
          <TestList title="Tests" tests={tests} results={latest ? results : undefined} />
        )}
        {isHost && hidden.length > 0 && <TestList title="Hidden tests (only you see these)" tests={hidden} results={hiddenResults} />}
      </div>
    </section>
  );
}

function Summary({ run }: { run: Run }) {
  const passedAll = !run.error && run.results.every((result) => result.passed);
  return <span className={passedAll ? 'text-green-400' : 'text-[#ff9ca2]'}>{runSummary(run)}</span>;
}

/** Passed, Failed or Not run, in words as well as color. */
function Verdict({ result }: { result?: TestResult }) {
  const [label, Icon, look] = !result
    ? (['Not run', null, 'bg-blue-100/10 text-blue-100/70'] as const)
    : result.passed
      ? (['Passed', Check, 'bg-green-400/15 text-green-400'] as const)
      : (['Failed', X, 'bg-[#ff9ca2]/15 text-[#ff9ca2]'] as const);
  return (
    <span className={cn('inline-flex w-[4.75rem] shrink-0 items-center justify-center gap-1 rounded-full py-0.5 font-sans text-[11px] font-semibold', look)}>
      {Icon && <Icon className="size-3" aria-hidden />}
      {label}
    </span>
  );
}

function TestList({ title, tests, results }: { title: string; tests: Test[]; results?: TestResult[] }) {
  return (
    <div className="mt-3">
      <h3 className="mb-1.5 font-sans text-xs font-semibold uppercase tracking-wide text-blue-100/70">{title}</h3>
      <ul className="flex flex-col gap-1">
        {tests.map((test) => {
          // Tests may have changed since the run, so each one finds its own result
          const result = results?.find((one) => one.call === test.call && one.expected === test.expected);
          return (
            <li key={test.id} className="flex items-start gap-2">
              <Verdict result={result} />
              <span className="min-w-0 break-words">
                <span className="text-white">{test.call}</span>
                <span className="text-blue-100/70"> should give </span>
                <span className="text-white">{test.expected}</span>
                {result && !result.passed && <span className="block text-[#ff9ca2]">Got {result.actual}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type Row = Test & { hidden: boolean };

/** The host's list of tests: each one a call and what it should give. Hidden ones only the host sees. */
function TestsEditor({ tests, hidden, onSave }: { tests: Test[]; hidden: Test[]; onSave: (shown: Test[], secret: Test[]) => Promise<boolean | undefined> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState<'editing' | 'saving' | 'failed'>('editing');

  function open(next: boolean) {
    if (next) {
      const all = [...tests.map((test) => ({ ...test, hidden: false })), ...hidden.map((test) => ({ ...test, hidden: true }))];
      setRows(all.length ? all : [{ id: nanoid(10), call: '', expected: '', hidden: false }]);
      setStatus('editing');
    }
    setIsOpen(next);
  }
  const change = (id: string, part: Partial<Row>) => setRows((all) => all.map((row) => (row.id === id ? { ...row, ...part } : row)));

  async function save() {
    const done = rows.filter((row) => row.call.trim() && row.expected.trim());
    const plain = ({ id, call, expected }: Row) => ({ id, call: call.trim(), expected: expected.trim() });
    setStatus('saving');
    const saved = await onSave(done.filter((row) => !row.hidden).map(plain), done.filter((row) => row.hidden).map(plain));
    if (saved) setIsOpen(false);
    else setStatus('failed');
  }

  const field = 'h-9 min-w-0 flex-1 rounded-lg border border-dark-500 bg-dark-100 px-2.5 font-code text-[13px] text-white outline-none placeholder:text-blue-100/40 focus:border-blue-400';
  return (
    <Dialog open={isOpen} onOpenChange={open}>
      <DialogTrigger asChild>
        <Button className="h-8 shrink-0 gap-1.5 rounded-lg bg-dark-350 px-3 text-[13px] font-medium text-blue-100 hover:bg-dark-500 hover:text-white [@media(pointer:coarse)]:h-11">
          <FlaskConical className="size-4" aria-hidden />
          Tests
        </Button>
      </DialogTrigger>
      <DialogContent className="shad-dialog max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tests</DialogTitle>
          <DialogDescription>
            Each test runs after the code. Write a call and what it should give, like <code className="font-code text-white">sum(2, 3)</code> and <code className="font-code text-white">5</code>. Hidden tests run only when you press Run, and only you see them.
          </DialogDescription>
        </DialogHeader>
        <ul className="mt-2 flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
          {rows.map((row, i) => (
            <li key={row.id} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <input aria-label={`Test ${i + 1} call`} placeholder="isPalindrome('level')" value={row.call} maxLength={MAX_TEST_LENGTH} onChange={(e) => change(row.id, { call: e.target.value })} className={field} />
              <span className="text-sm text-blue-100/70">gives</span>
              <input aria-label={`Test ${i + 1} expected`} placeholder="true" value={row.expected} maxLength={MAX_TEST_LENGTH} onChange={(e) => change(row.id, { expected: e.target.value })} className={field} />
              <label className="flex items-center gap-1.5 text-sm text-blue-100">
                <input type="checkbox" checked={row.hidden} onChange={(e) => change(row.id, { hidden: e.target.checked })} className="size-4 accent-blue-500" />
                Hidden
              </label>
              <button type="button" aria-label={`Remove test ${i + 1}`} onClick={() => setRows((all) => all.filter((one) => one.id !== row.id))} className="flex size-9 items-center justify-center rounded-lg text-blue-100 hover:bg-dark-350 hover:text-white">
                <Trash2 className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex items-center justify-between gap-3">
          <Button
            onClick={() => setRows((all) => [...all, { id: nanoid(10), call: '', expected: '', hidden: false }])}
            disabled={rows.length >= MAX_TESTS}
            className="gap-1.5 border border-dark-500 bg-transparent px-3 hover:bg-dark-350"
          >
            <Plus className="size-4" aria-hidden />
            Add test
          </Button>
          <div className="flex items-center gap-3">
            {status === 'failed' && <p role="alert" className="text-sm text-[#ff9ca2]">That didn&apos;t save. Try again.</p>}
            <Button onClick={save} disabled={status === 'saving'} className="gradient-blue px-5">
              {status === 'saving' ? 'Saving...' : 'Save tests'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

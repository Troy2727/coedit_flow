'use client';

import { Loader2, Sparkles } from 'lucide-react';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import * as Y from 'yjs';
import Hint from '@/components/Hint';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { setSessionAi } from '@/lib/actions/room.actions';
import { addAlert } from '@/lib/codeAlerts';
import { type CodeAiAction, codeAiLabels, givesCode, MAX_AI_CODE, MAX_AI_QUESTION, MAX_AI_RUN_OUTPUT, readAiTests } from '@/lib/codeAiOptions';
import type { GetPass } from '@/lib/codeConnection';
import type { Run } from '@/lib/codeRuns';
import type { Language } from './languages';

/** The code the assistant works on: the selection, or the whole file when nothing is selected. */
export type AiTarget = { from: number; to: number; code: string; wholeFile: boolean };

/**
 * Whether the host lets everyone use AI. The room keeps the real setting, which the server checks;
 * this shared copy only tells everyone's screen. While the host is here, their browser puts back
 * the real one if anyone else changes the copy.
 */
export function useAiForEveryone(doc: Y.Doc, isOwner: boolean, canEdit: boolean, saved = false) {
  const settings = doc.getMap('settings');
  const shared = useSyncExternalStore(
    (onChange) => {
      settings.observe(onChange);
      return () => settings.unobserve(onChange);
    },
    () => settings.get('ai') === true,
  );
  const [known, setKnown] = useState(saved);
  useEffect(() => {
    if (isOwner && canEdit && shared !== known) settings.set('ai', known);
  }, [settings, isOwner, canEdit, shared, known]);
  return [isOwner ? known : shared, setKnown] as const;
}

type Props = {
  roomId: string;
  doc: Y.Doc;
  getPass: GetPass;
  me: string;
  isOwner: boolean;
  /** Only the host's: whether everyone may use AI, and how to change it. */
  forEveryone: boolean;
  onForEveryone: (on: boolean) => void;
  language: Language;
  latestRun?: Run;
  getTarget: () => AiTarget;
  /** These return what went wrong, if anything. */
  onApply: (target: AiTarget, code: string, how: 'replace' | 'insert') => string | undefined;
  onSuggest?: (target: AiTarget, code: string) => string | undefined;
  /** Only the host can add tests. */
  onAddTests?: (tests: { call: string; expected: string }[]) => Promise<boolean | undefined>;
  /** Over the whiteboard: it reviews the drawing, and `getTarget` gives the drawing in words. */
  board?: boolean;
};

type State =
  | { step: 'menu' }
  | { step: 'loading'; action: CodeAiAction }
  | { step: 'answer'; action: CodeAiAction; target: AiTarget; text: string }
  | { step: 'error'; message: string };

/** What the last run printed and how its tests went, as the assistant reads it. */
function runText(run: Run): string {
  const lines = run.output.map((line) => (line.kind === 'log' ? line.text : `[${line.kind}] ${line.text}`));
  if (run.error) lines.push(`[error] ${run.error}`);
  for (const { call, expected, actual, passed } of run.results) lines.push(`[test ${passed ? 'passed' : 'failed'}] ${call} should give ${expected}, got ${actual}`);
  return lines.join('\n').slice(0, MAX_AI_RUN_OUTPUT);
}

// The documents' AI panel colors (see components/editor/AiAssistant.tsx)
const panel =
  'rounded-xl border-violet-400/30 bg-dark-200 bg-[radial-gradient(30rem_14rem_at_100%_0%,rgb(139_92_246/0.16),transparent_70%),radial-gradient(24rem_12rem_at_0%_100%,rgb(34_211_238/0.08),transparent_70%)] p-4 text-white shadow-[0_8px_30px_rgb(124_58_237/0.18)]';
const actionButton = 'rounded-lg px-3 py-2 text-left text-[13px] font-medium ring-1 ring-inset transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400';
const violet = 'bg-violet-500/10 text-violet-100 ring-violet-400/25 hover:bg-violet-500/20';
const cyan = 'bg-cyan-500/10 text-cyan-100 ring-cyan-400/25 hover:bg-cyan-500/20';
const emerald = 'bg-emerald-500/10 text-emerald-100 ring-emerald-400/25 hover:bg-emerald-500/20';
const tint = { explain: cyan, fix: emerald, improve: violet, comment: cyan, tests: emerald };
const box = 'bg-violet-500/[0.07] ring-1 ring-inset ring-violet-400/20';
const primary = 'bg-transparent bg-gradient-to-r from-violet-600 to-indigo-600 px-4 shadow-[0_2px_12px_rgb(124_58_237/0.35)] hover:from-violet-500 hover:to-indigo-500';
const secondary = 'bg-transparent px-4 text-violet-100 hover:bg-violet-500/15';
const codeBox = 'max-h-48 overflow-auto whitespace-pre px-2 py-1.5 font-code text-xs leading-5 [font-variant-ligatures:none] [scrollbar-color:#2E3D5B_transparent] [scrollbar-width:thin]';

/**
 * "AI" in the code toolbar: explain, fix, improve, comment or test the code, or ask about it. Code answers are
 * shown before they go in. Over the whiteboard it is "AI review", which reviews the design.
 */
export default function AiAssistant(props: Props) {
  const { roomId, doc, getPass, me, isOwner, forEveryone, language, latestRun, getTarget, board = false } = props;
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ step: 'menu' });
  const [question, setQuestion] = useState('');
  const [target, setTarget] = useState<AiTarget>();
  const [switching, setSwitching] = useState(false);
  const request = useRef<AbortController>(undefined);
  const gradientId = useId();

  function toggle(next: boolean) {
    setOpen(next);
    request.current?.abort();
    setState({ step: 'menu' });
    if (next) setTarget(getTarget());
  }

  async function run(action: CodeAiAction, asked = action === 'ask' ? question : undefined) {
    if (!target) return;
    const controller = new AbortController();
    request.current = controller;
    setState({ step: 'loading', action });
    const fail = (message: string) => !controller.signal.aborted && setState({ step: 'error', message });
    try {
      // The same pass that opens the live connection says who we are
      const pass = await getPass();
      if (pass === 'refused') return fail('You do not have access to this session any more.');
      const response = await fetch(`/api/code-sessions/${roomId}/ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pass.pass}` },
        body: JSON.stringify({
          action,
          language,
          code: target.code,
          wholeFile: target.wholeFile,
          question: asked,
          runOutput: latestRun && (action === 'fix' || action === 'explain' || action === 'ask') ? runText(latestRun) : undefined,
        }),
        signal: controller.signal,
      });
      const text = await response.text();
      if (controller.signal.aborted) return;
      if (!response.ok) return fail(text.trim() || 'The AI assistant is not available right now. Try again later.');
      // Saved next to the code, so the host sees it now and the replay keeps it
      addAlert(doc, { by: me, kind: 'ai', action, ...(asked && { question: asked }) });
      setState({ step: 'answer', action, target, text });
    } catch {
      fail('Could not reach the AI assistant. Check your connection and try again.');
    }
  }

  function close() {
    toggle(false);
    if (state.step === 'answer' && (state.action === 'ask' || state.action === 'design')) setQuestion('');
  }

  function finish(problem: string | undefined) {
    if (problem) return setState({ step: 'error', message: problem });
    close();
  }

  async function changeForEveryone(on: boolean) {
    setSwitching(true);
    const done = await setSessionAi(roomId, on);
    setSwitching(false);
    if (done) props.onForEveryone(on);
    else toast("That didn't save. Try again.");
  }

  const tooLong = (target?.code.length ?? 0) > MAX_AI_CODE;
  const lines = target ? target.code.split('\n').length : 0;

  return (
    <Popover open={open} onOpenChange={toggle}>
      <Hint label={board ? 'AI design review' : 'AI assistant'}>
        <PopoverTrigger
          aria-label={board ? 'AI design review' : 'AI assistant'}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm transition-[filter] hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 [@media(pointer:coarse)]:h-11"
        >
          {/* The same colored sparkles and label as the documents' AI button */}
          <svg width="0" height="0" className="absolute" aria-hidden>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#a78bfa" />
              <stop offset="50%" stopColor="#f0abfc" />
              <stop offset="100%" stopColor="#67e8f9" />
            </linearGradient>
          </svg>
          <Sparkles className="size-5" stroke={`url(#${gradientId})`} aria-hidden />
          <span className="bg-gradient-to-br from-violet-400 via-fuchsia-300 to-cyan-300 bg-clip-text font-medium text-transparent max-[860px]:hidden">{board ? 'AI review' : 'AI'}</span>
        </PopoverTrigger>
      </Hint>
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label={board ? 'AI design review' : 'AI assistant'}
        className={`${panel} flex max-h-[min(640px,80dvh)] w-[min(520px,calc(100vw-32px))] flex-col gap-3 overflow-y-auto`}
        // Keep the code's selection in view instead of jumping into the panel
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        {isOwner && (
          <label className="flex items-center justify-between gap-3 border-b border-violet-400/20 pb-3 text-[13px] [&_button[data-state=checked]]:bg-violet-600">
            <span>
              <span className="block font-medium">AI for everyone in this session</span>
              <span className="text-violet-200/80">{forEveryone ? 'Guests can use AI too. Each use is recorded.' : 'Only you can use AI.'}</span>
            </span>
            <Switch aria-label="AI for everyone in this session" checked={forEveryone} onCheckedChange={changeForEveryone} disabled={switching} />
          </label>
        )}

        {!target?.code.trim() ? (
          <p className="text-[13px] text-violet-100">
            {board ? 'Draw something first, with a name in each shape. Then ask for a review.' : 'Write some code first, then ask the assistant about it.'}
          </p>
        ) : tooLong ? (
          <p role="alert" className="text-[13px] text-red-400">
            {board ? 'That design is too big to review.' : `That is too much code. Select at most ${MAX_AI_CODE.toLocaleString('en-US')} characters at a time.`}
          </p>
        ) : state.step === 'menu' ? (
          <>
            {board ? (
              <>
                <p className="text-[13px] text-violet-100">Reads the names in your shapes and what the arrows connect. Nothing on the board changes.</p>
                <button type="button" className={`${actionButton} ${violet}`} onClick={() => run('design')}>
                  {codeAiLabels.design}
                </button>
              </>
            ) : (
              <>
                <p className="text-[13px] text-violet-100">
                  {target.wholeFile ? 'Nothing is selected, so the assistant works on the whole file' : `Works on the selected code (${lines} ${lines === 1 ? 'line' : 'lines'})`}.
                  {' '}Code answers are shown before they change anything.
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(['explain', 'fix', 'improve', 'comment', 'tests'] as const).map((action) => (
                    <button key={action} type="button" className={`${actionButton} ${tint[action]}`} onClick={() => run(action)}>
                      {codeAiLabels[action]}
                    </button>
                  ))}
                </div>
              </>
            )}
            <form
              className="flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (question.trim()) void run(board ? 'design' : 'ask', question);
              }}
            >
              <label htmlFor={board ? 'ai-design-question' : 'ai-question'} className="text-[13px] font-medium">{board ? 'Ask about this design' : 'Ask about this code'}</label>
              <div className="flex gap-2">
                <input
                  id={board ? 'ai-design-question' : 'ai-question'}
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  maxLength={MAX_AI_QUESTION}
                  placeholder={board ? 'Where will it break first?' : 'Why is this slow?'}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-violet-400/25 bg-violet-500/[0.07] px-3 text-[13px] text-white outline-none placeholder:text-violet-200/50 focus:border-violet-400 [@media(pointer:coarse)]:text-base"
                />
                <Button type="submit" disabled={!question.trim()} className={`h-9 ${primary}`}>Ask</Button>
              </div>
            </form>
            <p className="text-xs text-violet-200/80">Everyone in the session is told when you use AI, and the replay shows it.</p>
          </>
        ) : state.step === 'loading' ? (
          <p role="status" className="flex items-center gap-2 text-[13px] text-violet-100">
            <Loader2 className="size-4 animate-spin text-violet-300" aria-hidden />
            Working on it: {codeAiLabels[state.action]}...
          </p>
        ) : state.step === 'error' ? (
          <>
            <p role="alert" className="text-[13px] text-red-400">{state.message}</p>
            <Button onClick={() => setState({ step: 'menu' })} className={`${secondary} self-end`}>Back</Button>
          </>
        ) : (
          <Answer {...props} answer={state} onDone={finish} onClose={close} />
        )}
      </PopoverContent>
    </Popover>
  );
}

function Answer({ answer: { action, target, text }, isOwner, onApply, onSuggest, onAddTests, onDone, onClose }: Props & {
  answer: Extract<State, { step: 'answer' }>;
  onDone: (problem: string | undefined) => void;
  onClose: () => void;
}) {
  const [adding, setAdding] = useState(false);

  if (givesCode(action)) {
    return (
      <>
        <div role="region" aria-label="AI result" className={`flex flex-col gap-2 rounded-lg p-2 ${box}`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-200/80">Before</p>
          <del className={`${codeBox} block bg-red-500/15 text-red-300 no-underline`}>{target.code}</del>
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-200/80">After</p>
          <ins aria-label="New code" className={`${codeBox} block bg-green-500/15 text-green-300 no-underline`}>{text}</ins>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose} className={secondary}>Discard</Button>
          {!isOwner && onSuggest && <Button onClick={() => onDone(onSuggest(target, text))} className={secondary}>Suggest</Button>}
          <Button onClick={() => onDone(onApply(target, text, 'insert'))} className={secondary}>Insert below</Button>
          <Button onClick={() => onDone(onApply(target, text, 'replace'))} className={primary}>Replace</Button>
        </div>
      </>
    );
  }

  if (action === 'tests') {
    const tests = readAiTests(text);
    return (
      <>
        <div role="region" aria-label="AI result" className={`rounded-lg p-3 font-code text-[13px] ${box}`}>
          {tests.length ? (
            <ul className="flex flex-col gap-1">
              {tests.map(({ call, expected }, i) => (
                <li key={i} className="break-words">
                  <span className="text-white">{call}</span>
                  <span className="font-sans text-violet-200/80"> should give </span>
                  <span className="text-white">{expected}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="whitespace-pre-wrap font-sans">{text}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!onAddTests && tests.length > 0 && <p className="mr-auto text-xs text-violet-200/80">Only the host can add tests.</p>}
          <Button onClick={onClose} className={secondary}>Discard</Button>
          {onAddTests && tests.length > 0 && (
            <Button
              disabled={adding}
              onClick={async () => {
                setAdding(true);
                const saved = await onAddTests(tests);
                setAdding(false);
                onDone(saved ? undefined : "The tests didn't save. Try again.");
              }}
              className={primary}
            >
              {adding ? 'Adding...' : 'Add as tests'}
            </Button>
          )}
        </div>
      </>
    );
  }

  // Explain and Ask: an answer to read. Nothing goes into the code.
  return (
    <>
      <div role="region" aria-label="AI answer" className={`max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg p-3 text-[13px] leading-relaxed ${box}`}>
        {text}
      </div>
      <Button onClick={onClose} className={`${secondary} self-end`}>Close</Button>
    </>
  );
}

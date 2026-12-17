'use client';

import { useEffect, useRef, useState } from 'react';
import { savePreview } from '@/lib/actions/room.actions';
import { passRequester, type Watcher } from '@/lib/codeConnection';
import { previewOfReplay, readTimeline } from '@/lib/preview';
import type { Replay } from '@/lib/replay';
import { brightColors, cn } from '@/lib/utils';

const LINES = 6;
const IDLE = Array.from({ length: 34 }, () => ({ color: '', level: 0 }));

const WORDS =
  'and|as|async|await|break|case|class|const|continue|def|elif|else|export|False|false|for|from|func|function|go|if|import|in|interface|let|map|new|nil|None|not|null|or|package|pass|range|return|struct|switch|this|True|true|type|undefined|var|while|with';
const TOKENS = new RegExp(`(//.*|# .*)|("[^"]*"?|'[^']*'?|\`[^\`]*\`?)|\\b(${WORDS})\\b|\\b(\\d+)\\b`, 'g');
const COLORS = ['text-blue-100/60', 'text-emerald-300', 'text-[#8ab0ff]', 'text-[#f5a3c0]'];

/** One line of code in color. Close enough for a small picture, without loading the editor. */
function Line({ code }: { code: string }) {
  const parts = [];
  let end = 0;
  for (const match of Array.from(code.matchAll(TOKENS))) {
    const at = match.index ?? 0;
    parts.push(code.slice(end, at), <span key={at} className={COLORS[match.slice(1).findIndex(Boolean)]}>{match[0]}</span>);
    end = at + match[0].length;
  }
  return <span className="block">{parts}{code.slice(end) || ' '}</span>;
}

/** Loads one recording at a time, so a page full of sessions doesn't ask for all of them at once. */
let queue: Promise<unknown> = Promise.resolve();
function loadRecording(roomId: string, watcher?: Watcher): Promise<Replay | 'refused'> {
  const loading = queue.then(async () => {
    const { loadReplay } = await import('@/lib/replay');
    // The host only matters for names and colors
    return loadReplay(roomId, passRequester(roomId, watcher), { id: '', name: '', color: brightColors[0] });
  });
  queue = loading.catch(() => undefined);
  return loading;
}

type Props = {
  roomId: string;
  /** It's over, so a saved preview stays right. */
  ended?: boolean;
  /** For a session of someone else, shown with its replay link. */
  watcher?: Watcher;
  code?: string;
  timeline?: string;
  /** Who typed, as saved (see lib/preview.ts). */
  people?: string;
  /** Types the code again, as it was written. */
  isPlaying: boolean;
};

/** The top of a code session's card: its first lines, and who was typing when. */
export default function CodePreview({ roomId, ended, watcher, code = '', timeline = '', people = '', isPlaying }: Props) {
  const [saved, setSaved] = useState({ preview: code, timeline });
  const box = useRef<HTMLSpanElement>(null);
  const [playing, setPlaying] = useState<{ code: string; progress: number }>();
  const recording = useRef<Replay>(undefined);

  // Nothing is saved yet, or people may have typed since: make the picture once the card is on the screen.
  // Sessions that ended before cards showed who typed are not loaded again for it: on a page full of them,
  // those loads slowed the sync server enough that live sessions could not connect. Their replay saves it instead.
  useEffect(() => {
    if (ended && timeline) return;
    let isGone = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      loadRecording(roomId, watcher)
        .then((replay) => {
          if (isGone || replay === 'refused' || replay.people.length === 0) return;
          if (ended) recording.current = replay;
          const now = previewOfReplay(replay);
          setSaved(now);
          if (!watcher && (now.preview !== code || now.timeline !== timeline || now.people !== people)) {
            void savePreview(roomId, now.preview, now.timeline, now.people);
          }
        })
        .catch(() => undefined); // the card stays as it was
    });
    if (box.current) observer.observe(box.current);
    return () => {
      isGone = true;
      observer.disconnect();
    };
  }, [roomId, ended, watcher, code, timeline, people]);

  useEffect(() => {
    if (!isPlaying) return;
    let isOver = false;
    let next = 0;

    async function play() {
      const { placeOf } = await import('@/lib/replay');
      if (!recording.current) {
        const loaded = await loadRecording(roomId, watcher);
        if (loaded === 'refused') return;
        recording.current = loaded;
      }
      const { frames, shortTimes } = recording.current;
      if (isOver || frames.length < 2) return;

      const frameTimes = shortTimes.slice(0, frames.length);
      const last = frameTimes[frameTimes.length - 1];
      const length = Math.min(Math.max(last, 2500), 6000);
      const start = performance.now();
      let shown = '';

      const draw = (now: number) => {
        const progress = Math.min((now - start) / length, 1);
        const index = placeOf(frameTimes, progress * last);
        const key = `${index} ${Math.floor(progress * 34)}`;
        if (key !== shown) {
          shown = key;
          const { code: text, cursors, person } = frames[index];
          const line = text.lineAt(Math.min(Math.max(cursors[person] ?? 0, 0), text.length)).number;
          const top = Math.max(1, line - LINES + 1);
          const lines = [];
          for (let i = top; i < top + LINES && i <= text.lines; i++) lines.push(text.line(i).text);
          setPlaying({ code: lines.join('\n'), progress });
        }
        if (progress < 1) next = requestAnimationFrame(draw);
      };
      next = requestAnimationFrame(draw);
    }

    // Passing over a card on the way to another one doesn't load anything
    const wait = setTimeout(() => void play().catch(() => undefined), 200);
    return () => {
      isOver = true;
      clearTimeout(wait);
      cancelAnimationFrame(next);
      setPlaying(undefined);
    };
  }, [isPlaying, roomId, watcher]);

  // No code saved and none being replayed: show a hint instead of blank lines
  const isEmpty = !playing && !saved.preview.trim();
  const columns = saved.timeline && !isEmpty ? readTimeline(saved.timeline) : IDLE;
  const lines = (playing?.code ?? saved.preview).split('\n').slice(0, LINES);

  return (
    <>
      <span ref={box} className="block flex-1 overflow-hidden whitespace-pre px-4 pt-3 font-code text-[11.5px] leading-[1.55] sm:px-5 sm:pt-5 sm:text-[12.5px] sm:leading-[1.65]">
        {isEmpty ? (
          <span className="block text-blue-100/35">
            <span className="block">{'// Nothing typed yet'}</span>
            <span className="block">
              {'// Open the session to start coding'}
              <span className="ml-1 inline-block h-[1.1em] w-[0.5em] translate-y-[0.15em] animate-pulse bg-blue-100/35 motion-reduce:animate-none" />
            </span>
          </span>
        ) : (
          lines.map((line, index) => <Line key={index} code={line} />)
        )}
      </span>
      <span className="flex h-8 shrink-0 items-center gap-[3px] bg-dark-100/40 px-4 sm:h-11 sm:px-5" data-timeline>
        {columns.map(({ color, level }, index) => (
          <span
            key={index}
            className={cn('flex-1 rounded-full', playing && index / columns.length > playing.progress && 'opacity-25')}
            style={{ height: level ? `${18 + level * 5}%` : 3, background: level ? color : 'rgb(180 198 238 / 0.25)' }}
          />
        ))}
      </span>
    </>
  );
}

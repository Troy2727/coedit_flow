'use client';

import { memo, useEffect, useRef } from 'react';
import Avatar from '@/components/Avatar';
import Hint from '@/components/Hint';
import { asClock, countByAuthor, type Moment, type Replay } from '@/lib/replay';
import { cn } from '@/lib/utils';

/** Who wrote how much of the code on screen. Pick someone to see only their work. */
export const People = memo(function People({ replay: { people, frames }, index, solo, onSolo }: {
  replay: Replay;
  index: number;
  solo: number | null;
  onSolo: (person: number | null) => void;
}) {
  const letters = countByAuthor(frames[index].authors.toString(), people);
  const all = letters.reduce((sum, n) => sum + n, 0);

  return (
    <ul aria-label="People" className="flex gap-1.5 min-[861px]:flex-col min-[861px]:gap-0.5">
      {people.map(({ name, color, light, photo }, i) => {
        const share = all ? letters[i] / all : 0;
        return (
          <li key={i} className="shrink-0">
            <Hint label={solo === i ? "Show everyone's work" : `Show only ${name}'s work`}>
              <button
                type="button"
                aria-pressed={solo === i}
                onClick={() => onSolo(solo === i ? null : i)}
                className={cn(
                  'flex h-10 w-full items-center gap-2 rounded-full bg-dark-200 pl-1.5 pr-3 text-left text-sm transition hover:bg-dark-350 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-400 aria-pressed:bg-dark-350 [@media(pointer:coarse)]:h-11',
                  'min-[861px]:grid min-[861px]:h-auto min-[861px]:grid-cols-[auto_1fr_auto] min-[861px]:gap-x-3 min-[861px]:gap-y-1 min-[861px]:rounded-lg min-[861px]:bg-transparent min-[861px]:px-2.5 min-[861px]:py-2',
                  solo !== null && solo !== i && 'opacity-50',
                )}
              >
                <Avatar color={color} ring={light} photo={photo} className="size-7 min-[861px]:row-span-2 min-[861px]:size-9" />
                <span className="max-w-40 truncate font-medium text-white min-[861px]:max-w-none">{name}</span>
                <span className="text-[13px] tabular-nums text-blue-100">
                  {Math.round(share * 100)}%<span className="max-[860px]:sr-only"> of code</span>
                </span>
                <span className="col-span-2 col-start-2 hidden h-1 overflow-hidden rounded-full bg-dark-400 min-[861px]:block">
                  <span
                    className="block h-full origin-left rounded-full transition-transform duration-200 ease-out"
                    style={{ backgroundColor: light, transform: `scaleX(${share})` }}
                  />
                </span>
              </button>
            </Hint>
          </li>
        );
      })}
    </ul>
  );
});

/** What happened when. The latest moment stays in view while the replay plays. */
export const Moments = memo(function Moments({ moments, current, playing, onJump }: {
  moments: Moment[];
  /** Its place in the list, or -1 before the first one. */
  current: number;
  playing: boolean;
  onJump: (time: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (playing) list.current?.children[current]?.scrollIntoView({ block: 'nearest' });
  }, [current, playing]);

  return (
    <ol ref={list} aria-label="Moments">
      {moments.map(({ at, text }, i) => (
        <li key={i}>
          <button
            type="button"
            aria-current={i === current}
            onClick={() => onJump(at)}
            className="group grid w-full grid-cols-[46px_1fr] gap-2 rounded-lg px-2.5 py-[7px] text-left text-sm text-blue-100 transition-colors hover:bg-dark-200 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-400 aria-[current=true]:bg-dark-350 aria-[current=true]:text-white"
          >
            <span className="tabular-nums text-[#8598bf] group-aria-[current=true]:text-[#ffb547]">{asClock(at)}</span>
            <span className="[overflow-wrap:anywhere]">{text}</span>
          </button>
        </li>
      ))}
    </ol>
  );
});

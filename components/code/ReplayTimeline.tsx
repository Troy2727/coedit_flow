'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { asClock, placeOf, type Replay, translate } from '@/lib/replay';
import { cn } from '@/lib/utils';

type Props = {
  replay: Replay;
  time: number;
  skipQuiet: boolean;
  solo: number | null;
  dragging: boolean;
  onDrag: (dragging: boolean) => void;
  onJump: (time: number) => void;
};

/** The whole session in one picture: when people typed, and how much. Drag it to go through the replay. */
export default function ReplayTimeline({ replay, time, skipQuiet, solo, dragging, onDrag, onJump }: Props) {
  const { times, shortTimes, moments } = replay;
  const end = times[times.length - 1];
  const track = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [hint, setHint] = useState<{ x: number; text: string }>();
  const squeezed = useEased(skipQuiet ? 1 : 0);

  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => setWidth(contentRect.width));
    observer.observe(track.current!);
    return () => observer.disconnect();
  }, []);

  // Where each frame is, in pixels. Quiet time takes less room while it is skipped.
  const places = useMemo(() => {
    const shortEnd = shortTimes[shortTimes.length - 1];
    return times.map((at, i) => width * ((1 - squeezed) * (at / end) + squeezed * (shortTimes[i] / shortEnd)));
  }, [times, shortTimes, end, width, squeezed]);

  useEffect(() => {
    if (width) drawBars(canvas.current!, replay, places, solo);
  }, [replay, places, width, solo]);

  const marks = useMemo(() => {
    let last = -Infinity;
    return moments.flatMap((moment) => {
      if (!moment.color) return [];
      // At its moment, but a fingertip away from the mark before it. If there's no room, the list still has it.
      const wanted = Math.min(Math.max(translate(times, places, moment.at), 5), width - 5);
      const x = Math.max(wanted, last + 24);
      if (x > wanted + 72 || x > width - 5) return [];
      last = x;
      return [{ moment, x }];
    });
  }, [moments, times, places, width]);

  function timeAt({ clientX }: React.PointerEvent) {
    const x = Math.min(Math.max(clientX - track.current!.getBoundingClientRect().left, 0), width);
    return translate(places, times, x);
  }

  function explain(at: number) {
    const who = whoTyped(replay, at);
    setHint({ x: translate(times, places, at), text: who ? `${asClock(at)}  ${who}` : asClock(at) });
  }

  const x = translate(times, places, time);
  return (
    <div className="relative h-24 min-[861px]:h-[116px] [@media(max-height:500px)]:!h-16">
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Replay position"
        aria-valuemin={0}
        aria-valuemax={Math.round(end / 1000)}
        aria-valuenow={Math.round(time / 1000)}
        aria-valuetext={`${asClock(time)} of ${asClock(end)}`}
        onPointerDown={(event) => {
          if (event.button) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          onDrag(true);
          onJump(timeAt(event));
          explain(timeAt(event));
        }}
        onPointerMove={(event) => {
          if (dragging) onJump(timeAt(event));
          explain(timeAt(event));
        }}
        onLostPointerCapture={({ pointerType }) => {
          onDrag(false);
          if (pointerType !== 'mouse') setHint(undefined);
        }}
        onPointerLeave={() => setHint(undefined)}
        className="absolute inset-0 cursor-pointer touch-pan-y rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-400"
      >
        <div className="absolute inset-x-0 bottom-0 top-[26px] overflow-hidden">
          <canvas ref={canvas} className="size-full" />
          <div className="absolute inset-0 bg-dark-100/[.64]" style={{ transform: `translateX(${x}px)` }} />
        </div>
        <div
          className="absolute -left-px bottom-0 top-5 w-0.5 bg-white before:absolute before:-left-1.5 before:-top-1 before:size-3.5 before:rounded-full before:bg-white"
          style={{ transform: `translateX(${x}px)` }}
        />
      </div>

      {marks.map(({ moment, x }) => (
        <button
          key={moment.at + moment.text}
          type="button"
          aria-label={`${moment.text}, ${asClock(moment.at)}`}
          onClick={() => onJump(moment.at)}
          onPointerEnter={() => setHint({ x, text: moment.text })}
          onPointerLeave={() => setHint(undefined)}
          className="group absolute top-0 grid h-[26px] w-6 -translate-x-1/2 place-items-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
          style={{ left: x }}
        >
          <span
            className={cn('size-2.5 transition-transform group-hover:scale-150', moment.isBlock ? 'rotate-45 rounded-sm' : 'rounded-full')}
            style={{ backgroundColor: moment.color }}
          />
        </button>
      ))}

      {hint && (
        <div
          aria-hidden
          className="pointer-events-none absolute bottom-[calc(100%-18px)] left-0 z-10 whitespace-pre rounded-[7px] bg-slate-50 px-2.5 py-[5px] text-[13px] font-medium text-dark-100"
          style={{ transform: `translateX(clamp(0px, ${hint.x}px - 50%, ${width}px - 100%))` }}
        >
          {hint.text}
        </div>
      )}
    </div>
  );
}

/** Moves to a new value over half a second, instead of at once. */
function useEased(goal: number): number {
  const [value, setValue] = useState(goal);
  const current = useRef(goal);
  useEffect(() => {
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let before = performance.now();
    let next = requestAnimationFrame(function move(now) {
      const step = isCalm ? 1 : Math.max(0, now - before) / 500;
      before = now;
      current.current = goal > current.current ? Math.min(goal, current.current + step) : Math.max(goal, current.current - step);
      setValue(current.current);
      if (current.current !== goal) next = requestAnimationFrame(move);
    });
    return () => cancelAnimationFrame(next);
  }, [goal]);
  return value;
}

/** Who typed around this time, as text. */
function whoTyped({ frames, times, people }: Replay, time: number): string {
  const around = frames.slice(placeOf(times, time - 2500) + 1, placeOf(times, time + 2500) + 1);
  const names = people.filter((_, i) => around.some(({ person }) => person === i)).map(({ name }) => name);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join();
}

/** Bars that are taller where more was typed, split by who typed it. A thin line means nobody did. */
function drawBars(canvas: HTMLCanvasElement, { people, frames }: Replay, places: number[], solo: number | null) {
  const { clientWidth: width, clientHeight: height } = canvas;
  const sharpness = window.devicePixelRatio;
  canvas.width = width * sharpness;
  canvas.height = height * sharpness;
  const brush = canvas.getContext('2d')!;
  brush.scale(sharpness, sharpness);

  const step = width < 600 ? 4 : 5;
  const thick = step - 2;
  const count = Math.floor(width / step);
  const typed = people.map(() => new Array<number>(count).fill(0));
  for (let i = 1; i < frames.length; i++) {
    const bar = Math.min(Math.floor(places[i] / step), count - 1);
    typed[frames[i].person][bar] += Math.min(frames[i].size || Number(frames[i].drew), 6); // or one big block would make all typing look tiny
  }
  // Each bar takes a little from its neighbors, so that it looks like one flow
  const smooth = typed.map((bars) => bars.map((n, i) => n / 2 + (bars[i - 1] ?? 0) / 4 + (bars[i + 1] ?? 0) / 4));
  const totals = smooth[0].map((_, i) => smooth.reduce((sum, bars) => sum + bars[i], 0));
  const most = Math.max(1, ...totals);

  totals.forEach((total, i) => {
    const x = i * step + 1;
    if (total === 0) {
      brush.fillStyle = '#54688F';
      return brush.fillRect(x, height / 2 - 1, thick, 2);
    }
    const tall = Math.max(3, (total / most) ** 0.7 * (height - 6));
    let y = (height - tall) / 2;
    brush.save();
    brush.beginPath();
    brush.roundRect(x, y, thick, tall, thick / 2);
    brush.clip();
    smooth.forEach((bars, person) => {
      const part = (bars[i] / total) * tall;
      brush.globalAlpha = solo === null || solo === person ? 1 : 0.2;
      brush.fillStyle = people[person].light;
      brush.fillRect(x, y, thick, part);
      y += part;
    });
    brush.restore();
  });
}

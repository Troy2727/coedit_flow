'use client';

import NumberFlow, { NumberFlowGroup } from '@number-flow/react';
import { Pause, Play, Redo2, Undo2 } from 'lucide-react';
import Hint from '@/components/Hint';
import { Segmented } from '@/components/ui/segmented';
import { Switch } from '@/components/ui/switch';
import { asClock, clockParts } from '@/lib/replay';

const speeds = [1, 2, 4, 8].map((value) => ({ value, label: `${value}×` }));

type Props = {
  time: number;
  end: number;
  playing: boolean;
  onPlay: () => void;
  onStep: (edits: number) => void;
  skipQuiet: boolean;
  onSkipQuiet: (skip: boolean) => void;
  speed: number;
  onSpeed: (speed: number) => void;
};

/** Everything under the timeline: play, step, the clock, and how fast it goes. */
export default function ReplayControls({ time, end, playing, onPlay, onStep, skipQuiet, onSkipQuiet, speed, onSpeed }: Props) {
  const round =
    'grid place-items-center rounded-full transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 enabled:active:scale-95 disabled:opacity-40';
  const small = `${round} size-11 text-blue-100 enabled:hover:bg-dark-350 enabled:hover:text-white`;

  return (
    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 max-[860px]:gap-x-3 [@media(max-height:500px)]:mt-1 [@media(max-height:500px)]:flex-nowrap">
      <div className="flex items-center gap-2 max-[400px]:gap-1">
        <Hint label="Back 5 edits (Shift+←)">
          <button type="button" aria-label="Back 5 edits" onClick={() => onStep(-5)} disabled={time <= 0} className={small}>
            <Undo2 className="size-6" aria-hidden />
          </button>
        </Hint>
        <Hint label={playing ? 'Pause (Space)' : 'Play (Space)'}>
          <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={onPlay} className={`${round} size-[52px] bg-blue-500 text-white hover:bg-blue-400 [@media(max-height:500px)]:size-11`}>
            {playing ? <Pause className="size-6 fill-current" aria-hidden /> : <Play className="ml-0.5 size-6 fill-current" aria-hidden />}
          </button>
        </Hint>
        <Hint label="Forward 5 edits (Shift+→)">
          <button type="button" aria-label="Forward 5 edits" onClick={() => onStep(5)} disabled={time >= end} className={small}>
            <Redo2 className="size-6" aria-hidden />
          </button>
        </Hint>
      </div>

      <Clock time={time} end={end} />

      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 whitespace-nowrap text-sm font-medium text-blue-100 min-[861px]:ml-auto">
        <Switch checked={skipQuiet} onCheckedChange={onSkipQuiet} />
        <span>Skip quiet<span className="max-[480px]:sr-only"> time</span></span>
      </label>
      <Segmented label="Speed" options={speeds} value={speed} onChange={onSpeed} className="min-w-[42px] px-1 max-[400px]:min-w-9" />
    </div>
  );
}

function Clock({ time, end }: { time: number; end: number }) {
  const [hours, minutes, seconds] = clockParts(time);
  const isLong = end >= 3_600_000;
  const two = { minimumIntegerDigits: 2 };
  return (
    <p role="timer" aria-label={`${asClock(time)} of ${asClock(end)}`} className="whitespace-nowrap text-sm tabular-nums text-[#8598bf]">
      <span aria-hidden>
        <NumberFlowGroup>
          <span className="mr-1.5 inline-flex items-baseline text-xl font-semibold tracking-[-0.01em] text-white">
            {isLong && <><NumberFlow value={hours} />:</>}
            <NumberFlow value={minutes} format={isLong ? two : undefined} />:
            <NumberFlow value={seconds} format={two} digits={{ 1: { max: 5 } }} />
          </span>
        </NumberFlowGroup>
        / {asClock(end)}
      </span>
    </p>
  );
}

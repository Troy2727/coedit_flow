'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Segmented } from '@/components/ui/segmented';
import { placeOf, type Replay, translate } from '@/lib/replay';
import { asLanguage, languages } from './languages';
import ReplayCode from './ReplayCode';
import ReplayControls from './ReplayControls';
import { Moments, People } from './ReplaySidebar';
import ReplayTimeline from './ReplayTimeline';
import { useKeys } from './useKeys';

// Excalidraw is large and needs a browser, so it only loads for sessions that used it
const ReplayBoard = dynamic(() => import('./ReplayBoard'), { ssr: false });

/** Plays a session back: the code, who wrote it, and a timeline to move through it. Three parts of the page's grid. */
export default function ReplayPlayer({ replay, startsPlaying }: { replay: Replay; startsPlaying: boolean }) {
  const { frames, times, shortTimes, stops, moments } = replay;
  const end = times[times.length - 1];
  const [time, setTime] = useState(startsPlaying ? 0 : end);
  const [playing, setPlaying] = useState(startsPlaying);
  const [dragging, setDragging] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [skipQuiet, setSkipQuiet] = useState(true);
  const [byAuthor, setByAuthor] = useState(false);
  const [solo, setSolo] = useState<number | null>(null);
  const [following, setFollowing] = useState(true);
  // Code or whiteboard: whichever was being worked on, until the viewer picks one
  const [picked, setPicked] = useState<'code' | 'board'>();
  const hasBoard = useMemo(() => frames.some((frame) => frame.drew), [frames]);

  const index = Math.min(placeOf(times, time), frames.length - 1);
  const momentTimes = useMemo(() => moments.map(({ at }) => at), [moments]);
  const moment = time < momentTimes[0] ? -1 : placeOf(momentTimes, time);
  const view = picked ?? (frames[index].drew ? 'board' : 'code');

  useEffect(() => {
    if (!playing || dragging) return;
    let before: number | undefined;
    let next = requestAnimationFrame(function play(now) {
      // Never a big leap, for example after the tab was in the background
      const passed = Math.min(now - (before ?? now), 100) * speed;
      before = now;
      setTime((time) => {
        if (!skipQuiet) return Math.min(time + passed, end);
        const shortEnd = shortTimes[shortTimes.length - 1];
        return translate(shortTimes, times, Math.min(translate(times, shortTimes, time) + passed, shortEnd));
      });
      next = requestAnimationFrame(play);
    });
    return () => cancelAnimationFrame(next);
  }, [playing, dragging, speed, skipQuiet, times, shortTimes, end]);

  useEffect(() => {
    if (time >= end) setPlaying(false);
  }, [time, end]);

  const jump = useCallback((to: number) => {
    setTime(to);
    setFollowing(true);
  }, []);
  const stopFollowing = useCallback(() => setFollowing(false), []);

  function togglePlay() {
    if (!playing && time >= end) setTime(0);
    setPlaying(!playing);
    setFollowing(true);
  }

  /** Goes a number of edits forward, or back if it is negative. */
  function step(edits: number) {
    const at = placeOf(stops, time);
    // From the middle of an edit, the first step back goes to its start
    const isBetween = edits < 0 && stops[at] < time;
    setPlaying(false);
    jump(stops[Math.max(0, Math.min(at + edits + (isBetween ? 1 : 0), stops.length - 1))]);
  }

  useKeys({
    ' ': togglePlay,
    ArrowLeft: (shift) => step(shift ? -5 : -1),
    ArrowRight: (shift) => step(shift ? 5 : 1),
    Home: () => step(-stops.length),
    End: () => step(stops.length),
  });

  return (
    <>
      <section aria-label="Code" className="relative flex min-h-0 flex-col overflow-hidden bg-dark-200 min-[861px]:rounded-r-[14px]">
        <div className="flex items-center justify-between gap-3 py-2 pl-4 pr-3 sm:pl-5 [@media(max-height:500px)]:py-1">
          <span className="truncate font-code text-[13px] font-medium text-blue-100">
            {view === 'board' ? 'Whiteboard' : languages[asLanguage(replay.language)].file}
          </span>
          <div className="flex items-center gap-2">
            {hasBoard && (
              <Segmented
                label="Show"
                options={[{ value: 'code', label: 'Code' }, { value: 'board', label: 'Board' }]}
                value={view}
                onChange={setPicked}
              />
            )}
            {view === 'code' && (
              <Segmented
                label="Color the code by"
                options={[{ value: 'code', label: 'Syntax' }, { value: 'author', label: 'Who wrote it' }]}
                value={byAuthor ? 'author' : 'code'}
                onChange={(value) => setByAuthor(value === 'author')}
              />
            )}
          </div>
        </div>
        <div className="relative flex min-h-0 flex-1 flex-col">
          <ReplayCode replay={replay} index={index} byAuthor={byAuthor} solo={solo} following={following} dragging={dragging} onScrollAway={stopFollowing} />
          {view === 'board' && (
            <div className="absolute inset-0 z-10">
              <ReplayBoard elements={frames[index].board} />
            </div>
          )}
        </div>
        {view === 'code' && playing && !following && (
          <button
            type="button"
            onClick={() => setFollowing(true)}
            className="absolute inset-x-0 bottom-4 mx-auto h-10 w-max rounded-full bg-slate-50 px-4 text-[13px] font-semibold text-dark-100 shadow-xl animate-in fade-in-0 slide-in-from-bottom-4 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          >
            Follow the typing
          </button>
        )}
      </section>

      <aside className="custom-scrollbar min-h-0 overflow-auto px-4 pt-2.5 max-[860px]:[scrollbar-width:none] min-[861px]:px-2.5 min-[861px]:py-3 [@media(max-height:500px)]:hidden">
        <h2 className="mb-1.5 hidden px-2.5 text-[13px] font-semibold text-[#8598bf] min-[861px]:block">People</h2>
        <People replay={replay} index={index} solo={solo} onSolo={setSolo} />
        <div className="max-[860px]:hidden">
          <h2 className="mb-1.5 mt-6 px-2.5 text-[13px] font-semibold text-[#8598bf]">Moments</h2>
          <Moments moments={moments} current={moment} playing={playing} onJump={jump} />
        </div>
      </aside>

      <section aria-label="Replay controls" className="col-span-full px-4 pb-3.5 pt-1 sm:px-5 min-[861px]:pt-2.5 [@media(max-height:500px)]:pb-1.5 [@media(max-height:500px)]:pt-0">
        <ReplayTimeline replay={replay} time={time} skipQuiet={skipQuiet} solo={solo} dragging={dragging} onDrag={setDragging} onJump={jump} />
        <ReplayControls
          time={time}
          end={end}
          playing={playing}
          onPlay={togglePlay}
          onStep={step}
          skipQuiet={skipQuiet}
          onSkipQuiet={setSkipQuiet}
          speed={speed}
          onSpeed={setSpeed}
        />
      </section>
    </>
  );
}

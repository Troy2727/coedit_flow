'use client';

import { NotebookPen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { getSessionNotes, saveSessionNotes } from '@/lib/actions/room.actions';
import { MAX_NOTES } from '@/lib/sessionNotes';

type Status = 'loading' | 'saved' | 'saving' | 'failed';

/** The host's private notes on a session, during it and in its replay. Saved a moment after each change. */
export default function SessionNotes({ roomId }: { roomId: string }) {
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<Status>('loading');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef('');
  const isWaiting = useRef(false); // typed, but not sent yet

  async function load() {
    setStatus('loading');
    const saved = await getSessionNotes(roomId).catch(() => undefined);
    if (saved === undefined) return setStatus('failed');
    latest.current = saved;
    setNotes(saved);
    setStatus('saved');
  }

  async function save() {
    clearTimeout(timer.current);
    isWaiting.current = false;
    const text = latest.current;
    const done = await saveSessionNotes(roomId, text).catch(() => undefined);
    if (text === latest.current) setStatus(done ? 'saved' : 'failed');
  }

  function change(text: string) {
    latest.current = text;
    setNotes(text);
    setStatus('saving');
    isWaiting.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 800);
  }

  // Nothing typed is lost when the session ends and this goes away
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (isWaiting.current) void saveSessionNotes(roomId, latest.current);
    },
    [roomId],
  );

  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) void load();
        else if (isWaiting.current) void save();
      }}
    >
      <DialogTrigger asChild>
        <Button className="gap-2 border border-dark-500 bg-transparent px-3 hover:bg-dark-350 sm:px-4" aria-label="Notes">
          <NotebookPen className="size-5" aria-hidden />
          <span className="hidden sm:block">Notes</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="shad-dialog">
        <DialogHeader>
          <DialogTitle>Your notes</DialogTitle>
          <DialogDescription>Only you can see these. People in the session and people watching the replay never do.</DialogDescription>
        </DialogHeader>
        <textarea
          value={notes}
          onChange={(event) => change(event.target.value)}
          disabled={status === 'loading'}
          maxLength={MAX_NOTES}
          rows={10}
          aria-label="Notes"
          placeholder={status === 'loading' ? 'Loading your notes...' : 'How did it go? What stood out?'}
          className="mt-2 min-h-48 w-full resize-y rounded-lg border border-dark-500 bg-dark-100 p-3 text-sm leading-relaxed text-white outline-none placeholder:text-blue-100/50 focus:border-blue-400 disabled:opacity-60"
        />
        <p role="status" className={status === 'failed' ? 'text-sm text-[#ff9ca2]' : 'text-sm text-blue-100/70'}>
          {status === 'saved' && 'Saved'}
          {status === 'saving' && 'Saving...'}
          {status === 'failed' && "Your notes couldn't be saved or loaded. Please try again."}
        </p>
      </DialogContent>
    </Dialog>
  );
}

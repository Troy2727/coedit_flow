'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { endCodeSession } from '@/lib/actions/room.actions';

/** "End session" button with a confirmation dialog. Only the owner sees it; the server checks again. */
export default function EndSession({ roomId }: { roomId: string }) {
  const [step, setStep] = useState<'asking' | 'ending' | 'failed'>('asking');

  async function end() {
    setStep('ending');
    // On success the whole page learns that the session ended, and this button goes away.
    if (!(await endCodeSession(roomId).catch(() => false))) setStep('failed');
  }

  return (
    <Dialog onOpenChange={(open) => open && setStep('asking')}>
      <DialogTrigger asChild>
        <Button className="border border-[#6b3340] bg-transparent px-3 text-[#ff9ca2] hover:border-[#ce343b] hover:bg-[#ce343b] hover:text-white sm:px-4">
          End session
        </Button>
      </DialogTrigger>
      <DialogContent className="shad-dialog">
        <DialogHeader>
          <DialogTitle>End this session?</DialogTitle>
          <DialogDescription>
            The code locks for everyone and the join link stops working. You can&apos;t restart a session.
          </DialogDescription>
        </DialogHeader>
        {step === 'failed' && <p role="alert" className="text-sm text-[#ff9ca2]">That didn&apos;t work. Please try again.</p>}
        <DialogFooter className="mt-5 gap-2 sm:gap-0">
          <DialogClose asChild>
            <Button className="w-full bg-dark-400 text-white">Keep coding</Button>
          </DialogClose>
          <Button variant="destructive" onClick={end} disabled={step === 'ending'} className="gradient-red w-full">
            {step === 'ending' ? 'Ending...' : 'End session'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

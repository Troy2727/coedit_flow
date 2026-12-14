'use client';

import { Trash2 } from 'lucide-react';
import Image from 'next/image';
import { useState } from 'react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { deleteDocument } from '@/lib/actions/room.actions';
import Hint from './Hint';
import { Button } from './ui/button';

/** The question, its buttons, and what happens next. Starts over each time the dialog opens. */
function Question({ roomId, what }: DeleteModalProps & { what: string }) {
  const [step, setStep] = useState<'asking' | 'deleting' | 'failed'>('asking');

  async function confirm() {
    setStep('deleting');
    // On success the server action redirects home.
    if ((await deleteDocument(roomId).catch(() => false)) === false) setStep('failed');
  }

  return (
    <>
      <DialogHeader>
        <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-red-500/15">
          <Trash2 className="size-6 text-red-400" aria-hidden />
        </span>
        <DialogTitle>Delete {what}</DialogTitle>
        <DialogDescription>
          Are you sure you want to delete this {what}? This action cannot be undone.
        </DialogDescription>
      </DialogHeader>
      {step === 'failed' && <p role="alert" className="text-sm text-[#ff9ca2]">That didn&apos;t work. Please try again.</p>}
      <DialogFooter className="mt-5">
        <DialogClose asChild>
          <Button className="w-full bg-dark-400 text-white">Cancel</Button>
        </DialogClose>
        <Button variant="destructive" onClick={confirm} disabled={step === 'deleting'} className="gradient-red w-full">
          {step === 'deleting' ? 'Deleting...' : 'Delete'}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Asks before deleting. Goes inside a Dialog. */
export function DeleteDialog({ roomId, what = 'document' }: DeleteModalProps & { what?: string }) {
  return (
    <DialogContent className="shad-dialog">
      <Question roomId={roomId} what={what} />
    </DialogContent>
  );
}

/** Trash button with a confirmation dialog. Only the owner sees it; the server checks again. */
export function DeleteModal({ roomId }: DeleteModalProps) {
  return (
    <Dialog>
      <Hint label="Delete document">
        <DialogTrigger asChild>
          <Button className="min-w-9 rounded-xl bg-transparent p-2 transition-all">
            {/* The e2e tests find this trigger by the image's alt text. */}
            <Image src="/assets/icons/delete.svg" alt="delete" width={20} height={20} className="mt-1" />
          </Button>
        </DialogTrigger>
      </Hint>
      <DeleteDialog roomId={roomId} />
    </Dialog>
  );
}

'use client';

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
} from '@/components/ui/dialog';
import { removeCollaborator, transferOwnership, updateDocumentAccess } from '@/lib/actions/room.actions';
import { Button } from './ui/button';
import UserTypeSelector from './UserTypeSelector';

/** Asks before handing the document over to `name`. Goes inside a Dialog. */
function MakeOwnerQuestion({ roomId, email, name, onDone }: { roomId: string; email: string; name: string; onDone: () => void }) {
  const [step, setStep] = useState<'asking' | 'saving' | 'failed'>('asking');

  async function confirm() {
    setStep('saving');
    if (await transferOwnership({ roomId, email })) onDone();
    else setStep('failed');
  }

  return (
    <DialogContent className="shad-dialog">
      <DialogHeader>
        <DialogTitle>Make {name} the owner?</DialogTitle>
        <DialogDescription>
          They will be able to delete this document, share it and change everyone&apos;s access. You will stay on as an
          editor.
        </DialogDescription>
      </DialogHeader>
      {step === 'failed' && <p role="alert" className="text-sm text-[#ff9ca2]">That didn&apos;t work. Please try again.</p>}
      <DialogFooter className="mt-5">
        <DialogClose asChild>
          <Button className="w-full bg-dark-400 text-white">Cancel</Button>
        </DialogClose>
        <Button onClick={confirm} disabled={step === 'saving'} className="gradient-blue w-full">
          {step === 'saving' ? 'Saving...' : 'Make owner'}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/**
 * One person in the Share dialog: their role (editable unless they own the doc) and Remove.
 * The owner can also make them the owner, if they have an account.
 */
export default function Collaborator({ roomId, creatorId, collaborator, email, user, isOwner }: CollaboratorProps) {
  const [role, setRole] = useState<UserType>(collaborator.userType ?? 'viewer');
  const [busy, setBusy] = useState(false);
  const [makingOwner, setMakingOwner] = useState(false);
  // People invited before they signed up are listed by email, with no account to own the document
  const canOwn = isOwner && collaborator.id !== collaborator.email;

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    await work();
    setBusy(false);
  };

  return (
    <li className="flex items-center justify-between gap-2 py-3">
      <div className="flex min-w-0 gap-2">
        <Image src={collaborator.avatar} alt={collaborator.name} width={36} height={36} className="size-9 rounded-full" />
        <div className="min-w-0">
          <p className="line-clamp-1 text-sm font-semibold leading-4 text-white">
            {collaborator.name}
            {busy && <span className="text-10-regular pl-2 text-blue-100">updating...</span>}
          </p>
          <p className="text-sm font-light text-blue-100 [overflow-wrap:anywhere]">{collaborator.email}</p>
        </div>
      </div>

      {collaborator.id === creatorId ? (
        <p className="text-sm text-blue-100">Owner</p>
      ) : (
        <div className="flex shrink-0 items-center">
          <UserTypeSelector
            userType={role}
            setUserType={setRole}
            onClickHandler={(next) =>
              run(() => updateDocumentAccess({ roomId, email, userType: next as UserType, updatedBy: user }))
            }
            onMakeOwner={canOwn ? () => setMakingOwner(true) : undefined}
          />
          <Button type="button" onClick={() => run(() => removeCollaborator({ roomId, email: collaborator.email }))}>
            Remove
          </Button>
        </div>
      )}

      {canOwn && (
        <Dialog open={makingOwner} onOpenChange={setMakingOwner}>
          {/* Mounted only while open, so it starts over each time */}
          {makingOwner && (
            <MakeOwnerQuestion
              roomId={roomId}
              email={collaborator.email}
              name={collaborator.name}
              onDone={() => setMakingOwner(false)}
            />
          )}
        </Dialog>
      )}
    </li>
  );
}

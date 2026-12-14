'use client';

import * as Switch from '@radix-ui/react-switch';
import { Check, Link2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { getJoinLink, setJoinLink } from '@/lib/actions/room.actions';

/** "Invite" button and dialog: copy the join link, or turn it off (`path` is null then). Only the owner sees it. */
export default function InviteLink({ roomId, path: firstPath }: { roomId: string; path: string | null }) {
  const [path, setPath] = useState(firstPath);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // The owner may have changed the link on another device
  async function refresh() {
    setFailed(false);
    const current = await getJoinLink(roomId).catch(() => undefined);
    if (current !== undefined) setPath(current);
  }

  async function turn(on: boolean) {
    setSaving(true);
    const changed = await setJoinLink(roomId, on).catch(() => undefined);
    if (changed !== undefined) setPath(changed);
    setFailed(changed === undefined);
    setSaving(false);
  }

  async function copy() {
    field.current!.select();
    try {
      await navigator.clipboard.writeText(field.current!.value);
    } catch {
      return; // the link is selected, so it can still be copied by hand
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <Dialog onOpenChange={(open) => open && refresh()}>
      <DialogTrigger asChild>
        <Button className="gradient-blue gap-2 px-3 sm:px-4" aria-label="Invite">
          <Link2 className="size-5" aria-hidden />
          <span className="hidden sm:block">Invite</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="shad-dialog">
        <DialogHeader>
          <DialogTitle>Invite people to code</DialogTitle>
          <DialogDescription>
            They enter a name and start typing. No account needed. The link stops working when you end the session.
          </DialogDescription>
        </DialogHeader>

        <label className="mt-3 flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-medium text-blue-100">
          Anyone with the link can join
          <Switch.Root
            checked={path !== null}
            onCheckedChange={turn}
            disabled={saving}
            className="group h-7 w-12 shrink-0 rounded-full bg-dark-500 p-[3px] transition-colors focus-visible:!ring-2 focus-visible:!ring-blue-400 disabled:opacity-60 data-[state=checked]:bg-blue-500"
          >
            <Switch.Thumb className="block h-full w-[22px] rounded-full bg-white transition-all duration-200 group-active:w-[26px] data-[state=checked]:ml-5 group-active:data-[state=checked]:ml-4" />
          </Switch.Root>
        </label>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            ref={field}
            readOnly
            disabled={path === null}
            value={path === null ? 'The link is off' : `${window.location.origin}${path}`}
            aria-label="Join link"
            onFocus={(event) => event.target.select()}
            className="h-11 min-w-0 rounded-lg border border-dark-500 bg-dark-100 px-3 text-sm text-white outline-none focus:border-blue-400 disabled:opacity-40 sm:flex-1"
          />
          <Button onClick={copy} disabled={path === null} className="gradient-blue h-11 min-w-32 gap-2">
            {copied ? <Check className="size-4" aria-hidden /> : <Link2 className="size-4" aria-hidden />}
            <span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span>
          </Button>
        </div>

        <p role="alert" className="text-sm text-[#ff9ca2] empty:hidden">
          {failed && "That didn't work. Please try again."}
        </p>
        {path === null && !failed && (
          <p className="text-sm text-blue-100/70">
            Nobody new can join. People who are already here can stay. Turning it on again makes a new link.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

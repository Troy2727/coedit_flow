'use client';

import { Check, Link2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';

type Path = string | null | undefined;
type Props = {
  button: string;
  title: string;
  description: string;
  whoCan: string;
  fieldName: string;
  whenOff: string;
  /** Where the link leads, or null while it is off. */
  path: string | null;
  getPath: () => Promise<Path>;
  turnOn: (on: boolean) => Promise<Path>;
};

/** A button and dialog for one of the session's links: copy it, or turn it off. Only the owner sees it. */
export default function LinkDialog({ button, title, description, whoCan, fieldName, whenOff, path: firstPath, getPath, turnOn }: Props) {
  const [path, setPath] = useState(firstPath);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // The owner may have changed the link on another device
  async function refresh() {
    setFailed(false);
    const current = await getPath().catch(() => undefined);
    if (current !== undefined) setPath(current);
  }

  async function turn(on: boolean) {
    setSaving(true);
    const changed = await turnOn(on).catch(() => undefined);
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
        <Button className="gradient-blue gap-2 px-3 sm:px-4" aria-label={button}>
          <Link2 className="size-5" aria-hidden />
          <span className="hidden sm:block">{button}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="shad-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <label className="mt-3 flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-medium text-blue-100">
          {whoCan}
          <Switch checked={path !== null} onCheckedChange={turn} disabled={saving} />
        </label>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            ref={field}
            readOnly
            disabled={path === null}
            value={path === null ? 'The link is off' : `${window.location.origin}${path}`}
            aria-label={fieldName}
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
        {path === null && !failed && <p className="text-sm text-blue-100/70">{whenOff}</p>}
      </DialogContent>
    </Dialog>
  );
}

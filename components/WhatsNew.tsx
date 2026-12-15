'use client';

import { Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

// A new key shows the card again to everyone who dismissed the last one
const SEEN = 'livedocs-seen:notes-and-alerts';

/** A slim card about what's new, with an example to watch. Each person can dismiss it for good. */
export default function WhatsNew({ href }: { href: string }) {
  // Hidden until the browser says whether it was dismissed, so it doesn't flash
  const [isShown, setIsShown] = useState(false);
  useEffect(() => setIsShown(localStorage.getItem(SEEN) === null), []);
  if (!isShown) return null;

  function dismiss() {
    localStorage.setItem(SEEN, 'yes');
    setIsShown(false);
  }

  return (
    <aside aria-label="What's new" className="glass glass-frame mt-4 flex items-center gap-3 rounded-2xl py-3 pl-4 pr-2 sm:mt-6 sm:gap-4 sm:pl-5">
      <Sparkles className="size-5 shrink-0 text-blue-400" aria-hidden />
      <p className="min-w-0 flex-1 text-sm leading-snug text-blue-100">
        <span className="font-semibold text-white">New in code sessions: </span>
        hosts can keep private notes, and see when a guest pastes code or leaves the page.
      </p>
      <Link
        href={href}
        className="shrink-0 rounded-lg bg-white/[0.12] px-3 py-2 text-sm font-medium text-white outline-none transition-colors hover:bg-white/[0.2] focus-visible:ring-2 focus-visible:ring-blue-400"
      >
        Watch an example
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="flex size-9 shrink-0 items-center justify-center rounded-lg text-blue-100 outline-none transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-400"
      >
        <X className="size-4" aria-hidden />
      </button>
    </aside>
  );
}

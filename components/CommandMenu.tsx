'use client';

import { Code, FilePlus2, FileText, Search, SquareCode } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { createCodeSession, createDocument } from '@/lib/actions/room.actions';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from './ui/command';

export interface CommandMenuItem {
  id: string;
  title: string;
  href: string;
  /** "opened 2 hours ago", shown beside documents. */
  note: string;
  /** A finished code session offers "Replay" instead of "Open". */
  ended: boolean;
}

interface CommandMenuProps {
  documents: CommandMenuItem[];
  sessions: CommandMenuItem[];
  userId: string;
  email: string;
  /** The `?q=` and `?kind=` the dashboard is showing now, so searching from here keeps them in step. */
  query: string;
  kind?: string;
  codeSessionsEnabled: boolean;
}

/** The search bar on Home. Click it or press Ctrl+K / Cmd+K to jump to any document or code session, or start a new one. */
export default function CommandMenu({ documents, sessions, userId, email, query, kind, codeSessionsEnabled }: CommandMenuProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  const changeOpen = useCallback((next: boolean) => {
    setOpen(next);
    setSearch('');
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((current) => !current);
        setSearch('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const go = (href: string) => {
    changeOpen(false);
    router.push(href);
  };

  async function createAndOpen(create: () => Promise<string | undefined>, path: string) {
    if (creating) return;
    setCreating(true);
    const id = await create().catch(() => undefined);
    setCreating(false);
    if (id) go(`${path}/${id}`);
  }

  const typed = search.trim();
  const filterHref = `/?${new URLSearchParams({ q: typed, ...(kind && { kind }) })}`;

  return (
    <>
      <div className="relative order-last w-full md:order-none md:w-[min(440px,40vw)]">
        <Search className="pointer-events-none absolute left-3.5 top-3 size-5 text-blue-100 group-data-[selected=true]:text-white" aria-hidden />
        <button
          type="button"
          onClick={() => changeOpen(true)}
          aria-label="Search your work"
          aria-keyshortcuts="Control+K Meta+K"
          aria-haspopup="dialog"
          className="glass flex h-11 w-full items-center rounded-xl pl-11 pr-3 text-left text-base outline-none focus-visible:border-blue-400"
        >
          <span className={query ? 'flex-1 truncate text-white' : 'flex-1 truncate text-blue-100'}>{query || 'Search your work'}</span>
          <kbd className="ml-2 hidden shrink-0 rounded-md border border-white/15 bg-white/[0.08] px-1.5 py-0.5 font-sans text-xs text-blue-100 sm:inline">
            Ctrl K
          </kbd>
        </button>
      </div>

      <CommandDialog
        open={open}
        onOpenChange={changeOpen}
        title="Search your work"
        description="Find a document or code session, or start a new one."
        contentClassName="glass-frame shadow-[0_40px_120px_-20px_rgba(0,0,0,0.6)]"
      >
        <CommandInput value={search} onValueChange={setSearch} placeholder="Search your work" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>

          {typed && (
            <CommandGroup heading="Dashboard">
              <CommandItem forceMount value={`filter ${typed}`} onSelect={() => go(filterHref)}>
                <Search className="shrink-0 text-blue-100 group-data-[selected=true]:text-white" aria-hidden />
                <span className="min-w-0 flex-1 truncate">Filter your work by &quot;{typed}&quot;</span>
              </CommandItem>
            </CommandGroup>
          )}

          {documents.length > 0 && (
            <CommandGroup heading="Documents">
              {documents.map((item) => (
                <CommandItem key={item.id} value={`${item.title} ${item.id}`} onSelect={() => go(item.href)}>
                  <FileText className="shrink-0 text-blue-100 group-data-[selected=true]:text-white" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  <span className="shrink-0 text-xs text-blue-100 group-data-[selected=true]:text-white">{item.note}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {sessions.length > 0 && (
            <CommandGroup heading="Code sessions">
              {sessions.map((item) => (
                <CommandItem key={item.id} value={`${item.title} ${item.id}`} onSelect={() => go(item.href)}>
                  <Code className="shrink-0 text-blue-100 group-data-[selected=true]:text-white" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  <span className="shrink-0 text-xs text-blue-100 group-data-[selected=true]:text-white">{item.ended ? 'Replay' : 'Open'}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          <CommandGroup heading="Actions">
            <CommandItem
              value="New document"
              disabled={creating}
              onSelect={() => createAndOpen(async () => (await createDocument({ userId, email }))?.id, '/documents')}
            >
              <FilePlus2 className="shrink-0 text-blue-100 group-data-[selected=true]:text-white" aria-hidden />
              New document
            </CommandItem>
            {codeSessionsEnabled && (
              <CommandItem value="New code session" disabled={creating} onSelect={() => createAndOpen(() => createCodeSession(), '/code')}>
                <SquareCode className="shrink-0 text-blue-100 group-data-[selected=true]:text-white" aria-hidden />
                New code session
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>

        <div className="flex items-center justify-between border-t border-dark-400 px-4 py-2.5 text-xs text-blue-100">
          <span>↑↓ to move · Enter to open · Esc to close</span>
        </div>
      </CommandDialog>
    </>
  );
}

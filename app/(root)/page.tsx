import { SignedIn } from '@clerk/nextjs';
import { currentUser } from '@clerk/nextjs/server';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import AddCodeSessionBtn from '@/components/AddCodeSessionBtn';
import AddDocumentBtn from '@/components/AddDocumentBtn';
import CommandMenu, { type CommandMenuItem } from '@/components/CommandMenu';
import Header from '@/components/Header';
import ItemMenu from '@/components/ItemMenu';
import Notifications from '@/components/Notifications';
import UserMenu from '@/components/UserMenu';
import WhatsNew from '@/components/WhatsNew';
import WorkCard, { type Face } from '@/components/WorkCard';
import { getDocuments } from '@/lib/actions/room.actions';
import { getClerkUsers } from '@/lib/actions/user.actions';
import { codeSessionsEnabled, findSession, linkPath } from '@/lib/codeSessions';
import { readPeople } from '@/lib/preview';
import { cn, dateConverter } from '@/lib/utils';

interface RoomSummary {
  id: string;
  metadata: RoomMetadata;
  usersAccesses: RoomAccesses;
  createdAt: string;
  lastConnectionAt?: string;
}

const lastTouched = (room: RoomSummary) => new Date(room.lastConnectionAt ?? room.createdAt).getTime();

const filters = [
  { label: 'All' },
  { label: 'Documents', kind: 'documents' },
  { label: 'Code', kind: 'code' },
];

/** A finished session of ours, for people who have nothing of their own yet. Only shown while its replay link is on. */
const EXAMPLE_SESSION = 'e6V5XwZfxiNJepHNTGffi';

async function findExample() {
  const session = await findSession(EXAMPLE_SESSION).catch(() => undefined);
  const href = session && linkPath('replay', session);
  if (!href) return undefined;
  const { title, preview, timeline, people } = session.metadata as RoomMetadata;
  return { roomId: session.id, href, title, preview, timeline, people, ...readPeople(people), watcher: { replayKey: href.split('/').pop() as string } };
}

/** Up to three people each room is shared with, other than the user. Asks Clerk once, and only if there are any. */
async function findFaces(rooms: RoomSummary[], email: string): Promise<Map<string, { faces: Face[]; more: number }>> {
  const everyone = new Map(rooms.map((room) => [room.id, Object.keys(room.usersAccesses).filter((e) => e !== email)]));
  const others = new Map(Array.from(everyone, ([id, list]) => [id, list.slice(0, 3)]));
  const emails = Array.from(new Set(Array.from(others.values()).flat())).slice(0, 100);
  const people: (Face | null)[] = emails.length > 0 ? ((await getClerkUsers({ userIds: emails })) ?? []) : [];
  return new Map(
    Array.from(others, ([id, list]) => [id, { faces: list.map((e) => people[emails.indexOf(e)]).filter((face): face is Face => Boolean(face)), more: (everyone.get(id)?.length ?? 0) - list.length }]),
  );
}

/** Home: the user's documents and code sessions, most recently opened first, with search and a filter. */
export default async function Home(props: SearchParamProps) {
  const searchParams = await props.searchParams;
  const user = await currentUser();
  if (!user) redirect('/modern-sign-in');
  const email = user.emailAddresses[0].emailAddress;

  const rooms: RoomSummary[] = (await getDocuments(email)) ?? [];
  const query = typeof searchParams.q === 'string' ? searchParams.q.trim() : '';
  const kind = filters.find((filter) => filter.kind && filter.kind === searchParams.kind)?.kind;
  const shown = rooms
    .filter((room) => !kind || (room.metadata.kind === 'code') === (kind === 'code'))
    .filter((room) => room.metadata.title.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => lastTouched(b) - lastTouched(a));

  const isEmpty = rooms.length === 0;
  const example = await findExample();
  const faces = await findFaces(shown, email);

  const menuItems = (code: boolean): CommandMenuItem[] =>
    rooms
      .filter((room) => (room.metadata.kind === 'code') === code)
      .sort((a, b) => lastTouched(b) - lastTouched(a))
      .map(({ id, metadata, createdAt, lastConnectionAt }) => ({
        id,
        title: metadata.title,
        href: `/${code ? 'code' : 'documents'}/${id}`,
        note: lastConnectionAt ? `opened ${dateConverter(lastConnectionAt)}` : `created ${dateConverter(createdAt)}`,
        ended: Boolean(metadata.ended),
      }));

  const buttons = (
    <>
      {codeSessionsEnabled && <AddCodeSessionBtn />}
      <AddDocumentBtn userId={user.id} email={email} />
    </>
  );

  return (
    <div className="relative isolate min-h-dvh">
      <div className="home-glow fixed inset-0 -z-10" aria-hidden />
      <Header className="sticky top-0 z-20 !min-h-0 !flex-wrap gap-y-3 border-b border-white/10 !bg-dark-100/75 py-3 backdrop-blur-lg sm:px-8">
        {!isEmpty && (
          <CommandMenu
            documents={menuItems(false)}
            sessions={menuItems(true)}
            userId={user.id}
            email={email}
            query={query}
            kind={kind}
            codeSessionsEnabled={codeSessionsEnabled}
          />
        )}
        <div className="flex items-center justify-end gap-2 md:flex-1 lg:gap-4">
          <Notifications />
          <SignedIn>
            <UserMenu />
          </SignedIn>
        </div>
      </Header>

      {isEmpty ? (
        <main className="mx-auto flex max-w-[640px] flex-col items-center px-4 py-14 text-center sm:py-20">
          <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Write or code with other people</h1>
          <p className="mt-3 max-w-[44ch] text-blue-100">
            Start something new and send someone the link. You&apos;ll see each other type.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-2.5">{buttons}</div>
          {example && (
            <section className="mt-14 w-full max-w-[380px] text-left">
              <h2 className="mb-3 font-medium">Or watch how one was written</h2>
              <WorkCard {...example} isCode ended note="Example by LiveDocs" />
            </section>
          )}
        </main>
      ) : (
        <main className="mx-auto max-w-[1240px] px-4 pb-32 pt-6 sm:px-8 sm:pb-16 sm:pt-11">
          <div className="flex items-center justify-between gap-4">
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">Your work</h1>
            {/* At the bottom of the screen on phones, where a thumb can reach */}
            <div className="z-10 flex gap-2.5 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:border-t max-sm:border-white/10 max-sm:bg-dark-100/85 max-sm:px-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] max-sm:pt-3 max-sm:backdrop-blur-md max-sm:[&>button]:flex-1 max-sm:[&>button]:px-2">
              {buttons}
            </div>
          </div>

          {example && <WhatsNew href={example.href} />}

          <nav aria-label="Show" className="glass mb-5 mt-4 flex gap-1 rounded-[14px] p-1 sm:mb-6 sm:mt-7 sm:w-fit">
            {filters.map((filter) => (
              <Link
                key={filter.label}
                href={{ pathname: '/', query: { ...(query && { q: query }), ...(filter.kind && { kind: filter.kind }) } }}
                aria-current={filter.kind === kind ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 flex-1 items-center justify-center rounded-[10px] px-4 font-medium text-blue-100 outline-none transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-blue-400',
                  filter.kind === kind && 'bg-white/[0.17] text-white',
                )}
              >
                {filter.label}
              </Link>
            ))}
          </nav>

          {shown.length === 0 && (
            <p className="text-blue-100">
              {query ? <>Nothing matches &quot;{query}&quot;.</> : kind === 'code' ? 'No code sessions yet.' : 'No documents yet.'}{' '}
              <Link href="/" className="text-white underline underline-offset-4">
                Show everything
              </Link>
            </p>
          )}

          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-3.5 sm:gap-[22px]">
            {shown.map(({ id, metadata, createdAt, lastConnectionAt }) => {
              const isCode = metadata.kind === 'code';
              return (
                <li key={id} className="min-w-0">
                  <WorkCard
                    roomId={id}
                    href={`/${isCode ? 'code' : 'documents'}/${id}`}
                    title={metadata.title}
                    note={lastConnectionAt ? `Opened ${dateConverter(lastConnectionAt)}` : `Created ${dateConverter(createdAt)}`}
                    isCode={isCode}
                    ended={Boolean(metadata.ended)}
                    preview={metadata.preview}
                    timeline={metadata.timeline}
                    people={metadata.people}
                    {...(isCode ? readPeople(metadata.people) : faces.get(id))}
                    menu={metadata.creatorId === user.id && <ItemMenu roomId={id} title={metadata.title} isCode={isCode} />}
                  />
                </li>
              );
            })}
          </ul>
        </main>
      )}
    </div>
  );
}

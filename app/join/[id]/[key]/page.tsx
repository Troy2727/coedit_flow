import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { LiveblocksError, type RoomData } from '@liveblocks/node';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import JoinSession from '@/components/code/JoinSession';
import { canJoin, codeSessionsEnabled } from '@/lib/codeSessions';
import { liveblocks } from '@/lib/liveblocks';

export const metadata: Metadata = {
  title: 'Join a code session | LiveDocs',
  description: 'Code together, live. No account needed.',
  robots: { index: false },
};

/** Where a join link leads. Guests type a name and are in; people with an account and access skip that. */
export default async function JoinPage({ params: { id, key } }: { params: { id: string; key: string } }) {
  const room = codeSessionsEnabled ? await findRoom(id) : undefined;
  if (!room || !canJoin(room, key)) return <DeadLink />;

  const user = await currentUser();
  if (user && room.usersAccesses[user.emailAddresses[0].emailAddress]) redirect(`/code/${id}`);

  const { title, creatorId } = room.metadata as RoomMetadata;
  const host = await clerkClient.users.getUser(creatorId).catch(() => undefined);
  return <JoinSession roomId={id} joinKey={key} title={title} host={host?.firstName || 'Someone'} />;
}

async function findRoom(id: string): Promise<RoomData | undefined> {
  return liveblocks.getRoom(id).catch((error) => {
    if (error instanceof LiveblocksError && error.status === 404) return undefined;
    throw error;
  });
}

function DeadLink() {
  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-3 px-5 text-center">
      <h1 className="text-28-semibold">This link doesn&apos;t work any more</h1>
      <p className="max-w-[44ch] text-blue-100">
        The session has ended, or the host turned the link off. Ask them for a new one.
      </p>
    </main>
  );
}

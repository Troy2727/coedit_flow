import { currentUser } from '@clerk/nextjs/server';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import JoinSession from '@/components/code/JoinSession';
import Notice from '@/components/code/Notice';
import { aiAssistantEnabled } from '@/lib/ai';
import { canOpen, findSession, sessionHost } from '@/lib/codeSessions';

export const metadata: Metadata = {
  title: 'Join a code session | LiveDocs',
  description: 'Code together, live. No account needed.',
  robots: { index: false },
};

/** Where a join link leads. Guests type a name and are in; people with an account and access skip that. */
export default async function JoinPage({ params }: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await params;
  const room = await findSession(id);
  if (!room || !canOpen('join', room, key)) {
    return (
      <Notice title="This link doesn't work any more">
        The session has ended, or the host turned the link off. Ask them for a new one.
      </Notice>
    );
  }

  const user = await currentUser();
  if (user && room.usersAccesses[user.emailAddresses[0].emailAddress]) redirect(`/code/${id}`);

  const { title, creatorId } = room.metadata as RoomMetadata;
  return <JoinSession roomId={id} joinKey={key} title={title} host={await sessionHost(creatorId)} aiEnabled={aiAssistantEnabled} />;
}

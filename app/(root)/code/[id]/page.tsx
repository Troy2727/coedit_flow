import { currentUser } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import CodeSession from '@/components/code/CodeSession';
import { getDocument } from '@/lib/actions/room.actions';
import { aiAssistantEnabled } from '@/lib/ai';
import { codeSessionsEnabled, linkPath, sessionHost } from '@/lib/codeSessions';

/** A code session, for its owner and anyone signed in who was given access. Guests come in through /join. */
export default async function CodePage({ params }: SearchParamProps) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect('/modern-sign-in');
  const email = user.emailAddresses[0].emailAddress;

  const room = await getDocument({ roomId: id, userId: email });
  if (!codeSessionsEnabled || room?.metadata.kind !== 'code') redirect('/');
  const { title, creatorId, ended } = room.metadata;
  const isOwner = room.metadata.email === email;

  return (
    <CodeSession
      roomId={id}
      title={title}
      host={await sessionHost(creatorId)}
      joinPath={isOwner ? linkPath('join', room) : undefined}
      replayPath={isOwner ? linkPath('replay', room) : undefined}
      ended={Boolean(ended)}
      aiEnabled={aiAssistantEnabled}
      aiForEveryone={isOwner ? room.metadata.ai === 'on' : undefined}
    />
  );
}

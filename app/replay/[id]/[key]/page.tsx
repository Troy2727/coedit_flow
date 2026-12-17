import type { Metadata } from 'next';
import Notice from '@/components/code/Notice';
import Replay from '@/components/code/Replay';
import { canOpen, findSession, sessionHost } from '@/lib/codeSessions';

export const metadata: Metadata = {
  title: 'Replay of a code session | LiveDocs',
  description: 'Watch how the code was written, and who wrote what.',
  robots: { index: false },
};

/** Where a replay link leads. Anyone can watch, without an account, until the host turns the link off. */
export default async function ReplayPage({ params }: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await params;
  const room = await findSession(id);
  if (!room || !canOpen('replay', room, key)) {
    return (
      <Notice title="This link doesn't work any more">
        The replay was deleted, or the host turned the link off. Ask them for a new one.
      </Notice>
    );
  }

  const { title, creatorId } = room.metadata as RoomMetadata;
  return <Replay roomId={id} title={title} host={await sessionHost(creatorId)} watcher={{ replayKey: key }} />;
}

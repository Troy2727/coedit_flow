import { clerkClient } from '@clerk/nextjs/server';
import { LiveblocksError, type RoomData } from '@liveblocks/node';
import { unstable_noStore as noStore } from 'next/cache';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { liveblocks } from './liveblocks';
import { getCursorColor } from './utils';

// Server only: who may enter a code session or watch its replay. Everything here is signed
// with the secret shared with the sync server (see sync-server/README.md).

/** One person in a code session, as the sync server and everyone else sees them. */
export type CodePerson = { user: string; name: string; color: string; role: 'owner' | 'editor' | 'viewer' };

/** Whoever started a session, as everyone in it sees them. */
export type Host = { id: string; name: string; color: string; photo?: string };

/** Without the sync server's settings, the app doesn't offer code sessions. */
export const codeSessionsEnabled = Boolean(process.env.SYNC_SECRET && process.env.NEXT_PUBLIC_SYNC_URL);

/** The room of a code session, or undefined if there is no such session. */
export async function findSession(id: string): Promise<RoomData | undefined> {
  noStore(); // a kept copy would still have the links from before the host changed them
  if (!codeSessionsEnabled) return undefined;
  try {
    const room = await liveblocks.getRoom(id);
    return room.metadata.kind === 'code' ? room : undefined;
  } catch (error) {
    if (error instanceof LiveblocksError && error.status === 404) return undefined;
    throw error; // Liveblocks is having trouble: the browser gets a 500 and tries again
  }
}

export async function sessionHost(creatorId: string): Promise<Host> {
  const account = await (await clerkClient()).users.getUser(creatorId).catch(() => undefined);
  return {
    id: creatorId,
    name: account?.firstName || 'Someone',
    color: getCursorColor(creatorId, account?.publicMetadata.cursorColor),
    photo: account?.hasImage ? account.imageUrl : undefined,
  };
}

const sign = (text: string) => createHmac('sha256', process.env.SYNC_SECRET as string).update(text).digest('base64url');

function isSame(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Opens the sync server for one person in one session, for one minute. Never log it or put it in a URL. */
export function signPass(room: string, person: CodePerson): string {
  const exp = Math.floor(Date.now() / 1000) + 60;
  const payload = Buffer.from(JSON.stringify({ room, ...person, exp })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/**
 * The person a pass was given to, if it is genuine, still fresh, and for this session. Our own
 * routes take it too, so they know who is calling in exactly the way the sync server does.
 */
export function readPass(room: string, pass: unknown): CodePerson | undefined {
  if (typeof pass !== 'string') return undefined;
  const [payload, signature] = pass.split('.');
  if (!payload || !isSame(signature, sign(payload))) return undefined;
  try {
    const { room: passRoom, user, name, color, role, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (passRoom !== room || typeof exp !== 'number' || exp < Date.now() / 1000) return undefined;
    if (typeof user !== 'string' || typeof name !== 'string' || !['owner', 'editor', 'viewer'].includes(role)) return undefined;
    return { user, name, color: String(color), role };
  } catch {
    return undefined;
  }
}

/** The link to join a session and the link to watch its replay, and where their ids are saved on the room. */
export const linkFields = { join: 'link', replay: 'replay' } as const;
export type LinkKind = keyof typeof linkFields;

type Session = { id: string; metadata: Record<string, unknown> };

/**
 * The last part of a link, or null while the link is off. Only this server can work it out from
 * the saved id, so seeing a room's details is not enough to get in. A new id kills older links.
 */
function linkKey(kind: LinkKind, { id, metadata }: Session): string | null {
  const linkId = metadata[linkFields[kind]];
  return typeof linkId === 'string' ? sign(`${kind}:${id}:${linkId}`).slice(0, 22) : null;
}

/** Where a link leads right now, or null while it is off. */
export function linkPath(kind: LinkKind, session: Session): string | null {
  const key = linkKey(kind, session);
  return key && `/${kind}/${session.id}/${key}`;
}

/** Whether `given` belongs to the link this session has right now. */
export function canOpen(kind: LinkKind, session: Session, given: unknown): boolean {
  const key = linkKey(kind, session);
  return key !== null && isSame(given, key);
}

/**
 * Guests have no account, so their browser keeps a random key and everyone else sees only
 * this hash of it. The same browser is always the same person, and nobody can pose as them.
 */
export const guestId = (roomId: string, guestKey: string) =>
  `guest-${createHash('sha256').update(`${roomId}:${guestKey}`).digest('base64url').slice(0, 16)}`;

/** Lets a guest who is already in come back after losing the connection, even if the link was turned off. */
export const guestTicket = (roomId: string, user: string) => sign(`guest:${roomId}:${user}`);

export const canReturn = (roomId: string, user: string, ticket: unknown) => isSame(ticket, guestTicket(roomId, user));

'use server';

// Every export here is a public HTTP endpoint (Next.js server action), so each one
// re-checks who is calling and what they may do. Failures are logged and return
// undefined, which the UI treats as "didn't work".

import { clerkClient, currentUser } from '@clerk/nextjs/server';
import type { RoomData } from '@liveblocks/node';
import { nanoid } from 'nanoid';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { readTests, type Test } from '../codeRuns';
import { linkFields, type LinkKind, linkPath, signPass } from '../codeSessions';
import { liveblocks } from '../liveblocks';
import { MAX_PREVIEW } from '../preview';
import { MAX_NOTES } from '../sessionNotes';
import { getAccessType, parseStringify } from '../utils';

class AccessDenied extends Error {}

async function signedInEmail(): Promise<string> {
  const user = await currentUser();
  if (!user) throw new AccessDenied('You must be signed in');
  return user.emailAddresses[0].emailAddress;
}

/**
 * The room, if the caller may act on it. 'editor' needs write access, given to
 * them directly or to everyone through link sharing; 'creator' must own it.
 */
async function roomFor(roomId: string, needs: 'editor' | 'creator') {
  const email = await signedInEmail();
  const room = await liveblocks.getRoom(roomId);
  const access = (room.usersAccesses[email] ?? room.defaultAccesses) as string[];
  const allowed = needs === 'creator' ? room.metadata.email === email : access.includes('room:write');
  if (!allowed) throw new AccessDenied('You do not have permission to do this');
  return room;
}

/** Run an action, logging and swallowing any error so the client just gets undefined. */
async function attempt<T>(what: string, action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    console.log(`Could not ${what}: ${error}`);
    return undefined;
  }
}

export const createDocument = async ({ userId, email }: CreateDocumentParams) =>
  attempt('create a document', async () => {
    const user = await currentUser();
    if (!user || user.id !== userId || user.emailAddresses[0].emailAddress !== email) {
      throw new AccessDenied('You can only create documents for yourself');
    }
    const room = await liveblocks.createRoom(nanoid(), {
      metadata: { creatorId: userId, email, title: 'Untitled' },
      usersAccesses: { [email]: ['room:write'] },
      defaultAccesses: [],
    });
    revalidatePath('/');
    return parseStringify(room);
  });

/**
 * Makes a copy of a document that the caller can open, owned by the caller and shared with no one,
 * and returns its id. The text comes along; comments and version history stay with the original.
 */
export const copyDocument = async (roomId: string) =>
  attempt('copy a document', async () => {
    const user = await currentUser();
    if (!user) throw new AccessDenied('You must be signed in');
    const email = user.emailAddresses[0].emailAddress;
    const original = await liveblocks.getRoom(roomId);
    const canOpen = email in original.usersAccesses || original.defaultAccesses.length > 0;
    if (!canOpen || original.metadata.kind === 'code') throw new AccessDenied('You cannot copy this document');

    const text = new Uint8Array(await liveblocks.getYjsDocumentAsBinaryUpdate(roomId));
    const title = `Copy of ${original.metadata.title || 'Untitled'}`.slice(0, 256);
    const { preview } = original.metadata;
    const copy = await liveblocks.createRoom(nanoid(), {
      metadata: { creatorId: user.id, email, title, ...(preview ? { preview } : {}) },
      usersAccesses: { [email]: ['room:write'] },
      defaultAccesses: [],
    });
    await liveblocks.sendYjsBinaryUpdate(copy.id, text);
    revalidatePath('/');
    return copy.id;
  });

/** A code session is a room marked `kind: 'code'`. Its join link is on from the start, but only the owner can see it. */
export const createCodeSession = async () =>
  attempt('create a code session', async () => {
    const user = await currentUser();
    if (!user) throw new AccessDenied('You must be signed in');
    const email = user.emailAddresses[0].emailAddress;
    const room = await liveblocks.createRoom(nanoid(), {
      metadata: { kind: 'code', creatorId: user.id, email, title: 'Code session', link: nanoid() },
      usersAccesses: { [email]: ['room:write'] },
      defaultAccesses: [],
    });
    revalidatePath('/');
    return room.id;
  });

const readLink = (kind: LinkKind, roomId: string) =>
  attempt(`read the ${kind} link`, async () => linkPath(kind, await roomFor(roomId, 'creator')));

const changeLink = (kind: LinkKind, roomId: string, on: boolean) =>
  attempt(`change the ${kind} link`, async () => {
    await roomFor(roomId, 'creator');
    return linkPath(kind, await liveblocks.updateRoom(roomId, { metadata: { [linkFields[kind]]: on ? nanoid() : null } }));
  });

/** Where a code session's link leads right now, or null while it is off. */
export const getJoinLink = async (roomId: string) => readLink('join', roomId);
export const getReplayLink = async (roomId: string) => readLink('replay', roomId);

/** Turns a link off, or on with a new one, and returns it. Links that were turned off never work again. */
export const setJoinLink = async (roomId: string, on: boolean) => changeLink('join', roomId, on);
export const setReplayLink = async (roomId: string, on: boolean) => changeLink('replay', roomId, on);

/** Asks the sync server for something that only a session's owner may do. */
async function askAsOwner({ id, metadata }: RoomData, method: 'POST' | 'DELETE', action = '') {
  const owner = { user: metadata.creatorId as string, name: '', color: '', role: 'owner' as const };
  const response = await fetch(`${process.env.NEXT_PUBLIC_SYNC_URL}/rooms/${id}${action}`, {
    method,
    headers: { Authorization: `Bearer ${signPass(id, owner)}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`the sync server answered ${response.status}`);
}

/** Locks a code session for everyone, for good, and turns its join link off. From then on, its page is the replay. */
export const endCodeSession = async (roomId: string) =>
  attempt('end a code session', async () => {
    const room = await roomFor(roomId, 'creator');
    // The link goes first: if locking fails, the owner can simply press End again.
    await liveblocks.updateRoom(roomId, { metadata: { link: null } });
    await askAsOwner(room, 'POST', '/end');
    await liveblocks.updateRoom(roomId, { metadata: { ended: 'yes' } });
    return true;
  });

/**
 * Lets everyone in a code session use the AI assistant, or only the host. The AI route reads this
 * from the room, so a guest can't turn it on from their own browser.
 */
export const setSessionAi = async (roomId: string, on: boolean) =>
  attempt('change who can use AI', async () => {
    const room = await roomFor(roomId, 'creator');
    if (room.metadata.kind !== 'code') throw new AccessDenied('Only code sessions have this setting');
    await liveblocks.updateRoom(roomId, { metadata: { ai: on ? 'on' : null } });
    return true;
  });

export const getDocument = async ({ roomId, userId }: { roomId: string; userId: string }) =>
  attempt('open a document', async () => {
    if (userId !== (await signedInEmail())) throw new AccessDenied('You do not have access to this document');
    const room = await liveblocks.getRoom(roomId);
    const invited = userId in room.usersAccesses;
    const linkShared = room.defaultAccesses.length > 0;
    if (!invited && !linkShared) throw new AccessDenied('You do not have access to this document');
    return parseStringify(room);
  });

export const getDocuments = async (email: string) =>
  attempt('list documents', async () => {
    if (email !== (await signedInEmail())) throw new AccessDenied('You can only list your own documents');
    // Liveblocks lists rooms in pages; a single page would hide the older documents
    const rooms = [];
    for await (const room of liveblocks.iterRooms({ userId: email }, { pageSize: 100 })) rooms.push(room);
    return parseStringify(rooms);
  });

export const updateDocument = async (roomId: string, title: string) =>
  attempt('rename a document', async () => {
    await roomFor(roomId, 'editor');
    const room = await liveblocks.updateRoom(roomId, { metadata: { title } });
    revalidatePath(`/documents/${roomId}`);
    return parseStringify(room);
  });

/**
 * The host's private notes on a code session. They are kept in the room's Liveblocks storage, which nobody
 * else can reach: guests and replay watchers only ever talk to the sync server, never to this room.
 */
export const getSessionNotes = async (roomId: string) =>
  attempt('load notes', async () => {
    await roomFor(roomId, 'creator');
    const { notes } = await liveblocks.getStorageDocument(roomId, 'json');
    return typeof notes === 'string' ? notes : '';
  });

export const saveSessionNotes = async (roomId: string, notes: string) =>
  attempt('save notes', async () => {
    await roomFor(roomId, 'creator');
    await liveblocks.mutateStorage(roomId, ({ root }) => root.set('notes', String(notes).slice(0, MAX_NOTES)));
    return true;
  });

export const getHiddenTests = async (roomId: string) =>
  attempt('load hidden tests', async () => {
    await roomFor(roomId, 'creator');
    const { hiddenTests } = await liveblocks.getStorageDocument(roomId, 'json');
    try {
      return readTests(JSON.parse(typeof hiddenTests === 'string' ? hiddenTests : '[]'));
    } catch {
      return [];
    }
  });

export const saveHiddenTests = async (roomId: string, tests: Test[]) =>
  attempt('save hidden tests', async () => {
    await roomFor(roomId, 'creator');
    await liveblocks.mutateStorage(roomId, ({ root }) => root.set('hiddenTests', JSON.stringify(readTests(tests))));
    return true;
  });

/** Saves what the card on the home page shows. */
export const savePreview = async (roomId: string, preview: string, timeline = '', people = '') =>
  attempt('save a preview', async () => {
    await roomFor(roomId, 'editor');
    const metadata = {
      preview: String(preview).slice(0, MAX_PREVIEW),
      timeline: String(timeline).slice(0, MAX_PREVIEW) || null,
      people: String(people).slice(0, MAX_PREVIEW) || null,
    };
    await liveblocks.updateRoom(roomId, { metadata });
    return true;
  });

/** Roles that can be given to someone; owning a document is handed over with transferOwnership instead. */
const SHARED_ROLES: readonly string[] = ['editor', 'commenter', 'viewer'] satisfies UserType[];

export const updateDocumentAccess = async ({ roomId, email, userType, updatedBy }: ShareDocumentParams) =>
  attempt('share a document', async () => {
    if (!SHARED_ROLES.includes(userType)) throw new AccessDenied(`Unknown role: ${userType}`);
    const existing = await roomFor(roomId, 'editor');
    if (existing.metadata.email === email) throw new AccessDenied("The owner's access cannot be changed");

    const room = await liveblocks.updateRoom(roomId, { usersAccesses: { [email]: getAccessType(userType) } });

    // Access is granted at this point. Telling the person is best-effort: a failed
    // notification or email must not make the invite look failed.
    await notifyAccessGranted({ roomId, email, userType, updatedBy });
    await inviteToSignUp(email);

    revalidatePath(`/documents/${roomId}`);
    return parseStringify(room);
  });

async function notifyAccessGranted({ roomId, email, userType, updatedBy }: ShareDocumentParams) {
  // The e2e server sets this: its constant invites would use up the Liveblocks free
  // tier's monthly notifications and leave none for real users.
  if (process.env.SKIP_ACCESS_NOTIFICATIONS === 'true') return;
  await liveblocks
    .triggerInboxNotification({
      userId: email,
      kind: '$documentAccess',
      subjectId: nanoid(),
      roomId,
      activityData: {
        userType,
        title: `You have been granted ${userType} access to the document by ${updatedBy.name}`,
        updatedBy: updatedBy.name,
        email: updatedBy.email,
      },
    })
    .catch((error) => console.log(`Access notification not sent: ${error}`));
}

/**
 * Access is stored by email, so people invited before they have an account get it
 * the moment they sign up. Email them a sign-up link so they know.
 */
async function inviteToSignUp(email: string) {
  try {
    const { data: accounts } = await (await clerkClient()).users.getUserList({ emailAddress: [email] });
    if (accounts.length > 0) return;
    const origin = (await headers()).get('origin');
    await (await clerkClient()).invitations.createInvitation({
      emailAddress: email,
      redirectUrl: origin ? `${origin}/modern-sign-up` : undefined,
    });
  } catch (error) {
    // Includes Clerk refusing a second invitation while the first is still pending.
    console.log(`Sign-up invitation not sent: ${error}`);
  }
}

export const removeCollaborator = async ({ roomId, email }: { roomId: string; email: string }) =>
  attempt('remove a collaborator', async () => {
    const existing = await roomFor(roomId, 'editor');
    if (existing.metadata.email === email) throw new AccessDenied('You cannot remove yourself from the document');
    const room = await liveblocks.updateRoom(roomId, { usersAccesses: { [email]: null } });
    revalidatePath(`/documents/${roomId}`);
    return parseStringify(room);
  });

export const updateGeneralAccess = async (roomId: string, generalAccess: GeneralAccess) =>
  attempt('change link sharing', async () => {
    if (generalAccess !== 'restricted' && !SHARED_ROLES.includes(generalAccess)) {
      throw new AccessDenied(`Unknown link access: ${generalAccess}`);
    }
    await roomFor(roomId, 'editor');
    const room = await liveblocks.updateRoom(roomId, {
      defaultAccesses: generalAccess === 'restricted' ? [] : getAccessType(generalAccess),
    });
    revalidatePath(`/documents/${roomId}`);
    return parseStringify(room);
  });

/**
 * Makes someone who already has access the owner. The previous owner stays on as an editor.
 * Owner and access change in one update, so there is never a moment when nobody owns the
 * document or the new owner cannot open it.
 */
export const transferOwnership = async ({ roomId, email }: { roomId: string; email: string }) =>
  attempt('transfer ownership', async () => {
    const room = await roomFor(roomId, 'creator');
    if (room.metadata.kind === 'code') throw new AccessDenied('Code sessions cannot change owner');
    if (email === room.metadata.email) throw new AccessDenied('You already own this document');
    if (!(email in room.usersAccesses)) throw new AccessDenied('Only someone with access can become the owner');

    // Ownership is kept by account id as well as email, so the new owner needs an account
    const { data: accounts } = await (await clerkClient()).users.getUserList({ emailAddress: [email] });
    const account = accounts.find((u) => u.emailAddresses.some((e) => e.emailAddress === email));
    if (!account) throw new AccessDenied('They need to sign up before they can own the document');

    const updated = await liveblocks.updateRoom(roomId, {
      metadata: { creatorId: account.id, email },
      usersAccesses: { [email]: getAccessType('creator'), [room.metadata.email as string]: getAccessType('editor') },
    });
    revalidatePath('/');
    revalidatePath(`/documents/${roomId}`);
    return parseStringify(updated);
  });

export const getDocumentVersions = async (roomId: string) =>
  attempt('list versions', async () => {
    await roomFor(roomId, 'editor');
    const { data } = await liveblocks.getVersionHistory(roomId);
    return parseStringify(data);
  });

export const createVersionSnapshot = async (roomId: string) =>
  attempt('save a version', async () => {
    await roomFor(roomId, 'editor');
    const snapshot = await liveblocks.createVersionHistorySnapshot(roomId);
    // Liveblocks can answer 204 "Could not create version" (e.g. edits not saved yet)
    // without throwing, so only a returned id counts. The SDK types say { data: { id } }
    // but the API returns { id }; accept both.
    const id = snapshot?.data?.id ?? (snapshot as unknown as { id?: string })?.id;
    if (!id) throw new Error(`no version created: ${JSON.stringify(snapshot)}`);
    return { id };
  });

export const deleteDocument = async (roomId: string) => {
  const deleted = await attempt('delete a document', async () => {
    const room = await roomFor(roomId, 'creator');
    // The saved code goes first: if that fails, the session is still listed and can be deleted again.
    if (room.metadata.kind === 'code') await askAsOwner(room, 'DELETE');
    await liveblocks.deleteRoom(roomId);
    revalidatePath('/');
    return true;
  });
  if (!deleted) return false;
  // redirect() works by throwing, so it must run outside attempt()'s catch.
  redirect('/');
};

import { nanoid } from 'nanoid';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, modifyAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as Y from 'yjs';
import type { CodePerson } from './codeSessions';
import { brightColors, looksLike, pickColor } from './utils';

/** What someone without an account sends to get in. */
export type Guest = { joinKey: string; guestKey: string; name: string };
/** What someone with the replay link sends to watch it. */
export type Watcher = { replayKey: string };

/** Someone who is here now, as everyone sees them. */
export type Participant = { id: string; name: string; color: string; since: number };

export type CodeState = {
  /** 'offline' means it is trying again on its own; 'refused' means there is no point. */
  status: 'joining' | 'live' | 'offline' | 'refused';
  /** The code has been loaded at least once. */
  ready: boolean;
  ended: boolean;
  /** The session has reached its size limit, so nobody can add to it. */
  full: boolean;
  role: CodePerson['role'];
  /** Our own id, and everyone here, us included. First come, first listed. */
  me: string;
  people: Participant[];
  /** Edits that are taking a while to be saved. */
  waiting: number;
};

type Pass = CodePerson & { pass: string; ticket?: string };

// The messages and close codes are described in sync-server/README.md
const DELETED = 4410;

type Incoming =
  | { type: 'update'; seq: number; id: string; data: string }
  | { type: 'ready'; role: CodePerson['role']; ended: boolean }
  | { type: 'ack'; seq: number; id: string }
  | { type: 'awareness'; data: string }
  | { type: 'ended' }
  | { type: 'error'; code: string; id?: string };

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

export type GetPass = ReturnType<typeof passRequester>;

/** Asks our server for passes, again for every reconnect. Visitors need what their link gave them; members their sign-in. */
export function passRequester(roomId: string, visitor?: Guest | Watcher) {
  let ticket: string | undefined;
  return async (): Promise<Pass | 'refused'> => {
    const response = await fetch(`/api/code-sessions/${roomId}/pass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...visitor, ticket }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 403) return 'refused';
    if (!response.ok) throw new Error(`No pass: ${response.status}`);
    const pass: Pass = await response.json();
    ticket = pass.ticket;
    return pass;
  };
}

/** Where a cursor is in the editor. Null if it points at text we don't have yet, or at nonsense. */
export function cursorIndex(text: Y.Text, position: unknown): number | null {
  try {
    const at = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(position), text.doc!);
    return at?.type === text ? at.index : null;
  } catch {
    return null;
  }
}

/** Presence comes straight from other people's browsers, and the color ends up in a style attribute. */
function cleanPresence(state: any) {
  if (!state?.user) return null;
  const { id, name, color, since } = state.user;
  const user: Participant = {
    id: String(id),
    name: String(name).slice(0, 40),
    color: brightColors.includes(color) ? color : brightColors[0],
    since: Number(since) || 0,
  };
  const { x, y, tool } = state.pointer ?? {};
  const pointer =
    Number.isFinite(x) && Number.isFinite(y) ? { x: Number(x), y: Number(y), tool: tool === 'laser' ? ('laser' as const) : ('pointer' as const) } : undefined;
  return { user, cursor: state.cursor, pointer };
}

/**
 * One browser's live connection to a code session. Yjs merges everyone's typing. This sends
 * each local edit until the sync server says it is saved, and reconnects on its own.
 */
export class CodeConnection {
  readonly doc = new Y.Doc();
  readonly presence = new Awareness(this.doc);

  private state: CodeState = { status: 'joining', ready: false, ended: false, full: false, role: 'viewer', me: '', people: [], waiting: 0 };
  private listeners = new Set<() => void>();
  private socket?: WebSocket;
  private lastSeq = 0;
  private unsaved = new Map<string, { data: Uint8Array; sentAt: number }>(); // oldest first
  private attempts = 0;
  private heardAt = 0;
  private connecting = false;
  private closed = false;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private presenceTimer?: ReturnType<typeof setTimeout>;
  private checkTimer = setInterval(() => this.checkConnection(), 1000);

  constructor(
    private readonly roomId: string,
    private readonly getPass: GetPass,
    /** The server refused an edit, so this copy no longer matches what is saved: load a fresh one. */
    private readonly startOver: (full: boolean) => void,
    full: boolean,
  ) {
    this.state.full = full;
    this.doc.on('update', this.onEdit);
    this.presence.on('update', this.onPresence);
    window.addEventListener('online', this.connect);
    window.addEventListener('pagehide', this.sayGoodbye);
    window.addEventListener('beforeunload', this.warnIfUnsaved);
    this.connect();
  }

  close() {
    if (this.closed) return;
    this.sayGoodbye();
    this.closed = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.presenceTimer);
    clearInterval(this.checkTimer);
    window.removeEventListener('online', this.connect);
    window.removeEventListener('pagehide', this.sayGoodbye);
    window.removeEventListener('beforeunload', this.warnIfUnsaved);
    this.socket?.close();
    this.doc.destroy(); // and presence with it
  }

  // For useSyncExternalStore
  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private setState(change: Partial<CodeState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  private connect = async () => {
    clearTimeout(this.retryTimer);
    if (this.closed || this.connecting || this.socket) return;
    this.connecting = true;
    const pass = await this.getPass().catch(() => undefined);
    this.connecting = false;
    if (this.closed) return;
    if (pass === 'refused') return this.setState({ status: 'refused' });
    if (!pass) return this.retry();

    if (!this.state.me) {
      this.setState({ me: pass.user });
      this.presence.setLocalStateField('user', { id: pass.user, name: pass.name, color: pass.color, since: Date.now() });
    }
    const url = (process.env.NEXT_PUBLIC_SYNC_URL as string).replace(/^http/, 'ws');
    const socket = new WebSocket(`${url}/rooms/${this.roomId}/ws`);
    this.socket = socket;
    this.heardAt = Date.now();
    socket.onopen = () => this.send({ type: 'hello', token: pass.pass, lastSeq: this.lastSeq });
    socket.onmessage = (event) => this.receive(JSON.parse(event.data));
    socket.onclose = ({ code }) => {
      this.socket = undefined;
      if (this.closed) return;
      if (code === DELETED) {
        this.setState({ status: 'refused' });
        return this.close();
      }
      this.forgetOthers();
      this.retry();
    };
  };

  private retry() {
    this.setState({ status: 'offline' });
    const wait = Math.min(500 * 2 ** this.attempts++, 10_000);
    // Spread out, so a server that restarts isn't hit by everyone at once
    this.retryTimer = setTimeout(this.connect, wait * (0.5 + Math.random() / 2));
  }

  private send(message: object) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private receive(message: Incoming) {
    this.heardAt = Date.now();
    switch (message.type) {
      case 'update':
        this.saved(message.seq, message.id);
        Y.applyUpdate(this.doc, fromBase64(message.data), this);
        break;
      case 'ack':
        this.saved(message.seq, message.id);
        break;
      case 'ready':
        if (message.ended) return this.finish();
        this.attempts = 0;
        this.setState({ status: 'live', ready: true, role: message.role });
        // Anything the server never confirmed goes again, with the same ids, so nothing is saved twice
        this.unsaved.forEach((_, id) => this.sendEdit(id));
        // As news, because others may have given us up for gone
        this.presence.setLocalState(this.presence.getLocalState());
        break;
      case 'awareness':
        applyAwarenessUpdate(this.presence, modifyAwarenessUpdate(fromBase64(message.data), cleanPresence), this);
        break;
      case 'ended':
        return this.finish();
      case 'error':
        if (message.code === 'ahead_of_server') {
          // The server lost edits that we still have, for example after restoring a backup
          this.lastSeq = 0;
          this.unsaved = new Map([[nanoid(), { data: Y.encodeStateAsUpdate(this.doc), sentAt: 0 }]]);
        } else if (message.id && !this.closed) {
          this.close();
          this.startOver(message.code === 'full');
        }
    }
  }

  /** The session is over: all that is left is its replay. */
  private finish() {
    this.setState({ ended: true });
    this.close();
  }

  /** The server has change number `seq`. After a resend the number can be an old one. */
  private saved(seq: number, id: string) {
    this.lastSeq = Math.max(this.lastSeq, seq);
    this.unsaved.delete(id);
  }

  private onEdit = (data: Uint8Array, origin: unknown) => {
    if (origin === this) return; // came from the server
    const id = nanoid();
    this.unsaved.set(id, { data, sentAt: Date.now() });
    if (this.state.status === 'live') this.sendEdit(id);
  };

  private sendEdit(id: string) {
    const edit = this.unsaved.get(id)!;
    edit.sentAt = Date.now();
    this.send({ type: 'update', id, data: toBase64(edit.data) });
  }

  private checkConnection() {
    const live = this.state.status === 'live';
    const oldest = this.unsaved.values().next().value;
    const unsavedFor = oldest ? Date.now() - oldest.sentAt : 0;
    // Both take milliseconds. After ten seconds the connection is dead, even if nobody told us.
    if ((live ? unsavedFor : Date.now() - this.heardAt) > 10_000) this.socket?.close();
    const waiting = live && unsavedFor < 1000 ? 0 : this.unsaved.size;
    if (waiting !== this.state.waiting) this.setState({ waiting });
  }

  private warnIfUnsaved = (event: BeforeUnloadEvent) => {
    if (this.unsaved.size > 0) event.preventDefault();
  };

  private onPresence = ({ added }: { added: number[] }, origin: unknown) => {
    if (this.closed) return;
    // Our own news, or someone new who doesn't know we are here
    if (origin === 'local' || added.length > 0) this.announce();
    this.avoidSharedColor();
    const people = this.everyone();
    if (JSON.stringify(people) !== JSON.stringify(this.state.people)) this.setState({ people });
  };

  /** Tells everyone where we are, at most 20 times a second. */
  private announce() {
    this.presenceTimer ??= setTimeout(() => {
      this.presenceTimer = undefined;
      this.sendPresence();
    }, 50);
  }

  private sendPresence(states?: Map<number, object>) {
    this.send({ type: 'awareness', data: toBase64(encodeAwarenessUpdate(this.presence, [this.doc.clientID], states)) });
  }

  /** Takes us off everyone's screen right away, instead of after 30 seconds of silence. */
  private sayGoodbye = () => this.sendPresence(new Map());

  private forgetOthers() {
    const others = Array.from(this.presence.getStates().keys()).filter((id) => id !== this.doc.clientID);
    removeAwarenessStates(this.presence, others, this);
    // Without this, someone who hasn't moved since would be ignored when we reconnect
    others.forEach((id) => this.presence.meta.delete(id));
  }

  /** The same person in two tabs is listed once. */
  private everyone(): Participant[] {
    const people = new Map<string, Participant>();
    this.presence.getStates().forEach(({ user }) => {
      if (user && !people.has(user.id)) people.set(user.id, user);
    });
    return Array.from(people.values()).sort((a, b) => a.since - b.since);
  }

  /** If two people's colors look alike, whoever came later takes a free one. */
  private avoidSharedColor() {
    const me = this.presence.getLocalState()?.user as Participant | undefined;
    if (!me) return;
    const others = this.everyone().filter((person) => person.id !== me.id);
    const earlier = others.filter((person) => person.since < me.since || (person.since === me.since && person.id < me.id));
    if (!earlier.some((person) => looksLike(me.color)(person.color))) return;
    const color = pickColor(me.color, others.map((person) => person.color));
    if (color !== me.color) this.presence.setLocalStateField('user', { ...me, color });
  }
}

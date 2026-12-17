/* eslint-disable no-unused-vars */
// App-wide types, available without imports.

/** Liveblocks permission sets: editors write; viewers read and show their cursor. */
declare type AccessType = ['room:write'] | ['room:read', 'room:presence:write'];
declare type RoomAccesses = Record<string, AccessType>;

declare type UserType = 'creator' | 'editor' | 'viewer';
/** Link sharing: nobody, or anyone signed in with the link as viewer/editor. */
declare type GeneralAccess = 'restricted' | 'viewer' | 'editor';

/**
 * Stored on each Liveblocks room. `email` is the owner's. Code sessions have `kind: 'code'`, a
 * `link` or `replay` id while that link is on (see lib/codeSessions.ts), `ai: 'on'` while the host lets
 * everyone use the AI assistant (see lib/codeAi.ts), and `ended` once they are over.
 * `preview` and `timeline` are for the cards on the home page (see lib/preview.ts).
 */
declare type RoomMetadata = {
  creatorId: string;
  email: string;
  title: string;
  kind?: 'code';
  link?: string;
  replay?: string;
  ended?: 'yes';
  ai?: 'on';
  preview?: string;
  timeline?: string;
  /** Who typed in a code session, for the faces on its card (see lib/preview.ts). */
  people?: string;
};

declare type User = {
  id: string;
  name: string;
  email: string;
  avatar: string;
  color: string;
  userType?: UserType;
};

declare type SearchParamProps = {
  params: Promise<Record<string, string>>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

declare type CreateDocumentParams = { userId: string; email: string };
declare type ShareDocumentParams = { roomId: string; email: string; userType: UserType; updatedBy: User };

declare type CollaborativeRoomProps = {
  roomId: string;
  roomMetadata: RoomMetadata;
  users: User[];
  currentUserType: UserType;
  generalAccess: GeneralAccess;
  /** Whether the server can run the AI writing assistant (see lib/ai.ts). */
  aiEnabled?: boolean;
};

declare type ShareDocumentDialogProps = {
  roomId: string;
  collaborators: User[];
  creatorId: string;
  currentUserType: UserType;
  generalAccess: GeneralAccess;
};

declare type CollaboratorProps = { roomId: string; email: string; creatorId: string; collaborator: User; user: User };
declare type UserTypeSelectorParams = {
  userType: string;
  setUserType: React.Dispatch<React.SetStateAction<UserType>>;
  onClickHandler?: (value: string) => void;
};
declare type HeaderProps = { children: React.ReactNode; className?: string };
declare type AddDocumentBtnProps = { userId: string; email: string };
declare type DeleteModalProps = { roomId: string };

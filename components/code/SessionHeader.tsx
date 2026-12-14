import Image from 'next/image';
import Link from 'next/link';
import DocumentTitle from '../DocumentTitle';

type Props = {
  roomId: string;
  title: string;
  canRename: boolean;
  onRenamed?: (title: string) => void;
  /** Guests would lose the session by leaving through the logo. */
  hasHome: boolean;
  /** A line under the title. */
  note: React.ReactNode;
  /** Buttons on the right. */
  children?: React.ReactNode;
};

/** The bar above a live session and above its replay. */
export default function SessionHeader({ roomId, title, canRename, onRenamed = () => {}, hasHome, note, children }: Props) {
  const logo = <Image src="/assets/icons/logo-icon.svg" alt="" width={34} height={34} />;
  return (
    <header className="col-span-full flex min-h-16 items-center gap-3 px-4 py-3 sm:gap-4 sm:px-5 [@media(max-height:500px)]:min-h-12 [@media(max-height:500px)]:py-1">
      {hasHome ? <Link href="/" aria-label="LiveDocs home" className="-m-1.5 p-1.5">{logo}</Link> : logo}
      <div className="min-w-0 flex-1">
        {canRename ? (
          <DocumentTitle roomId={roomId} initialTitle={title} canEdit onRenamed={onRenamed} />
        ) : (
          <h1 className="document-title">{title}</h1>
        )}
        <p className="truncate text-[13px] text-blue-100/70">{note}</p>
      </div>
      {children}
    </header>
  );
}

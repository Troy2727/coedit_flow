import Image from 'next/image';
import { brightColors, cn } from '@/lib/utils';

/** A person's own photo, or else the face that goes with their color. Colors differ within a session, so faces do too. */
export const faceOf = (color: string, photo?: string) => photo ?? `/assets/faces/${brightColors.indexOf(color) + 1}.webp`;

/** The face in a circle. */
export default function Avatar({ color, ring = color, photo, className }: {
  color: string;
  ring?: string;
  photo?: string;
  className?: string;
}) {
  return (
    <Image
      src={faceOf(color, photo)}
      alt=""
      width={96}
      height={96}
      unoptimized={!photo}
      className={cn('size-6 shrink-0 rounded-full border-2 object-cover', className)}
      style={{ borderColor: ring }}
    />
  );
}

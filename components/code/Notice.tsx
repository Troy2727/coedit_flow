/** A whole page that only has something to say, such as that a link doesn't work. */
export default function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-3 px-5 text-center">
      <h1 className="text-28-semibold">{title}</h1>
      <p className="max-w-[44ch] text-blue-100">{children}</p>
    </main>
  );
}

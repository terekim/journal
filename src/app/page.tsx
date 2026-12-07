import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-6 py-24">
      <h1 className="font-serif text-4xl leading-tight sm:text-5xl">A journal that writes back.</h1>
      <p className="mt-6 font-serif text-xl text-ink-soft">
        Write tonight. Wake up understanding yourself a little better.
      </p>
      <Link
        href="/lab"
        className="mt-12 self-start rounded-full bg-ink px-6 py-3 text-paper"
      >
        Open the letter lab
      </Link>
    </main>
  );
}

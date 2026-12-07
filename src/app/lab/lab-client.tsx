"use client";

import { useState } from "react";

type Saved = {
  id: string;
  savedAt: string;
  promptVersion: string;
  entry: string;
  letter: string;
  kept: boolean;
  note: string;
};

const STORAGE_KEY = "letter-lab:v1";

function loadSaved(): Saved[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as Saved[];
  } catch {
    return [];
  }
}

export default function LetterLab() {
  const [name, setName] = useState(() => localStorage.getItem("letter-lab:name") ?? "");
  const [entry, setEntry] = useState("");
  const [letter, setLetter] = useState<{ text: string; promptVersion: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<Saved[]>(loadSaved);
  const [justSaved, setJustSaved] = useState(false);

  function persist(next: Saved[]) {
    setSaved(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }

  async function writeBack() {
    setLoading(true);
    setError(null);
    setLetter(null);
    setNote("");
    setJustSaved(false);
    localStorage.setItem("letter-lab:name", name);
    try {
      const res = await fetch("/api/letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entry,
          name,
          writtenAt: new Date().toLocaleString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          }),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
      setLetter({ text: data.letter, promptVersion: data.promptVersion });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  function save(kept: boolean) {
    if (!letter) return;
    persist([
      {
        id: crypto.randomUUID(),
        savedAt: new Date().toISOString(),
        promptVersion: letter.promptVersion,
        entry,
        letter: letter.text,
        kept,
        note: note.trim(),
      },
      ...saved,
    ]);
    setJustSaved(true);
  }

  function exportAll() {
    const blob = new Blob([JSON.stringify(saved, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `letter-lab-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const kept = saved.filter((s) => s.kept);
  const flagged = saved.filter((s) => !s.kept);

  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-16">
      <header className="mb-10">
        <p className="text-xs uppercase tracking-[0.2em] text-ink-soft">Letter lab</p>
        <h1 className="mt-2 font-serif text-3xl">Write tonight.</h1>
        <p className="mt-2 text-ink-soft">
          Paste or write an entry. A letter comes back. Keep the ones you would actually keep, and
          note what felt off about the rest.
        </p>
      </header>

      <section className="space-y-4">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name (optional)"
          className="w-full rounded-md border border-line bg-paper-raised px-4 py-2 outline-none focus:border-ink-soft"
        />
        <textarea
          value={entry}
          onChange={(e) => setEntry(e.target.value)}
          placeholder="What happened today? What's on your mind?"
          rows={12}
          className="w-full resize-y rounded-md border border-line bg-paper-raised px-4 py-3 font-serif text-lg leading-relaxed outline-none focus:border-ink-soft"
        />
        <div className="flex items-center justify-between">
          <span className="text-sm text-ink-soft">{entry.trim().split(/\s+/).filter(Boolean).length} words</span>
          <button
            onClick={writeBack}
            disabled={loading || !entry.trim()}
            className="rounded-full bg-ink px-6 py-2 text-paper transition disabled:opacity-40"
          >
            {loading ? "Writing back…" : "Send entry"}
          </button>
        </div>
      </section>

      {error && <p className="mt-8 rounded-md bg-red-50 p-4 text-red-800">{error}</p>}

      {loading && (
        <p className="mt-12 text-center font-serif italic text-ink-soft">
          Someone is reading your entry slowly…
        </p>
      )}

      {letter && (
        <section className="mt-12">
          <article className="letter rounded-sm bg-paper-raised px-8 py-10 shadow-[0_1px_3px_rgba(60,40,20,0.12),0_12px_32px_rgba(60,40,20,0.08)] sm:px-12">
            {letter.text.split(/\n{2,}/).map((p, i) => (
              <p key={i} className="whitespace-pre-line">
                {p}
              </p>
            ))}
          </article>

          {justSaved ? (
            <p className="mt-6 text-center text-ink-soft">Saved. Write another whenever you like.</p>
          ) : (
            <div className="mt-6 space-y-3">
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional: what felt true, what felt off, any phrase that sounded generic"
                rows={3}
                className="w-full rounded-md border border-line bg-paper-raised px-4 py-2 text-sm outline-none focus:border-ink-soft"
              />
              <div className="flex gap-3">
                <button
                  onClick={() => save(true)}
                  className="flex-1 rounded-full bg-ink px-5 py-2 text-paper"
                >
                  Keep in drawer
                </button>
                <button
                  onClick={() => save(false)}
                  className="flex-1 rounded-full border border-ink px-5 py-2"
                >
                  Not one I&apos;d keep
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {saved.length > 0 && (
        <section className="mt-20 border-t border-line pt-8">
          <div className="flex items-baseline justify-between">
            <h2 className="font-serif text-xl">The drawer</h2>
            <button onClick={exportAll} className="text-sm text-ink-soft underline">
              Export all ({saved.length})
            </button>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            {kept.length} kept, {flagged.length} not kept. Export and share the file so we can tune
            the voice together.
          </p>
          <ul className="mt-6 space-y-4">
            {saved.map((s) => (
              <li key={s.id} className="rounded-md border border-line p-4">
                <details>
                  <summary className="cursor-pointer text-sm">
                    <span className={s.kept ? "text-ink" : "text-ink-soft line-through"}>
                      {s.kept ? "Kept" : "Not kept"}
                    </span>
                    <span className="text-ink-soft">
                      {" "}
                      · {new Date(s.savedAt).toLocaleDateString()} · {s.promptVersion} ·{" "}
                      {s.entry.slice(0, 60)}
                      {s.entry.length > 60 ? "…" : ""}
                    </span>
                  </summary>
                  <div className="letter mt-4 text-base">
                    {s.letter.split(/\n{2,}/).map((p, i) => (
                      <p key={i} className="whitespace-pre-line">
                        {p}
                      </p>
                    ))}
                  </div>
                  {s.note && <p className="mt-3 text-sm italic text-ink-soft">Note: {s.note}</p>}
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

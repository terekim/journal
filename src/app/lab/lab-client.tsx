"use client";

import { useState } from "react";

// A correspondence: the entry, then letters and replies, oldest first.
type Turn = { role: "letter" | "reply"; text: string; brief?: unknown };

type Form = "letter" | "haiku";

type Correspondence = {
  id: string;
  form?: Form; // missing on older saves means letter
  startedAt: string;
  promptVersion: string;
  entry: string;
  thread: Turn[];
  // Letters: kept or answered. Haiku (blueprint): Save or Discard, no write back.
  kept: boolean;
  discarded?: boolean;
};

const STORAGE_KEY = "letter-lab:v2";

function loadAll(): Correspondence[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as Correspondence[];
  } catch {
    return [];
  }
}

function answered(c: Correspondence) {
  return c.thread.some((t) => t.role === "reply");
}

function Letter({ text, haiku }: { text: string; haiku?: boolean }) {
  if (haiku) {
    return (
      <p className="whitespace-pre-line text-center text-2xl leading-loose">{text}</p>
    );
  }
  return (
    <>
      {text.split(/\n{2,}/).map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p}
        </p>
      ))}
    </>
  );
}

export default function LetterLab() {
  const [name, setName] = useState(() => localStorage.getItem("letter-lab:name") ?? "");
  const [entry, setEntry] = useState("");
  const [form, setForm] = useState<Form>("haiku");
  const [reply, setReply] = useState("");
  const [all, setAll] = useState<Correspondence[]>(loadAll);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = all.find((c) => c.id === currentId) ?? null;

  function persist(next: Correspondence[]) {
    setAll(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }

  function update(id: string, fn: (c: Correspondence) => Correspondence) {
    persist(all.map((c) => (c.id === id ? fn(c) : c)));
  }

  async function request(body: object) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          form: (body as { form?: Form }).form ?? form,
          writtenAt: new Date().toLocaleString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          }),
          ...body,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
      return data as { letter: string; promptVersion: string; brief?: unknown };
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function sendEntry() {
    localStorage.setItem("letter-lab:name", name);
    const data = await request({ entry });
    if (!data) return;
    const c: Correspondence = {
      id: crypto.randomUUID(),
      form,
      startedAt: new Date().toISOString(),
      promptVersion: data.promptVersion,
      entry,
      thread: [{ role: "letter", text: data.letter, brief: data.brief }],
      kept: false,
    };
    persist([c, ...all]);
    setCurrentId(c.id);
    setReply("");
  }

  async function sendReply() {
    if (!current) return;
    const thread: Turn[] = [...current.thread, { role: "reply", text: reply.trim() }];
    const data = await request({
      entry: current.entry,
      thread: thread.map(({ role, text }) => ({ role, text })),
      form: current.form ?? "letter",
    });
    if (!data) return;
    update(current.id, (c) => ({
      ...c,
      thread: [...thread, { role: "letter", text: data.letter, brief: data.brief }],
    }));
    setReply("");
  }

  function startNew() {
    setCurrentId(null);
    setEntry("");
    setReply("");
    setError(null);
  }

  function exportAll() {
    const blob = new Blob([JSON.stringify(all, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `letter-lab-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const drawer = all.filter((c) => c.kept || answered(c));
  const lastTurn = current?.thread[current.thread.length - 1];

  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-16">
      <header className="mb-10">
        <p className="text-xs uppercase tracking-[0.2em] text-ink-soft">Letter lab</p>
        <h1 className="mt-2 font-serif text-3xl">Write tonight.</h1>
        <p className="mt-2 text-ink-soft">
          Write an entry and a haiku comes back. Save it to your anthology or discard it. That is the
          only feedback there is.
        </p>
      </header>

      {!current && (
        <section className="space-y-4">
          <div className="flex gap-2" role="radiogroup" aria-label="Form of the reply">
            {(["haiku", "letter"] as const).map((f) => (
              <button
                key={f}
                role="radio"
                aria-checked={form === f}
                onClick={() => setForm(f)}
                className={`rounded-full border px-4 py-1 text-sm capitalize ${
                  form === f ? "border-ink bg-ink text-paper" : "border-line text-ink-soft"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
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
            <span className="text-sm text-ink-soft">
              {entry.trim().split(/\s+/).filter(Boolean).length} words
            </span>
            <button
              onClick={sendEntry}
              disabled={loading || !entry.trim()}
              className="rounded-full bg-ink px-6 py-2 text-paper transition disabled:opacity-40"
            >
              {loading ? "Writing back…" : "Send entry"}
            </button>
          </div>
        </section>
      )}

      {error && <p className="mt-8 rounded-md bg-red-50 p-4 text-red-800">{error}</p>}

      {current && (
        <section>
          <div className="mb-6 rounded-md border border-line px-4 py-3 text-sm text-ink-soft">
            <span className="uppercase tracking-wider">Your entry</span>
            <p className="mt-1 line-clamp-3 font-serif text-base text-ink">{current.entry}</p>
          </div>

          <div className="space-y-6">
            {current.thread.map((t, i) =>
              t.role === "letter" ? (
                <article
                  key={i}
                  className="letter rounded-sm bg-paper-raised px-8 py-10 shadow-[0_1px_3px_rgba(60,40,20,0.12),0_12px_32px_rgba(60,40,20,0.08)] sm:px-12"
                >
                  <Letter text={t.text} haiku={current.form === "haiku"} />
                </article>
              ) : (
                <article key={i} className="letter ml-8 border-l-2 border-line pl-6 text-ink-soft">
                  <Letter text={t.text} />
                </article>
              ),
            )}
          </div>

          {loading && (
            <p className="mt-8 text-center font-serif italic text-ink-soft">
              Someone is reading slowly…
            </p>
          )}

          {!loading && current.form === "haiku" && (
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {current.kept ? (
                <p className="text-ink-soft">Saved to your anthology.</p>
              ) : (
                <>
                  <button
                    onClick={() => update(current.id, (c) => ({ ...c, kept: true }))}
                    className="rounded-full bg-ink px-8 py-2 text-paper"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => {
                      update(current.id, (c) => ({ ...c, discarded: true }));
                      startNew();
                    }}
                    className="rounded-full border border-ink px-8 py-2"
                  >
                    Discard
                  </button>
                </>
              )}
              {current.kept && (
                <button onClick={startNew} className="text-sm text-ink-soft underline">
                  Write a new entry
                </button>
              )}
            </div>
          )}

          {!loading && current.form !== "haiku" && lastTurn?.role === "letter" && (
            <div className="mt-8 space-y-3">
              <textarea
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Write back…"
                rows={5}
                className="w-full resize-y rounded-md border border-line bg-paper-raised px-4 py-3 font-serif text-lg leading-relaxed outline-none focus:border-ink-soft"
              />
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={sendReply}
                  disabled={!reply.trim()}
                  className="rounded-full bg-ink px-6 py-2 text-paper transition disabled:opacity-40"
                >
                  Write back
                </button>
                <button
                  onClick={() => update(current.id, (c) => ({ ...c, kept: !c.kept }))}
                  className="rounded-full border border-ink px-6 py-2"
                >
                  {current.kept ? "In your drawer ✓" : "Keep in drawer"}
                </button>
                <button onClick={startNew} className="ml-auto text-sm text-ink-soft underline">
                  Write a new entry
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {drawer.length > 0 && (
        <section className="mt-20 border-t border-line pt-8">
          <div className="flex items-baseline justify-between">
            <h2 className="font-serif text-xl">Your anthology</h2>
            <button onClick={exportAll} className="text-sm text-ink-soft underline">
              Export all ({all.length})
            </button>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            Haikus you saved, and letters you kept or answered. Export and share the file so we can tune the voice
            together. The export also includes discarded ones, since that is a signal too.
          </p>
          <ul className="mt-6 space-y-4">
            {drawer.map((c) => (
              <li key={c.id} className="rounded-md border border-line p-4">
                <details>
                  <summary className="cursor-pointer text-sm">
                    <span>
                      {[c.form === "haiku" ? "Haiku" : "Letter", c.kept && (c.form === "haiku" ? "Saved" : "Kept"), answered(c) && "Answered"]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <span className="text-ink-soft">
                      {" "}
                      · {new Date(c.startedAt).toLocaleDateString()} · {c.promptVersion} ·{" "}
                      {c.entry.slice(0, 60)}
                      {c.entry.length > 60 ? "…" : ""}
                    </span>
                  </summary>
                  <div className="mt-4 space-y-4">
                    {c.thread.map((t, i) => (
                      <div
                        key={i}
                        className={
                          t.role === "letter"
                            ? "letter text-base"
                            : "letter ml-6 border-l-2 border-line pl-4 text-base text-ink-soft"
                        }
                      >
                        <Letter text={t.text} haiku={c.form === "haiku"} />
                      </div>
                    ))}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

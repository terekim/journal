import { writeLetter, type ThreadTurn } from "@/lib/letter";
import { writeHaiku } from "@/lib/haiku";

const MAX_ENTRY_CHARS = 20000;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const { entry, name, writtenAt, thread, form } = (body ?? {}) as Record<string, unknown>;
  if (typeof entry !== "string") {
    return Response.json({ error: "Missing entry." }, { status: 400 });
  }
  if (entry.length > MAX_ENTRY_CHARS) {
    return Response.json({ error: "Entry is too long for the lab." }, { status: 413 });
  }

  if (thread !== undefined) {
    const ok =
      Array.isArray(thread) &&
      thread.length <= 40 &&
      thread.every(
        (t) =>
          t &&
          (t.role === "letter" || t.role === "reply") &&
          typeof t.text === "string" &&
          t.text.length <= MAX_ENTRY_CHARS,
      );
    if (!ok) return Response.json({ error: "Invalid thread." }, { status: 400 });
  }

  if (form === "haiku" && thread !== undefined) {
    return Response.json({ error: "Haikus are not written back to." }, { status: 400 });
  }

  const result =
    form === "haiku"
      ? await writeHaiku({ entry })
      : await writeLetter({
          entry,
          name: typeof name === "string" ? name : undefined,
          writtenAt: typeof writtenAt === "string" ? writtenAt : undefined,
          thread: thread as ThreadTurn[] | undefined,
        });

  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json({
    letter: result.letter,
    promptVersion: result.promptVersion,
    ...("brief" in result && "survivors" in result
      ? { brief: result.brief, survivors: result.survivors }
      : {}),
  });
}

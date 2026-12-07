import { writeLetter } from "@/lib/letter";

const MAX_ENTRY_CHARS = 20000;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const { entry, name, writtenAt } = (body ?? {}) as Record<string, unknown>;
  if (typeof entry !== "string") {
    return Response.json({ error: "Missing entry." }, { status: 400 });
  }
  if (entry.length > MAX_ENTRY_CHARS) {
    return Response.json({ error: "Entry is too long for the lab." }, { status: 413 });
  }

  const result = await writeLetter({
    entry,
    name: typeof name === "string" ? name : undefined,
    writtenAt: typeof writtenAt === "string" ? writtenAt : undefined,
  });

  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json({ letter: result.letter, promptVersion: result.promptVersion });
}

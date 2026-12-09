// Haiku Journal on Cloudflare: one passphrase lock, one Durable Object that keeps the
// entries in SQLite and writes cards in the background (alarm), and Workers AI for the
// drawing on the card back. The poem comes from src/lib/word-poem.ts (listener, then a blind poet).
import { DurableObject } from "cloudflare:workers";
import Anthropic from "@anthropic-ai/sdk";
import { WORD_POEM_LABEL, writeWordPoem } from "../src/lib/word-poem.ts";

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
// The session cookie is derived from the passphrase, so changing it signs every device out.
const sessionToken = (env) => hmac(env.JOURNAL_PASSWORD, "haiku-journal-session-v1");
async function unlocked(req, env) {
  if (!env.JOURNAL_PASSWORD) return false;
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)hj=([a-f0-9]{64})/);
  return !!m && same(m[1], await sessionToken(env));
}
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const COOKIE = "Path=/; HttpOnly; Secure; SameSite=Lax";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);

    if (url.pathname === "/api/login" && req.method === "POST") {
      if (!env.JOURNAL_PASSWORD || !env.JOURNAL_ANTHROPIC_KEY) return json({ error: "not_set_up" }, 503);
      const { password } = await req.json().catch(() => ({}));
      const ok =
        typeof password === "string" &&
        same(await hmac(env.JOURNAL_PASSWORD, "pw:" + password), await hmac(env.JOURNAL_PASSWORD, "pw:" + env.JOURNAL_PASSWORD));
      if (!ok) {
        await new Promise((r) => setTimeout(r, 1500));
        return json({ error: "wrong" }, 401);
      }
      return json({ ok: true }, 200, { "set-cookie": `hj=${await sessionToken(env)}; ${COOKIE}; Max-Age=31536000` });
    }
    if (url.pathname === "/api/logout" && req.method === "POST") return json({ ok: true }, 200, { "set-cookie": `hj=; ${COOKIE}; Max-Age=0` });
    if (!(await unlocked(req, env))) return json({ error: "locked" }, 401);
    return env.JOURNAL.get(env.JOURNAL.idFromName("me")).fetch(req);
  },
};

// ---- Drawing for the card back. DRAFT prompts by Claude, not Terence's tested text. ----
const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const STYLE =
  "minimal sumi-e ink brush drawing, black ink on off-white paper, simple confident brush strokes, lots of empty white space, quiet, no text, no color";
const SCENE_PROMPT = (h) => `Here is a haiku:

${h}

Describe one picture that shows it, for an illustrator. Name every concrete thing the haiku mentions, literally and in plain words (for example, "shutters" on a street at night are metal roll-down shop shutters), arranged in one scene, with the last line's image in front. One or two sentences. No feelings, no symbolism, no text in the picture. Reply with the description only.`;

async function describeScene(env, haiku) {
  const client = new Anthropic({ apiKey: env.JOURNAL_ANTHROPIC_KEY });
  const r = await client.messages.create({ model: "claude-haiku-5-5", max_tokens: 2000, messages: [{ role: "user", content: SCENE_PROMPT(haiku) }] });
  return r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(" ").replace(/\s+/g, " ").trim().slice(0, 600);
}

// ---- Claude's honest take, shown on a card beside the poem. DRAFT prompt by Claude, not Terence's tested text. ----
const TAKE_MODEL = "claude-haiku-5-5";
const TAKE_PROMPT = (h) => `Here is a short poem:

${h}

Read it as an honest reader: kind, but frank, with no flattery.
Reply with exactly these two lines:
reading: in two or three plain sentences, what the poem says and what it seems to mean underneath.
rating: a whole number from 1 to 10, where 5 is an ordinary poem, then a colon and one sentence on why.`;

async function readPoem(env, haiku) {
  const client = new Anthropic({ apiKey: env.JOURNAL_ANTHROPIC_KEY });
  const r = await client.beta.messages.create({
    model: TAKE_MODEL, max_tokens: 2000, output_config: { effort: "low" },
    messages: [{ role: "user", content: TAKE_PROMPT(haiku) }],
  });
  const t = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
  const reading = t.match(/reading:\s*(.+)/i)?.[1]?.trim();
  const m = t.match(/rating:\s*(\d+)\s*(?:\/\s*10)?\s*[:.,\u2013\u2014-]?\s*(.*)/i);
  if (!reading || !m) throw new Error("could not read the take");
  return { reading: reading.slice(0, 800), rating: Math.max(1, Math.min(10, Number(m[1]))), why: m[2].trim().slice(0, 400) };
}

export class Journal extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS entries(
      key TEXT PRIMARY KEY, text TEXT NOT NULL, created_at INTEGER NOT NULL, of TEXT,
      status TEXT NOT NULL, haiku TEXT, brief TEXT, version TEXT, survivors INTEGER, made_at INTEGER,
      decision TEXT, decided_at INTEGER, image BLOB, image_status TEXT, scene TEXT, error TEXT)`);
    this.sql.exec("CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT)");
    for (const c of ["take TEXT", "take_status TEXT"]) try { this.sql.exec(`ALTER TABLE entries ADD COLUMN ${c}`); } catch (x) {}
  }

  setting(k, fallback) {
    const r = this.sql.exec("SELECT v FROM settings WHERE k = ?", k).toArray()[0];
    return r ? JSON.parse(r.v) : fallback;
  }
  row(key) {
    return this.sql.exec("SELECT * FROM entries WHERE key = ?", key).toArray()[0];
  }

  async fetch(req) {
    const { pathname: p } = new URL(req.url);
    const m = req.method;
    let hit;
    if (p === "/api/state" && m === "GET") {
      return json({ entries: this.list(), settings: { drawings: this.setting("drawings", true) } });
    }
    if (p === "/api/entries" && m === "POST") {
      const { text } = await req.json().catch(() => ({}));
      const t = [...String(text ?? "").trim()].slice(0, 100).join("").trim(); // a word or a phrase, 100 characters at most
      if (!t) return json({ error: "empty" }, 400);
      return json({ key: await this.add(t, null, Date.now()) });
    }
    if ((hit = p.match(/^\/api\/entries\/(e\d+)\/(decision|another|retry|take)$/)) && m === "POST") {
      const [, key, act] = hit;
      const e = this.row(key);
      if (!e) return json({ error: "missing" }, 404);
      if (act === "decision") {
        const { decision } = await req.json().catch(() => ({}));
        if (!["saved", "discarded", "seen", "undo"].includes(decision)) return json({ error: "bad decision" }, 400);
        // "undo" takes back a discard, so the card comes back undecided.
        if (decision === "undo") this.sql.exec("UPDATE entries SET decision = NULL, decided_at = NULL WHERE key = ? AND decision = 'discarded'", key);
        else this.sql.exec("UPDATE entries SET decision = ?, decided_at = ? WHERE key = ?", decision, Date.now(), key);
        return json({ ok: true });
      }
      if (act === "another") return json({ key: await this.add(e.text, e.of || e.key, e.created_at) });
      if (act === "take") {
        if (e.status === "ready" && e.take_status !== "done") this.sql.exec("UPDATE entries SET take_status = 'pending' WHERE key = ?", key);
        await this.kick();
        return json({ ok: true });
      }
      if (e.status === "failed") this.sql.exec("UPDATE entries SET status = 'pending', error = NULL WHERE key = ?", key);
      if (e.status === "ready" && e.image_status === "failed") this.sql.exec("UPDATE entries SET image_status = 'pending' WHERE key = ?", key);
      await this.kick();
      return json({ ok: true });
    }
    if ((hit = p.match(/^\/api\/image\/(e\d+)$/)) && m === "GET") {
      const r = this.sql.exec("SELECT image FROM entries WHERE key = ?", hit[1]).toArray()[0];
      if (!r || !r.image) return new Response("not found", { status: 404 });
      return new Response(r.image, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable" } });
    }
    if (p === "/api/settings" && m === "POST") {
      const { drawings } = await req.json().catch(() => ({}));
      this.sql.exec("INSERT OR REPLACE INTO settings(k, v) VALUES('drawings', ?)", JSON.stringify(!!drawings));
      if (drawings) {
        this.sql.exec(`UPDATE entries SET image_status = 'pending'
          WHERE status = 'ready' AND image IS NULL AND image_status IS NULL AND (decision IS NULL OR decision = 'saved')`);
        await this.kick();
      }
      return json({ ok: true });
    }
    return json({ error: "not found" }, 404);
  }

  async add(text, of, createdAt) {
    let n = Date.now();
    while (this.row("e" + n)) n++;
    const key = "e" + n;
    this.sql.exec("INSERT INTO entries(key, text, created_at, of, status) VALUES(?, ?, ?, ?, 'pending')", key, text, createdAt, of);
    await this.kick();
    return key;
  }

  list() {
    return this.sql
      .exec(`SELECT key, text, created_at, of, status, haiku, brief, version, decision, image_status, error, take, take_status,
             image IS NOT NULL AS has_image FROM entries ORDER BY created_at DESC, key DESC`)
      .toArray()
      .map((r) => ({ ...r, brief: r.brief ? JSON.parse(r.brief) : null, take: r.take ? JSON.parse(r.take) : null, has_image: !!r.has_image }));
  }

  async kick() {
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + 50);
  }

  // One job per run: write a pending card first, else draw a pending picture, else read a poem. Then go again if more wait.
  async alarm() {
    const card = this.sql.exec("SELECT * FROM entries WHERE status = 'pending' ORDER BY key LIMIT 1").toArray()[0];
    const pic = card ? null : this.sql.exec("SELECT * FROM entries WHERE status = 'ready' AND image_status = 'pending' ORDER BY key LIMIT 1").toArray()[0];
    const tk = card || pic ? null : this.sql.exec("SELECT * FROM entries WHERE status = 'ready' AND take_status = 'pending' ORDER BY key LIMIT 1").toArray()[0];
    if (card) await this.write(card);
    else if (pic) await this.draw(pic);
    else if (tk) await this.read(tk);
    const left = this.sql
      .exec(`SELECT COUNT(*) AS n FROM entries WHERE status = 'pending'
             OR (status = 'ready' AND (image_status = 'pending' OR take_status = 'pending'))`)
      .toArray()[0].n;
    if (left) await this.ctx.storage.setAlarm(Date.now() + 50);
  }

  async write(e) {
    let r;
    try {
      // The poet remembers recent poems so images do not repeat.
      const recent = this.sql
        .exec("SELECT haiku FROM entries WHERE status = 'ready' AND haiku IS NOT NULL ORDER BY made_at DESC LIMIT 30")
        .toArray()
        .map((x) => x.haiku);
      r = await writeWordPoem({ word: e.text, recent, apiKey: this.env.JOURNAL_ANTHROPIC_KEY });
    } catch (x) {
      r = { ok: false, error: String(x?.message ?? x) };
    }
    if (!r.ok) {
      this.sql.exec("UPDATE entries SET status = 'failed', error = ? WHERE key = ?", r.error || "failed", e.key);
      return;
    }
    const crisis = !!r.crisis;
    const brief = r.brief || {};
    const draw = !crisis && this.setting("drawings", true);
    this.sql.exec(
      `UPDATE entries SET status = ?, haiku = ?, brief = ?, version = ?, survivors = ?, made_at = ?, error = NULL, image_status = ?, take = NULL, take_status = ?
       WHERE key = ?`,
      crisis ? "crisis" : "ready", r.poem, JSON.stringify(brief), WORD_POEM_LABEL, 0, Date.now(),
      draw ? "pending" : null, crisis ? null : "pending", e.key,
    );
  }

  async draw(e) {
    try {
      const scene = await describeScene(this.env, e.haiku);
      const out = await this.env.AI.run(IMAGE_MODEL, { prompt: `${scene} ${STYLE}`, steps: 8 });
      if (!out?.image) throw new Error("no image returned");
      const bytes = Uint8Array.from(atob(out.image), (c) => c.charCodeAt(0));
      this.sql.exec("UPDATE entries SET image = ?, image_status = 'done', scene = ? WHERE key = ?", bytes.buffer, scene, e.key);
    } catch (x) {
      this.sql.exec("UPDATE entries SET image_status = 'failed', error = ? WHERE key = ?", "drawing: " + String(x?.message ?? x), e.key);
    }
  }

  async read(e) {
    try {
      const t = await readPoem(this.env, e.haiku);
      this.sql.exec("UPDATE entries SET take = ?, take_status = 'done' WHERE key = ?", JSON.stringify(t), e.key);
    } catch (x) {
      this.sql.exec("UPDATE entries SET take_status = 'failed' WHERE key = ?", e.key);
    }
  }
}

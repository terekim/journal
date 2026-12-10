// Small Truths (formerly Haiku Journal) on Cloudflare: one passphrase lock, one Durable Object that keeps the
// entries in SQLite and writes cards in the background (alarm), and Workers AI for the
// drawing on the card back. The poem comes from src/lib/word-poem.ts (crisis check, then the poet).
import { DurableObject } from "cloudflare:workers";
import Anthropic from "@anthropic-ai/sdk";
import { WORD_POEM_LABEL, writeWordPoem } from "../src/lib/word-poem.ts";
import { WORD_POEM_VERSION } from "../src/lib/prompts/word-poem.ts";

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
// One drawing per card per style, so the same poem can be seen in each. "ink" is the original look.
const STYLES = {
  ink: "minimal sumi-e ink brush drawing, black ink on plain white paper, no background color, simple confident brush strokes, lots of empty white space, quiet, no text, no color, no signature",
  // Pen and wash, drawn by FLUX.2 [klein] from a reference Terence made with Gemini (worker/public/refs/SOURCES.md).
  penwash: "a quick, loose, whimsical pen and ink sketch with a few splashes of transparent watercolor wash, in the spirit of the reference drawings: very few lines, fast, wobbly and scratchy, crooked simplified shapes with a little playful exaggeration, not realistic, not accurate, outlines only, no hatching, no cross-hatching, no shading lines, deliberately unfinished, as if dashed off in under a minute, a few loose pale blobs of color that spill past the lines, warm, playful and a little mischievous, the subject small with most of the plain white paper left empty, no background color, no text, no letters, no signature. Draw only the scene below, not the teacup, the dog, the umbrella or the hand in the references:",
  brush: "bold black brush ink drawing, thick expressive dry brush strokes, few simple shapes, flat black ink on plain white paper, no background color, modern hand drawn editorial illustration, lots of empty space, no color, no text, no letters, no signature",
  // Line is drawn by FLUX.2 [klein] with two public domain Caldecott drawings as references (worker/public/refs).
  line: "a loose lively pen and ink line drawing in the style of the reference drawings: quick confident nib lines, a little scratchy, light and playful, black ink line only, no shading washes, the subject small with most of the plain white paper left empty, no background color, no color, no text, no letters, no signature. Draw only this, not the people or animals in the references:",
  watercolor: "loose minimal hand painted watercolor, simple flat shapes, a few pale washes of muted blue and one small warm accent, wet bleeding edges, not realistic, not glossy, not digital, one small focal point, most of the plain white paper left empty, no background color, calm and airy, no outlines, no text, no letters, no signature",
};
const REF_MODEL = "@cf/black-forest-labs/flux-2-klein-4b"; // 4B: about 115 neurons a drawing vs about 1,400 for 9B, so about 85 a day on the free plan
// Styles drawn from reference drawings, all public domain; see worker/public/refs/SOURCES.md.
const REFS = {
  line: ["/refs/caldecott-42954.jpg", "/refs/caldecott-66608.jpg"],
  penwash: ["/refs/chatgpt-teacup.jpg", "/refs/chatgpt-dog.jpg", "/refs/chatgpt-umbrella.jpg", "/refs/chatgpt-hand.jpg"],
};
// The old FLUX.1 "pen" drawings stay stored, but "pen" now means the new pen and wash.
// Line and Ink are retired from the picker (they looked too old); their drawings stay stored.
const PICKABLE = ["penwash", "brush", "watercolor"];
const styleOf = (s) => (s === "pen" ? "penwash" : PICKABLE.includes(s) ? s : "penwash");
const SCENE_PROMPT = (h) => `Here is a short poem:

${h}

Describe one simple picture for an illustrator to draw for it. Pick the single most telling moment the poem actually shows and get its action right, exactly as the poem has it. If someone is doing something, show just their hands doing it: no faces, and no whole people unless the poem cannot be drawn without one. Keep it to the fewest things needed, small on the page with lots of empty space around it. Nothing with writing on it: no paper, notes, cards, signs, labels, books or screens. Do not name feelings or symbols. One short sentence. Reply with the description only.`;

async function describeScene(env, haiku) {
  const client = new Anthropic({ apiKey: env.JOURNAL_ANTHROPIC_KEY });
  const r = await client.messages.create({ model: "claude-haiku-5-5", max_tokens: 2000, messages: [{ role: "user", content: SCENE_PROMPT(haiku) }] });
  return r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(" ").replace(/\s+/g, " ").trim().slice(0, 600);
}

// ---- Claude's honest take, shown on a card beside the poem. DRAFT prompt by Claude, not Terence's tested text. ----
const TAKE_MODEL = "claude-haiku-5-5";
const TAKE_PROMPT = (h) => `Here is a short poem:

${h}

Read it as an honest reader: kind, but frank, with no flattery. Keep it short and concise.
Reply with exactly these two lines:
reading: one short plain sentence on what the poem means underneath.
rating: a whole number from 1 to 10, where 5 is an ordinary poem, then a colon and a few words on why.`;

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
  return { reading: reading.slice(0, 300), rating: Math.max(1, Math.min(10, Number(m[1]))), why: m[2].trim().slice(0, 160) };
}

// ---- Handwriting. The phone writes each poem with PenGPT (worker/public/pen); Claude reads the ink back so a slip,
// like "Im" for "I'm", gets that line rewritten. DRAFT read prompt by Claude, not Terence's tested text. ----
// G is the default and the brand hand (Terence, 2026-12-10); then the shortlist H, I, P10, P21, P22; then the rest.
const HANDS = ["zxy14", "az930", "dbsuf", "8awhy", "9p14v", "acuwi", "ltuq2", "bpa4c", "zbrbu", "7nrsp", "qmlj6", "nr51e", "zvqld", "4ppo4", "03u1m", "f896o", "bwoys"];
const handOf = (h) => (HANDS.includes(h) ? h : HANDS[0]);
const READ_INK_PROMPT = "Transcribe this handwriting exactly as written, line by line, letter by letter, including capitals and punctuation. Do not correct or guess. Reply with the transcription only, one line for each handwritten line.";

async function readInk(env, png) {
  const client = new Anthropic({ apiKey: env.JOURNAL_ANTHROPIC_KEY });
  const r = await client.messages.create({
    model: "claude-haiku-5-5", max_tokens: 300, thinking: { type: "disabled" },
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: "image/png", data: png } },
      { type: "text", text: READ_INK_PROMPT },
    ] }],
  });
  return r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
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
    this.sql.exec(`CREATE TABLE IF NOT EXISTS images(key TEXT NOT NULL, style TEXT NOT NULL, status TEXT NOT NULL, image BLOB, error TEXT,
      PRIMARY KEY(key, style))`);
    try { this.sql.exec("ALTER TABLE images ADD COLUMN made INTEGER"); } catch (x) {}
    // One handwritten copy of a poem per hand: an SVG path in its viewBox, as the phone wrote it.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS inks(key TEXT NOT NULL, hand TEXT NOT NULL, vb TEXT NOT NULL, d TEXT NOT NULL,
      tries INTEGER, ok INTEGER, made INTEGER, PRIMARY KEY(key, hand))`);
    // Drawings made before styles existed are the "ink" style. Copy them over once (the old column is left as it was).
    this.sql.exec(`INSERT OR IGNORE INTO images(key, style, status, image)
      SELECT key, 'ink', CASE WHEN image IS NOT NULL THEN 'done' WHEN image_status = 'failed' THEN 'failed' ELSE 'pending' END, image
      FROM entries WHERE image IS NOT NULL OR image_status IN ('pending', 'failed')`);
    this.sql.exec("UPDATE entries SET image_status = 'moved' WHERE image_status IN ('pending', 'failed', 'done')");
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
      return json({ entries: this.list(), live: WORD_POEM_VERSION,
        models: Object.fromEntries(Object.keys(STYLES).map((k) => [k, (REFS[k] ? REF_MODEL : IMAGE_MODEL).split("/").pop()])), settings: { drawings: this.setting("drawings", true), style: styleOf(this.setting("style", "penwash")), hand: handOf(this.setting("hand")) } });
    }
    if (p === "/api/entries" && m === "POST") {
      const { text } = await req.json().catch(() => ({}));
      const t = [...String(text ?? "").trim()].slice(0, 100).join("").trim(); // a word or a phrase, 100 characters at most
      if (!t) return json({ error: "empty" }, 400);
      return json({ key: await this.add(t, null, Date.now()) });
    }
    if ((hit = p.match(/^\/api\/entries\/(e\d+)\/(readink|ink)$/)) && m === "POST") {
      const [, key, act] = hit;
      const e = this.row(key);
      if (!e || e.status !== "ready") return json({ error: "missing" }, 404);
      const body = await req.json().catch(() => ({}));
      if (act === "readink") {
        // A PNG of the ink, drawn by the phone. Claude reads it; the phone compares and rewrites any line that came out wrong.
        if (typeof body.png !== "string" || body.png.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(body.png)) return json({ error: "bad png" }, 400);
        try { return json({ text: await readInk(this.env, body.png) }); }
        catch (x) { return json({ error: String(x?.message ?? x).slice(0, 200) }, 502); }
      }
      const { hand, vb, d, tries, ok } = body;
      if (!HANDS.includes(hand) || typeof vb !== "string" || !/^[\d. ]{7,40}$/.test(vb) || typeof d !== "string" || d.length > 400_000 || !/^[ML\d. -]+$/.test(d)) return json({ error: "bad ink" }, 400);
      this.sql.exec("INSERT OR REPLACE INTO inks(key, hand, vb, d, tries, ok, made) VALUES(?, ?, ?, ?, ?, ?, ?)",
        key, hand, vb, d, Number(tries) || 0, ok ? 1 : 0, Date.now());
      return json({ ok: true });
    }
    if ((hit = p.match(/^\/api\/ink\/(e\d+)\/(\w+)$/)) && m === "GET") {
      const r = this.sql.exec("SELECT vb, d FROM inks WHERE key = ? AND hand = ?", hit[1], hit[2]).toArray()[0];
      if (!r) return json({ error: "not found" }, 404);
      return json(r);
    }
    if ((hit = p.match(/^\/api\/entries\/(e\d+)\/(decision|another|retry|take|draw|redraw)$/)) && m === "POST") {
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
      if (act === "draw" && e.status === "ready") this.queueDrawing(key);
      // Redraw: describe the scene afresh and draw this card again in the current style.
      if (act === "redraw" && e.status === "ready") {
        this.sql.exec("UPDATE entries SET scene = NULL WHERE key = ?", key);
        this.sql.exec("DELETE FROM images WHERE key = ? AND style = ?", key, styleOf(this.setting("style", "penwash")));
        this.queueDrawing(key);
      }
      await this.kick();
      return json({ ok: true });
    }
    if ((hit = p.match(/^\/api\/image\/(e\d+)\/(\w+)$/)) && m === "GET") {
      const r = this.sql.exec("SELECT image FROM images WHERE key = ? AND style = ?", hit[1], hit[2]).toArray()[0];
      if (!r || !r.image) return new Response("not found", { status: 404 });
      return new Response(r.image, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable" } });
    }
    if (p === "/api/settings" && m === "POST") {
      const body = await req.json().catch(() => ({}));
      if ("drawings" in body) this.sql.exec("INSERT OR REPLACE INTO settings(k, v) VALUES('drawings', ?)", JSON.stringify(!!body.drawings));
      // Changing the style draws nothing by itself: older cards get a "Draw it in this style" button instead.
      if ("style" in body) this.sql.exec("INSERT OR REPLACE INTO settings(k, v) VALUES('style', ?)", JSON.stringify(styleOf(body.style)));
      if ("hand" in body) this.sql.exec("INSERT OR REPLACE INTO settings(k, v) VALUES('hand', ?)", JSON.stringify(handOf(body.hand)));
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
    const rows = this.sql
      .exec(`SELECT key, text, created_at, of, status, haiku, brief, version, decision, error, take, take_status
             FROM entries ORDER BY created_at DESC, key DESC`)
      .toArray();
    const pics = {};
    const made = {};
    const errs = {};
    const inks = {}, unchecked = {};
    for (const i of this.sql.exec("SELECT key, hand, tries FROM inks").toArray()) {
      (inks[i.key] ??= []).push(i.hand);
      if (!i.tries) (unchecked[i.key] ??= []).push(i.hand); // shown, but Claude has not read it back yet
    }
    for (const i of this.sql.exec("SELECT key, style, status, made, error FROM images").toArray()) {
      (pics[i.key] ??= {})[i.style] = i.status;
      if (i.status === "failed" && i.error) (errs[i.key] ??= {})[i.style] = i.error;
      (made[i.key] ??= {})[i.style] = i.made || 0;
    }
    return rows.map((r) => ({ ...r, brief: r.brief ? JSON.parse(r.brief) : null, take: r.take ? JSON.parse(r.take) : null,
      images: pics[r.key] || {}, image_v: made[r.key] || {}, image_err: errs[r.key] || {}, inks: inks[r.key] || [], inks_unchecked: unchecked[r.key] || [] }));
  }

  queueDrawing(key) {
    this.sql.exec(`INSERT INTO images(key, style, status) VALUES(?, ?, 'pending')
      ON CONFLICT(key, style) DO UPDATE SET status = 'pending', error = NULL WHERE status = 'failed'`, key, styleOf(this.setting("style", "penwash")));
  }

  async kick() {
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + 50);
  }

  // One job per run: write a pending card first, else draw a pending picture, else read a poem. Then go again if more wait.
  async alarm() {
    const card = this.sql.exec("SELECT * FROM entries WHERE status = 'pending' ORDER BY key LIMIT 1").toArray()[0];
    const pic = card ? null : this.sql.exec("SELECT key, style FROM images WHERE status = 'pending' ORDER BY key LIMIT 1").toArray()[0];
    const tk = card || pic ? null : this.sql.exec("SELECT * FROM entries WHERE status = 'ready' AND take_status = 'pending' ORDER BY key LIMIT 1").toArray()[0];
    if (card) await this.write(card);
    else if (pic) await this.draw(pic);
    else if (tk) await this.read(tk);
    const left = this.sql
      .exec(`SELECT (SELECT COUNT(*) FROM entries WHERE status = 'pending' OR (status = 'ready' AND take_status = 'pending'))
             + (SELECT COUNT(*) FROM images WHERE status = 'pending') AS n`)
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
      const root = e.of || e.key;
      const siblings = this.sql
        .exec("SELECT haiku FROM entries WHERE (key = ? OR of = ?) AND key != ? AND status = 'ready' AND haiku IS NOT NULL", root, root, e.key)
        .toArray()
        .map((x) => x.haiku);
      r = await writeWordPoem({ word: e.text, recent: recent.filter((h) => !siblings.includes(h)), siblings, apiKey: this.env.JOURNAL_ANTHROPIC_KEY });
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
      `UPDATE entries SET status = ?, haiku = ?, brief = ?, version = ?, survivors = ?, made_at = ?, error = NULL, take = NULL, take_status = ?
       WHERE key = ?`,
      crisis ? "crisis" : "ready", r.poem, JSON.stringify(brief), WORD_POEM_LABEL, 0, Date.now(),
      crisis ? null : "pending", e.key,
    );
    if (draw) this.queueDrawing(e.key);
  }

  // The scene is described once per card and reused for every style.
  async draw(pic) {
    try {
      const e = this.row(pic.key);
      let scene = e.scene;
      if (!scene) {
        scene = await describeScene(this.env, e.haiku);
        this.sql.exec("UPDATE entries SET scene = ? WHERE key = ?", scene, e.key);
      }
      const out = REFS[pic.style] ? await this.drawFromRefs(pic.style, scene)
        : await this.env.AI.run(IMAGE_MODEL, { prompt: `${STYLES[pic.style] ?? STYLES.penwash}. ${scene}`, steps: 8 });
      if (!out?.image) throw new Error("no image returned: " + JSON.stringify(out ?? null).slice(0, 200));
      const bytes = Uint8Array.from(atob(out.image), (c) => c.charCodeAt(0));
      this.sql.exec("UPDATE images SET image = ?, status = 'done', error = NULL, made = ? WHERE key = ? AND style = ?", bytes.buffer, Date.now(), pic.key, pic.style);
    } catch (x) {
      this.sql.exec("UPDATE images SET status = 'failed', error = ? WHERE key = ? AND style = ?", String(x?.message ?? x).slice(0, 300), pic.key, pic.style);
    }
  }

  // FLUX.2 takes multipart form data; the references go in as input_image_0 to input_image_3 (each under 512px).
  async drawFromRefs(style, scene) {
    const form = new FormData();
    form.append("prompt", `${STYLES[style]} ${scene}`);
    form.append("width", "1024");
    form.append("height", "1024");
    for (const [i, path] of REFS[style].entries()) {
      const r = await this.env.ASSETS.fetch(new Request("https://assets.local" + path));
      if (!r.ok) throw new Error("reference missing: " + path);
      form.append(`input_image_${i}`, new Blob([await r.arrayBuffer()], { type: "image/jpeg" }), path.split("/").pop());
    }
    const body = new Response(form);
    return this.env.AI.run(REF_MODEL, { multipart: { body: body.body, contentType: body.headers.get("content-type") } });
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

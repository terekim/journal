// Small Truths (formerly Haiku Journal) on Cloudflare: one passphrase lock, one Durable Object that keeps the
// entries in SQLite and writes cards in the background (alarm), and Workers AI for the
// drawing on the card back. The poem comes from src/lib/word-poem.ts (crisis check, then the poet).
import { DurableObject } from "cloudflare:workers";
import Anthropic from "@anthropic-ai/sdk";
import { HAIKU_POEM_LABEL, WORD_POEM_LABEL, writeHaikuPoem, writeWordPoem } from "../src/lib/word-poem.ts";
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
  // Read only: GET requests may also carry the passphrase as a Bearer token, so Claude's cloud session can look at drawings.
  const bearer = (req.headers.get("authorization") || "").match(/^Bearer (.+)$/)?.[1];
  if (bearer && req.method === "GET" && same(await hmac(env.JOURNAL_PASSWORD, "pw:" + bearer), await hmac(env.JOURNAL_PASSWORD, "pw:" + env.JOURNAL_PASSWORD))) return true;
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)hj=([a-f0-9]{64})/);
  return !!m && same(m[1], await sessionToken(env));
}
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const COOKIE = "Path=/; HttpOnly; Secure; SameSite=Lax";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const me = () => env.JOURNAL.get(env.JOURNAL.idFromName("me"));
    // The public site: the cards Terence chose to publish, from the Figma frames.
    if (url.pathname === "/" && req.method === "GET") {
      const { rows, look } = await (await me().fetch(new Request("https://do/public/list"))).json();
      return new Response(publicPage(rows, look), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
    // A small admin page, behind the journal's own passphrase for now (prototype).
    if (url.pathname === "/admin" && req.method === "GET") {
      if (!(await unlocked(req, env))) return Response.redirect(new URL("/journal", url), 302);
      const st = await (await me().fetch(new Request("https://do/admin/stats"))).json();
      return new Response(adminPage(st), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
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
    return me().fetch(req);
  },
};

const LOOK_DEFAULT = { title: "hand", titleSize: 24, poemSize: 20, poemWeight: 300, bg: "#fcfcfc", radius: 30, shadow: 8 };
// The look, tweaked on /admin: one set of values for the journal and the public site.
function lookOf(v) {
  const o = { ...LOOK_DEFAULT }, x = v && typeof v === "object" ? v : {};
  const int = (k, lo, hi) => { const n = Math.round(Number(x[k])); if (n >= lo && n <= hi) o[k] = n; };
  if (["hand", "helv"].includes(x.title)) o.title = x.title;
  int("titleSize", 14, 48); int("poemSize", 14, 28); int("radius", 0, 60); int("shadow", 0, 30);
  if ([300, 400, 500, 700].includes(Number(x.poemWeight))) o.poemWeight = Number(x.poemWeight);
  if (/^#[0-9a-fA-F]{6}$/.test(x.bg)) o.bg = x.bg;
  return o;
}
const lookCss = (l) => `:root{--bg:${l.bg};--tsize:${l.titleSize}px;--psize:${l.poemSize}px;--pweight:${l.poemWeight};--radius:${l.radius}px;--shadow:${l.shadow / 100}}`;
const escH = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const shortDay = (ts) => new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;700&family=Nanum+Pen+Script&family=Reenie+Beanie&display=swap" rel="stylesheet">';

function publicPage(rows, look) {
  const cards = rows.map((r) => `<article class="post"><div class="ph"><h2 class="w">${escH(r.text)}</h2><time datetime="${new Date(r.created_at).toISOString()}">${escH(shortDay(r.created_at))}</time></div>
<div class="card"><p class="poem">${escH(r.haiku)}</p></div></article>`).join("\n");
  return `<!DOCTYPE html><html lang="en" data-title="${look.title}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Small Truths</title><link rel="icon" href="/icons/favicon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><meta name="description" content="Small Truths: short poems by Terence Kim."><meta name="theme-color" content="#fcfcfc">
<meta property="og:title" content="Small Truths"><meta property="og:description" content="Short poems by Terence Kim.">
${FONTS}
<style>
${lookCss(look)}
:root{color-scheme:light;--helv:"Helvetica Neue","Inter",Helvetica,Arial,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;--hand:"Reenie Beanie","Nanum Pen Script",cursive}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:#000;font:300 16px/1.5 var(--helv);-webkit-font-smoothing:antialiased}
.top{display:flex;justify-content:space-between;align-items:baseline;max-width:402px;margin:0 auto;padding:28px 20px 0}
.name{margin:0;font:700 20px/30px var(--helv);letter-spacing:-.4px}.sign{margin:0;font:300 20px/30px var(--helv)}
main{max-width:402px;margin:0 auto;padding:22px 20px 80px;display:flex;flex-direction:column;gap:22px}
.ph{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 8px;padding:0 4px}
.w{margin:0;font:400 var(--tsize)/30px var(--hand);overflow-wrap:anywhere}
[data-title=helv] .w{font:300 16px/30px var(--helv)}
time{font:300 14px/30px var(--helv);flex:none}
.card{aspect-ratio:1/1;border-radius:var(--radius);background:#fff;box-shadow:0 16px 80px 2px rgba(0,0,0,var(--shadow));display:flex;align-items:center;padding:0 30px;overflow:hidden}
.poem{margin:0;flex:1 1 auto;font:var(--pweight) var(--psize)/1.5 var(--helv);white-space:pre}
.empty{text-align:center;color:#86868b;margin-top:30vh}
@media(min-width:900px){
  .top{display:contents}
  [data-title=helv] .w{font:400 14px/30px var(--helv)}
  [data-title=helv] .name{font-size:30px;letter-spacing:-.6px}
  [data-title=helv] .sign{font:400 30px/30px var(--hand);letter-spacing:-.6px}
  .name,.sign{position:fixed;bottom:60px;white-space:nowrap}.name{left:60px}.sign{right:60px}
  main{padding-top:58px;padding-bottom:140px}
}
</style></head><body>
<header class="top"><p class="name">Small Truths.</p><p class="sign">Terence Kim</p></header>
<main>${cards || '<p class="empty">Nothing here yet.</p>'}</main>
<script>
for (const t of document.querySelectorAll("time")) t.textContent = new Date(t.dateTime).toLocaleDateString(undefined, { month: "short", day: "numeric" });
function fit() { for (const el of document.querySelectorAll(".poem")) { el.style.fontSize = ""; for (let px = parseFloat(getComputedStyle(el).fontSize) - 1; el.scrollWidth > el.clientWidth + 1 && px >= 15; px--) el.style.fontSize = px + "px"; } }
fit(); document.fonts && document.fonts.ready.then(fit); addEventListener("resize", fit);
</script></body></html>`;
}

function adminPage(st) {
  const row = (k, v) => `<tr><th>${escH(k)}</th><td>${escH(v)}</td></tr>`;
  const days = st.days.map((d) => `<tr><th>${escH(d.day)}</th><td>${d.posts}</td><td>${d.cards}</td><td>${d.saved}</td><td>${d.drawings}</td></tr>`).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Small Truths admin</title><link rel="icon" href="/icons/favicon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<style>body{margin:0;font:15px/1.5 -apple-system,system-ui,sans-serif;color:#1d1d1f;background:#fff}
nav{display:flex;gap:18px;padding:14px 32px;border-bottom:1px solid #e5e5ea;background:#f5f5f7;font-size:14px}nav b{margin-right:auto}a{color:#0071e3;text-decoration:none}
main{max-width:1000px;padding:24px 32px 60px}h1{font-size:22px;letter-spacing:-.02em;margin:8px 0 14px}h2{font-size:17px;margin:28px 0 8px}
.look{display:flex;gap:32px;align-items:flex-start;margin-bottom:36px}form{flex:1;display:grid;gap:14px;max-width:420px}
label{display:grid;grid-template-columns:120px 1fr;align-items:center;gap:6px 12px;font-weight:500}label output{grid-column:1;color:#6e6e73;font-weight:400;font-size:13px;grid-row:2}
label input[type=range]{grid-column:2;grid-row:1/3}select,input[type=color]{font:inherit;padding:6px 8px;border:1px solid #d2d2d7;border-radius:8px;background:#fff;min-height:36px}input[type=color]{width:70px;padding:2px}
.note{color:#6e6e73;font-size:13px;margin:4px 0 0}iframe{width:402px;height:720px;border:1px solid #e5e5ea;border-radius:24px;flex:none}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}.tile{background:#f5f5f7;border-radius:14px;padding:14px 16px}.tile b{display:block;font-size:28px;letter-spacing:-.02em}.tile span{color:#6e6e73;font-size:13px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:7px 10px;border-bottom:1px solid #eee;font-weight:400}thead th{color:#6e6e73;font-size:13px}tbody th{font-weight:500}
</style></head><body>
<nav><b>Small Truths admin</b><a href="/admin">Settings</a><a href="/journal">Journal</a><a href="/">Public site</a></nav>
<main>
<h1>Look</h1>
<div class="look"><form id="look">
<label>Titles<select name="title"><option value="hand">Hand (Reenie Beanie)</option><option value="helv">Helvetica</option></select></label>
<label>Title size <output></output><input type="range" name="titleSize" min="14" max="48"></label>
<label>Poem size <output></output><input type="range" name="poemSize" min="14" max="28"></label>
<label>Poem weight<select name="poemWeight"><option value="300">Light</option><option value="400">Regular</option><option value="500">Medium</option><option value="700">Bold</option></select></label>
<label>Background<input type="color" name="bg"></label>
<label>Corners <output></output><input type="range" name="radius" min="0" max="60"></label>
<label>Shadow <output></output><input type="range" name="shadow" min="0" max="30"></label>
<p class="note" id="saved">Changes save as you go. The preview is the public site at phone width.</p>
</form><iframe id="pv" src="/" title="Public site preview"></iframe></div>
<h1>Numbers</h1>
<div class="tiles">${[["Posts", st.posts], ["Cards written", st.cards], ["Kept", st.saved], ["Discarded", st.discarded], ["Waiting on you", st.undecided], ["Published", st.published], ["Keep rate", st.keepRate], ["Avg Claude read", st.avgRead]].map(([k, v]) => `<div class="tile"><b>${escH(v)}</b><span>${escH(k)}</span></div>`).join("")}</div>
<h2>Drawings</h2><table><tbody>${Object.entries(st.drawings).map(([k, v]) => row(k, v)).join("") || row("None yet", "")}</tbody></table>
<h2>Poet versions</h2><table><tbody>${Object.entries(st.versions).map(([k, v]) => row(k, v)).join("")}</tbody></table>
<h2>Last 14 days (UTC)</h2><table><thead><tr><th>Day</th><th>Posts</th><th>Cards</th><th>Kept</th><th>Drawings</th></tr></thead><tbody>${days}</tbody></table>
<h2>Start fresh</h2><p class="note">Deletes every card, poem and drawing for good. Your look settings stay. Use Copy all in the journal first if you want a copy.</p>
<p><button id="wipe" style="font:inherit;padding:8px 16px;border-radius:999px;border:1px solid #d70015;background:#fff;color:#d70015">Delete everything</button> <span class="note" id="wiped"></span></p>
</main>
<script>
const L = ${JSON.stringify(st.look)}, f = document.getElementById("look");
const unit = { titleSize: "px", poemSize: "px", radius: "px", shadow: "%" };
for (const [k, v] of Object.entries(L)) if (f.elements[k]) f.elements[k].value = v;
const outs = () => { for (const el of f.querySelectorAll("input[type=range]")) el.previousElementSibling.textContent = el.value + unit[el.name]; };
outs();
let t;
f.addEventListener("input", () => { outs(); clearTimeout(t); t = setTimeout(save, 250); });
document.getElementById("wipe").addEventListener("click", async () => {
  const typed = prompt('This deletes every card, poem and drawing, and cannot be undone. Type "start fresh" to go ahead.');
  if (typed === null) return;
  const r = await fetch("/api/wipe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: typed.trim().toLowerCase() }) });
  document.getElementById("wiped").textContent = r.ok ? "Done. Your journal is empty." : "Nothing deleted: the words did not match.";
  if (r.ok) setTimeout(() => location.reload(), 1200);
});
async function save() {
  const body = Object.fromEntries(new FormData(f));
  const r = await fetch("/api/look", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  document.getElementById("saved").textContent = r.ok ? "Saved." : "Did not save (" + r.status + ").";
  document.getElementById("pv").contentWindow.location.reload();
}
</script></body></html>`;
}

// ---- Drawing for the card back. DRAFT prompts by Claude, not Terence's tested text. ----
const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
// One drawing per card per style, so the same poem can be seen in each. "ink" is the original look.
const STYLES = {
  ink: "minimal sumi-e ink brush drawing, black ink on plain white paper, no background color, simple confident brush strokes, lots of empty white space, quiet, no text, no color, no signature",
  // Pen and wash, drawn by FLUX.2 [klein] from a reference Terence made with Gemini (worker/public/refs/SOURCES.md).
  // Only words for what we want: FLUX does not understand "no", so "no watercolor" draws watercolor.
  penwash: "a quick, loose, whimsical black ink doodle on plain white paper, in the exact loopy scribble style of the reference drawings: a fast, tangled, loopy scribbled line that overshoots, doubles back and goes over itself, wobbly and scratchy, crooked simplified shapes with a little playful exaggeration, every edge wobbly and loopy, even hard objects like phones, cups, doors and tables, outlines only, deliberately unfinished, as if dashed off in under a minute, black lines on white, with no text or lettering anywhere. The reference sheet only shows the drawing style; its subjects are not part of this picture. Draw only this:",
  brush: "bold black brush ink drawing, thick expressive dry brush strokes, few simple shapes, flat black ink on plain white paper, no background color, modern hand drawn editorial illustration, lots of empty space, no color, no text, no letters, no signature",
  // Line is drawn by FLUX.2 [klein] with two public domain Caldecott drawings as references (worker/public/refs).
  line: "a loose lively pen and ink line drawing in the style of the reference drawings: quick confident nib lines, a little scratchy, light and playful, black ink line only, no shading washes, the subject small with most of the plain white paper left empty, no background color, no color, no text, no letters, no signature. Draw only this, not the people or animals in the references:",
  watercolor: "loose minimal hand painted watercolor, simple flat shapes, a few pale washes of muted blue and one small warm accent, wet bleeding edges, not realistic, not glossy, not digital, one small focal point, most of the plain white paper left empty, no background color, calm and airy, no outlines, no text, no letters, no signature",
};
// With an OPENAI_API_KEY secret set, Pen is drawn by OpenAI instead (about 2 cents a drawing at low quality); without it, by klein.
const OPENAI_MODEL = "gpt-image-2";
const REF_MODEL = "@cf/black-forest-labs/flux-2-klein-4b"; // 4B: about 115 neurons a drawing vs about 1,400 for 9B, so about 85 a day on the free plan
// Styles drawn from reference drawings, all public domain; see worker/public/refs/SOURCES.md.
const REFS = {
  line: ["/refs/caldecott-42954.jpg", "/refs/caldecott-66608.jpg"],
  penwash: ["/refs/doodle-sheet.jpg"], // ink doodles the user made in ChatGPT (dog, shoes, plant) on one small sheet; no people, so no character gets copied
};
// The old FLUX.1 "pen" drawings stay stored, but "pen" now means the new pen and wash.
// Line and Ink are retired from the picker (they looked too old); their drawings stay stored.
const PICKABLE = ["penwash", "brush", "watercolor"];
const styleOf = (s) => (s === "pen" ? "penwash" : PICKABLE.includes(s) ? s : "penwash");
// The scene writer also sees the word the poem grew from, so "mom" draws a mom. Simplified 2026-12-11 at Terence's ask.
const SCENE_PROMPT = (h, w) => `Here is a short poem:

${h}

The poem grew from this word or phrase someone wrote: "${w}".

Describe one simple picture for an illustrator to draw for it: the single most telling moment the poem shows, with its action exactly as the poem has it. People are adults unless the poem says otherwise. Keep it simple: only the person or things the moment needs, no setting, no lighting, no screens. One short sentence. Reply with the description only.`;

async function describeScene(env, haiku, word) {
  const client = new Anthropic({ apiKey: env.JOURNAL_ANTHROPIC_KEY });
  // Sonnet since 2026-12-11: Haiku ignored the rules and thought out loud into the scene. Low effort keeps it near 0.1 cent.
  const r = await client.beta.messages.create({ model: "claude-sonnet-5-5", max_tokens: 2000, output_config: { effort: "low" },
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default", messages: [{ role: "user", content: SCENE_PROMPT(haiku, word) }] });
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

// Each card keeps the mode it was written in: "senryu" (word-v3, the default) or "haiku" (word-v2).
const modeOf = (m) => (m === "haiku" ? "haiku" : "senryu");

export class Journal extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS entries(
      key TEXT PRIMARY KEY, text TEXT NOT NULL, created_at INTEGER NOT NULL, of TEXT,
      status TEXT NOT NULL, haiku TEXT, brief TEXT, version TEXT, survivors INTEGER, made_at INTEGER,
      decision TEXT, decided_at INTEGER, image BLOB, image_status TEXT, scene TEXT, error TEXT)`);
    this.sql.exec("CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT)");
    for (const c of ["take TEXT", "take_status TEXT", "published INTEGER", "mode TEXT"]) try { this.sql.exec(`ALTER TABLE entries ADD COLUMN ${c}`); } catch (x) {}
    this.sql.exec(`CREATE TABLE IF NOT EXISTS images(key TEXT NOT NULL, style TEXT NOT NULL, status TEXT NOT NULL, image BLOB, error TEXT,
      PRIMARY KEY(key, style))`);
    for (const c of ["made INTEGER", "model TEXT"]) try { this.sql.exec(`ALTER TABLE images ADD COLUMN ${c}`); } catch (x) {}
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
    // Internal only: the Worker calls these paths itself (they are not under /api, so no request from outside reaches them).
    if (p === "/public/list") {
      return json({ look: lookOf(this.setting("look")), rows: this.sql.exec(`SELECT e.key, COALESCE(o.text, e.text) AS text, e.haiku, e.created_at FROM entries e LEFT JOIN entries o ON o.key = e.of
        WHERE e.published IS NOT NULL AND e.decision = 'saved' AND e.status = 'ready' ORDER BY e.created_at DESC, e.key DESC`).toArray() });
    }
    if (p === "/admin/stats") return json({ ...this.stats(), look: lookOf(this.setting("look")) });
    if (p === "/api/look" && m === "POST") {
      const look = lookOf(await req.json().catch(() => ({})));
      this.sql.exec("INSERT OR REPLACE INTO settings(k, v) VALUES('look', ?)", JSON.stringify(look));
      return json({ look });
    }
    if ((hit = p.match(/^\/api\/entries\/(e\d+)\/publish$/)) && m === "POST") {
      const e = this.row(hit[1]);
      if (!e || e.status !== "ready" || e.decision !== "saved") return json({ error: "keep it first" }, 400);
      const { on } = await req.json().catch(() => ({}));
      this.sql.exec("UPDATE entries SET published = ? WHERE key = ?", on ? Date.now() : null, hit[1]);
      return json({ ok: true });
    }
    if (p === "/api/state" && m === "GET") {
      return json({ entries: this.list(), live: WORD_POEM_VERSION,
        models: Object.fromEntries(Object.keys(STYLES).map((k) => [k, (REFS[k] ? (k === "penwash" && this.env.OPENAI_API_KEY ? OPENAI_MODEL : REF_MODEL) : IMAGE_MODEL).split("/").pop()])), settings: { drawings: this.setting("drawings", false), style: styleOf(this.setting("style", "penwash")), hand: handOf(this.setting("hand")), look: lookOf(this.setting("look")) } });
    }
    if (p === "/api/entries" && m === "POST") {
      const { text, mode } = await req.json().catch(() => ({}));
      const t = [...String(text ?? "").trim()].slice(0, 100).join("").trim(); // a word or a phrase, 100 characters at most
      if (!t) return json({ error: "empty" }, 400);
      return json({ key: await this.add(t, null, Date.now(), modeOf(mode)) });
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
      if (act === "another") return json({ key: await this.add(e.text, e.of || e.key, e.created_at, modeOf(e.mode)) });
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
    // Start fresh: deletes every card, poem, drawing and ink. Settings and the look stay. Asked for by Terence on 2026-12-11.
    if (p === "/api/wipe" && m === "POST") {
      const { confirm } = await req.json().catch(() => ({}));
      if (confirm !== "start fresh") return json({ error: "type start fresh to confirm" }, 400);
      for (const t of ["entries", "images", "inks"]) this.sql.exec(`DELETE FROM ${t}`);
      return json({ ok: true });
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

  async add(text, of, createdAt, mode = "senryu") {
    let n = Date.now();
    while (this.row("e" + n)) n++;
    const key = "e" + n;
    this.sql.exec("INSERT INTO entries(key, text, created_at, of, status, mode) VALUES(?, ?, ?, ?, 'pending', ?)", key, text, createdAt, of, mode);
    await this.kick();
    return key;
  }

  stats() {
    const one = (q, ...a) => Object.values(this.sql.exec(q, ...a).toArray()[0] || { n: 0 })[0] ?? 0;
    const cards = one("SELECT COUNT(*) FROM entries WHERE status = 'ready'");
    const saved = one("SELECT COUNT(*) FROM entries WHERE status = 'ready' AND decision = 'saved'");
    const discarded = one("SELECT COUNT(*) FROM entries WHERE status = 'ready' AND decision = 'discarded'");
    const reads = this.sql.exec("SELECT take FROM entries WHERE take IS NOT NULL").toArray().map((r) => Number(JSON.parse(r.take)?.rating)).filter((x) => x > 0);
    const drawings = {};
    for (const r of this.sql.exec("SELECT style, status, COUNT(*) AS n FROM images GROUP BY style, status").toArray()) drawings[`${r.style} ${r.status}`] = r.n;
    const versions = {};
    for (const r of this.sql.exec("SELECT COALESCE(version, 'none') AS v, COUNT(*) AS n FROM entries WHERE status = 'ready' GROUP BY v ORDER BY n DESC").toArray()) versions[r.v.split(",")[0]] = r.n;
    const days = [];
    for (let i = 0; i < 14; i++) {
      const start = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() - i), end = start + 86400000;
      days.push({ day: new Date(start).toISOString().slice(0, 10),
        posts: one("SELECT COUNT(*) FROM entries WHERE of IS NULL AND created_at >= ? AND created_at < ?", start, end),
        cards: one("SELECT COUNT(*) FROM entries WHERE status = 'ready' AND created_at >= ? AND created_at < ?", start, end),
        saved: one("SELECT COUNT(*) FROM entries WHERE decision = 'saved' AND decided_at >= ? AND decided_at < ?", start, end),
        drawings: one("SELECT COUNT(*) FROM images WHERE status = 'done' AND made >= ? AND made < ?", start, end) });
    }
    return { posts: one("SELECT COUNT(*) FROM entries WHERE of IS NULL"), cards, saved, discarded,
      undecided: one("SELECT COUNT(*) FROM entries WHERE status = 'ready' AND decision IS NULL"),
      published: one("SELECT COUNT(*) FROM entries WHERE published IS NOT NULL AND decision = 'saved'"),
      keepRate: saved + discarded ? Math.round((100 * saved) / (saved + discarded)) + "%" : "n/a",
      avgRead: reads.length ? (reads.reduce((a, b) => a + b, 0) / reads.length).toFixed(1) + " / 10" : "n/a", drawings, versions, days };
  }

  list() {
    const rows = this.sql
      .exec(`SELECT key, text, created_at, of, status, haiku, brief, version, decision, error, take, take_status, published, mode, scene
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
    const drawnBy = {};
    for (const i of this.sql.exec("SELECT key, style, status, made, error, model FROM images").toArray()) {
      if (i.model) (drawnBy[i.key] ??= {})[i.style] = i.model;
      (pics[i.key] ??= {})[i.style] = i.status;
      if (i.status === "failed" && i.error) (errs[i.key] ??= {})[i.style] = i.error;
      (made[i.key] ??= {})[i.style] = i.made || 0;
    }
    return rows.map((r) => ({ ...r, brief: r.brief ? JSON.parse(r.brief) : null, take: r.take ? JSON.parse(r.take) : null,
      images: pics[r.key] || {}, image_v: made[r.key] || {}, image_err: errs[r.key] || {}, image_model: drawnBy[r.key] || {}, inks: inks[r.key] || [], inks_unchecked: unchecked[r.key] || [] }));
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
      const haiku = modeOf(e.mode) === "haiku";
      r = await (haiku ? writeHaikuPoem : writeWordPoem)({ word: e.text, recent: recent.filter((h) => !siblings.includes(h)), siblings, apiKey: this.env.JOURNAL_ANTHROPIC_KEY });
      r.label = haiku ? HAIKU_POEM_LABEL : WORD_POEM_LABEL;
    } catch (x) {
      r = { ok: false, error: String(x?.message ?? x) };
    }
    if (!r.ok) {
      this.sql.exec("UPDATE entries SET status = 'failed', error = ? WHERE key = ?", r.error || "failed", e.key);
      return;
    }
    const crisis = !!r.crisis;
    const brief = r.brief || {};
    const draw = !crisis && this.setting("drawings", false);
    this.sql.exec(
      `UPDATE entries SET status = ?, haiku = ?, brief = ?, version = ?, survivors = ?, made_at = ?, error = NULL, take = NULL, take_status = ?
       WHERE key = ?`,
      crisis ? "crisis" : "ready", r.poem, JSON.stringify(brief), r.label, 0, Date.now(),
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
        scene = await describeScene(this.env, e.haiku, e.text);
        this.sql.exec("UPDATE entries SET scene = ? WHERE key = ?", scene, e.key);
      }
      const out = REFS[pic.style] ? await this.drawFromRefs(pic.style, scene)
        : await this.env.AI.run(IMAGE_MODEL, { prompt: `${STYLES[pic.style] ?? STYLES.penwash}. ${scene}`, steps: 8 });
      if (!out?.image) throw new Error("no image returned: " + JSON.stringify(out ?? null).slice(0, 200));
      const bytes = Uint8Array.from(atob(out.image), (c) => c.charCodeAt(0));
      this.sql.exec("UPDATE images SET image = ?, status = 'done', error = NULL, made = ?, model = ? WHERE key = ? AND style = ?", bytes.buffer, Date.now(), out.model || null, pic.key, pic.style);
    } catch (x) {
      this.sql.exec("UPDATE images SET status = 'failed', error = ? WHERE key = ? AND style = ?", String(x?.message ?? x).slice(0, 300), pic.key, pic.style);
    }
  }

  // FLUX.2 takes multipart form data; the references go in as input_image_0 to input_image_3 (each under 512px).
  async drawFromRefs(style, scene) {
    if (style === "penwash" && this.env.OPENAI_API_KEY) return this.drawOpenAI(style, scene);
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
    return { ...(await this.env.AI.run(REF_MODEL, { multipart: { body: body.body, contentType: body.headers.get("content-type") } })), model: REF_MODEL.split("/").pop() };
  }

  // OpenAI's image model with the same reference sheet; JPEG keeps each drawing small enough for a database row.
  async drawOpenAI(style, scene) {
    const form = new FormData();
    form.append("model", OPENAI_MODEL);
    form.append("prompt", `${STYLES[style]} ${scene}`);
    form.append("quality", "low");
    form.append("size", "1024x1024");
    form.append("output_format", "jpeg");
    form.append("output_compression", "85");
    for (const path of REFS[style]) {
      const r = await this.env.ASSETS.fetch(new Request("https://assets.local" + path));
      if (!r.ok) throw new Error("reference missing: " + path);
      form.append("image[]", new Blob([await r.arrayBuffer()], { type: "image/jpeg" }), path.split("/").pop());
    }
    const res = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${this.env.OPENAI_API_KEY}` }, body: form });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`OpenAI ${res.status}: ${j.error?.message ?? "no answer"}`);
    return { image: j.data?.[0]?.b64_json, model: OPENAI_MODEL };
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

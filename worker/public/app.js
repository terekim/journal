{
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const day = (ts) => new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const time = (ts) => new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
$("today").textContent = fmt(Date.now());

let entries = [], settings = { drawings: true }, poll = null, live = "", models = {};
const PAGE = "page 38"; // bump on every change to this page, so we can tell which page the phone has
const flipped = new Set();
let flipT = null;
const draftKey = "hj-draft";
const LIMIT = 100;
const count = () => { $("count").textContent = `${[...$("page").value].length} / ${LIMIT}`; };
try { $("page").value = [...(localStorage.getItem(draftKey) || "")].slice(0, LIMIT).join(""); } catch (e) {}
count();
$("page").addEventListener("input", () => { count(); try { localStorage.setItem(draftKey, $("page").value); } catch (e) {} });
$("page").addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); $("sendBtn").click(); } });

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 401 && path !== "/api/login") { showLock(); throw new Error("locked"); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || "error"), { status: r.status, data });
  return data;
}
function showLock(msg) { $("app").hidden = true; $("status").hidden = true; $("lock").hidden = false; $("lockMsg").textContent = msg || ""; $("pw").focus(); }

$("lockForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("lockMsg").textContent = "Checking…";
  try { await api("/api/login", { password: $("pw").value }); $("pw").value = ""; $("lock").hidden = true; load(); }
  catch (x) { $("lockMsg").textContent = x.status === 503 ? "The journal is not set up yet: its passphrase or Claude key is missing in Cloudflare." : "That passphrase did not work."; }
});
$("logout").addEventListener("click", async () => { await fetch("/api/logout", { method: "POST" }); showLock(); });

async function load() {
  try {
    const s = await api("/api/state");
    entries = s.entries; settings = s.settings; look(settings.look); live = s.live || ""; models = s.models || {};
    $("status").hidden = true; $("lock").hidden = true; $("app").hidden = false;
    render();
    const busy = entries.some((e) => e.status === "pending" || e.take_status === "pending" || Object.values(e.images || {}).includes("pending"));
    clearTimeout(poll);
    if (busy) poll = setTimeout(load, 4000);
  } catch (x) {
    if (x.message !== "locked") { $("status").hidden = false; $("status").textContent = "Could not reach your journal. Pull down to try again."; }
  }
}

const STYLE_NAMES = { ink: "Ink", penwash: "Pen", brush: "Brush", watercolor: "Watercolor", line: "Line" };
// The model's "white" is often a little cream, which shows as a box on a white card.
// Read the drawing's background from its border and rescale the colors so that background is pure white.
const whitened = new Map();
function whiten(img) {
  const src = img.dataset.src;
  if (!src || whitened.has(src) || img.src.startsWith("data:")) return;
  try {
    const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, w, h), p = d.data, ch = [[], [], []];
    const m = Math.round(Math.min(w, h) * 0.08), n = 60; // a ring just inside the trimmed edge
    for (let i = 0; i < n; i++) {
      const t = i / n;
      for (const [px, py] of [[m + t * (w - 2 * m), m], [m + t * (w - 2 * m), h - m - 1], [m, m + t * (h - 2 * m)], [w - m - 1, m + t * (h - 2 * m)]]) {
        const o = (Math.round(py) * w + Math.round(px)) * 4;
        for (let k = 0; k < 3; k++) ch[k].push(p[o + k]);
      }
    }
    const ref = ch.map((v) => v.sort((a, b) => a - b)[Math.floor(v.length * 0.6)]);
    if (Math.min(...ref) < 170) { whitened.set(src, src); return; } // not a light background; leave it
    const f = ref.map((v) => 255 / v);
    for (let o = 0; o < p.length; o += 4) {
      for (let k = 0; k < 3; k++) p[o + k] = Math.min(255, p[o + k] * f[k]);
      if (p[o] > 240 && p[o + 1] > 240 && p[o + 2] > 240) p[o] = p[o + 1] = p[o + 2] = 255; // clear the paper grain
    }
    x.putImageData(d, 0, 0);
    const out = c.toDataURL("image/jpeg", 0.92);
    whitened.set(src, out);
    img.src = out;
  } catch (x) { whitened.set(src, src); }
}
document.addEventListener("load", (ev) => { if (ev.target.matches?.(".fc img[data-src]")) whiten(ev.target); }, true);

const art = (e) => {
  const st = settings.style || "penwash", s = e.images?.[st];
  if (s === "done") {
    const src = `/api/image/${esc(e.key)}/${esc(st)}?v=${esc(e.image_v?.[st] || 0)}`;
    return `<img class="art reveal${seen.has(src) ? "" : " hide"}" src="${whitened.get(src) || src}" data-src="${src}" alt="A drawing of the poem">`;
  }
  if (s === "pending") return `<p class="wait"><span><span class="dot"></span>Drawing…</span></p>`;
  // 4006 is Cloudflare saying the account's free 10,000 neurons for today are spent; they come back at midnight UTC.
  const reset = new Date(new Date().setUTCHours(24, 0, 0, 0)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const why = /^4006\b/.test(e.image_err?.[st] || "") ? `<br>Cloudflare's free drawing allowance for today is used up. It comes back at ${esc(reset)} your time.` : "";
  if (s === "failed") return `<p class="wait"><span>The drawing did not come out.${why}${e.image_err?.[st] ? `<br><small class="err">${esc(e.image_err[st])}</small>` : ""}<br><button class="turn" data-act="draw">Try again</button></span></p>`;
  return `<p class="wait"><span>No ${esc(STYLE_NAMES[st].toLowerCase())} drawing yet.<br><button class="turn" data-act="draw">Draw it in this style</button></span></p>`;
};
// ---- Handwriting: the phone writes each poem in the chosen hand with PenGPT, in a Web Worker (pen/pen.js).
// Claude reads the ink back; a line that does not read as written is rewritten, up to three more times.
const HANDS = { "zxy14": "G", "az930": "H", "dbsuf": "I", "8awhy": "P10", "9p14v": "P21", "acuwi": "P22", "ltuq2": "B", "bpa4c": "E", "zbrbu": "D", "7nrsp": "F", "qmlj6": "J", "nr51e": "P9", "zvqld": "P12", "4ppo4": "P23", "03u1m": "P8", "f896o": "P1", "bwoys": "P5" }; // G is the default and the brand hand (Terence, 2026-12-10); then the shortlist, then the rest
const INK_WEIGHT = 1.2, TRIES = 4;
const hand = () => (HANDS[settings.hand] ? settings.hand : "zxy14");
const inks = new Map(), inkBusy = new Set(), inkFailed = new Set(), seen = new Set();
let pen = null, penBroken = false, penJobs = 0;
// Nothing may wait forever: a step that hangs gives up, and the card shows the typed poem instead of staying blurred.
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timed out")), ms))]);
function penWrite(text, writer, temperature, seed) {
  if (!pen) {
    const w = pen = new Worker("pen/pen.js?v=1", { type: "module" });
    w.waiting = new Map();
    w.onmessage = ({ data: m }) => { const j = w.waiting.get(m.id); w.waiting.delete(m.id); if (j) m.error ? j.no(new Error(m.error)) : j.ok(m); };
    w.onerror = () => { penBroken = true; for (const j of w.waiting.values()) j.no(new Error("pen failed")); w.waiting.clear(); };
  }
  const w = pen, id = ++penJobs;
  // The first line waits for the model to download (5.8 MB, once), so it gets longer.
  return within(new Promise((ok, no) => { w.waiting.set(id, { ok, no }); w.postMessage({ id, text, writer, temperature, seed }); }), w.ready ? 30000 : 120000)
    .then((m) => { w.ready = true; return m; })
    .catch((x) => { if (pen === w) { w.terminate(); pen = null; } throw x; }); // a stuck pen is replaced by a fresh one
}
// Two queues, one job at a time: first writings come before read-backs, so every card gets its ink quickly
// and the slower checking and rewriting happens after.
const fastJobs = [], slowJobs = [];
let pumping = false;
async function pump() {
  if (pumping) return;
  pumping = true;
  while (fastJobs.length || slowJobs.length) { try { await (fastJobs.length ? fastJobs : slowJobs).shift()(); } catch (x) {} }
  pumping = false;
}
const enqueue = (job, fast) => new Promise((ok, no) => { (fast ? fastJobs : slowJobs).push(() => job().then(ok, no)); pump(); });
// Lay the lines out 0.8 apart and turn them into one SVG path, 100 units to a pen unit.
function compose(lines) {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  lines.forEach((l, i) => { lo[0] = Math.min(lo[0], l.lo[0]); lo[1] = Math.min(lo[1], l.lo[1] + i * 0.8); hi[0] = Math.max(hi[0], l.hi[0]); hi[1] = Math.max(hi[1], l.hi[1] + i * 0.8); });
  lo[0] -= 0.15; lo[1] -= 0.15; hi[0] += 0.15; hi[1] += 0.15;
  const d = [];
  lines.forEach((l, i) => {
    for (const s of l.strokes) {
      const xy = [];
      for (let k = 0; k < s.length; k += 2) xy.push([(s[k] - lo[0]) * 100, (s[k + 1] + i * 0.8 - lo[1]) * 100]);
      if (xy.length === 1) xy.push([xy[0][0] + 0.3, xy[0][1] + 0.3]);
      d.push("M" + xy.map(([u, v]) => `${u.toFixed(1)} ${v.toFixed(1)}`).join(" L"));
    }
  });
  return { vb: `0 0 ${((hi[0] - lo[0]) * 100).toFixed(0)} ${((hi[1] - lo[1]) * 100).toFixed(0)}`, d: d.join(" ") };
}
// What Claude reads: black ink on white, a bolder line than the card's, at the size the hands were screened at.
function inkPng(ink) {
  const [, , w, h] = ink.vb.split(" ").map(Number), k = 0.7, c = document.createElement("canvas");
  c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
  const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  x.scale(k, k); x.lineWidth = 4.3; x.lineCap = x.lineJoin = "round"; x.strokeStyle = "#000";
  x.stroke(new Path2D(ink.d));
  return c.toDataURL("image/png").split(",")[1];
}
const plain = (s) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
function likeness(a, b) {
  if (a === b) return 1;
  const m = a.length, n = b.length, row = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = row[0]; row[0] = i;
    for (let j = 1; j <= n; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return 1 - row[n] / Math.max(m, n, 1);
}
async function writeInk(e, writer) {
  if (writer !== hand() || penBroken) throw new Error("skipped"); // the hand changed while this waited its turn
  const lines = e.haiku.split("\n").map((t) => t.trim()).filter(Boolean), best = lines.map(() => null);
  let tries = 0;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const todo = lines.map((_, i) => i).filter((i) => !best[i] || best[i].score < 1);
    if (!todo.length) break;
    const fresh = {};
    for (const i of todo) fresh[i] = await penWrite(lines[i], writer, attempt ? 0.25 : 0, attempt);
    tries++;
    let read = null;
    try { read = (await within(api(`/api/entries/${e.key}/readink`, { png: inkPng(compose(lines.map((_, i) => fresh[i] || best[i].line))) }), 30000)).text; } catch (x) {}
    const got = read == null ? null : read.split("\n").map(plain).filter(Boolean);
    for (const i of todo) {
      const score = got && got.length === lines.length ? likeness(plain(lines[i]), got[i]) : 0;
      if (!best[i] || score > best[i].score) best[i] = { line: fresh[i], score };
    }
    if (read == null) break; // the read did not come back: keep the first writing rather than spend more
  }
  const ink = compose(best.map((b) => b.line));
  await api(`/api/entries/${e.key}/ink`, { hand: writer, ...ink, tries, ok: best.every((b) => b.score === 1) }).catch(() => {});
  return ink;
}
// The first writing (no retries), shown and saved at once; the read-back and any rewrites come later in verify().
async function firstInk(e, writer) {
  if (writer !== hand() || penBroken) throw new Error("skipped"); // the hand changed while this waited its turn
  const lines = e.haiku.split("\n").map((t) => t.trim()).filter(Boolean), out = [];
  for (const t of lines) out.push(await penWrite(t, writer, 0, 0));
  const ink = compose(out);
  api(`/api/entries/${e.key}/ink`, { hand: writer, ...ink, tries: 0, ok: false }).catch(() => {});
  return ink;
}
// Claude reads the ink back and bad lines are rewritten. The first writing is made again the same way (it is the same every time).
async function verify(e, writer, id) {
  const ink = await writeInk(e, writer);
  if (inks.get(id)?.d !== ink.d) { inks.set(id, ink); showInk(e.key, id); }
}
// Make sure the card has its ink in the chosen hand: fetch it if it was written before, else write it.
function wantInk(e) {
  const writer = hand(), id = `${e.key}/${writer}`;
  if (penBroken || inks.has(id) || inkBusy.has(id) || inkFailed.has(id) || !e.haiku) return;
  inkBusy.add(id);
  const stored = (e.inks || []).includes(writer), checked = stored && !(e.inks_unchecked || []).includes(writer);
  const got = stored ? within(api(`/api/ink/${e.key}/${writer}`), 30000) : enqueue(() => firstInk(e, writer), true);
  got.then((ink) => {
    inks.set(id, ink); showInk(e.key, id);
    if (!checked) enqueue(() => (writer === hand() ? verify(e, writer, id) : Promise.resolve()), false).catch(() => {});
  })
    .catch((x) => { if (x.message !== "skipped") { inkFailed.add(id); render(); } else if (penBroken) render(); })
    .finally(() => inkBusy.delete(id));
}
const inkSvg = (id, label) => { const k = inks.get(id); return `<svg class="ink reveal${seen.has(id) ? "" : " hide"}" data-ink="${esc(id)}" viewBox="${esc(k.vb)}" role="img" aria-label="${esc(label)}"><path d="${esc(k.d)}" stroke-width="${(INK_WEIGHT * 100 / 72).toFixed(2)}"/></svg>`; };
function showInk(key, id) {
  const e = entries.find((x) => x.key === key), t = document.querySelector(`.slide[data-k="${key}"] .f .txt`);
  if (!e || !t || id !== `${key}/${hand()}`) return;
  t.innerHTML = inkSvg(id, e.haiku);
  sharpen();
}
// Poems are 20px; a line too long for the card shrinks the whole poem (down to 15px) rather than wrap.
function fit() {
  for (const el of document.querySelectorAll(".fc .txt .poem")) {
    el.style.fontSize = "";
    for (let px = parseFloat(getComputedStyle(el).fontSize) - 1; el.scrollWidth > el.clientWidth + 1 && px >= 15; px--) el.style.fontSize = px + "px";
  }
}
document.fonts?.ready.then(fit);
addEventListener("resize", fit);
// Blur to sharp, once per page visit for each poem and each drawing.
function sharpen() {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const el of document.querySelectorAll(".ink.hide")) { el.classList.remove("hide"); seen.add(el.dataset.ink); }
  }));
}
const watcher = "IntersectionObserver" in window ? new IntersectionObserver((es) => {
  for (const x of es) if (x.isIntersecting) { const e = entries.find((y) => y.key === x.target.dataset.k); if (e) wantInk(e); }
}, { rootMargin: "200px" }) : null;
const PEN = false; // PenGPT handwriting is parked (Dec 10): poems are typed. Set true to bring it back.
const poem = (e) => {
  if (!PEN) return `<div class="txt"><p class="poem">${esc(e.haiku)}</p></div>`;
  const id = `${e.key}/${hand()}`;
  if (inks.has(id)) return `<div class="txt">${inkSvg(id, e.haiku)}</div>`;
  return `<div class="txt"><p class="poem${penBroken || inkFailed.has(id) ? "" : " ghost"}">${esc(e.haiku)}</p></div>`;
};

function slide(e) {
  const k = esc(e.key);
  if (e.status === "pending") return `<div class="slide" data-k="${k}"><div class="fc"><div class="in"><div class="f"><p class="wait"><span><span class="dot"></span>Writing…</span></p></div></div></div><div class="sub"></div></div>`;
  if (e.status === "failed") return `<div class="slide" data-k="${k}"><div class="fc"><div class="in"><div class="f"><p class="wait">This one did not come out.</p></div></div></div><div class="sub"><span></span><span class="acts"><button data-act="retry">Try again</button></span></div></div>`;
  if (e.status === "crisis") return `<div class="slide" data-k="${k}"><div class="fc"><div class="in"><div class="f"><div class="txt"><p class="note">${esc(e.haiku)}</p></div></div></div></div><div class="sub"><span></span>${e.decision ? "" : '<span class="acts"><button class="keep" data-act="seen">Thank you</button></span>'}</div></div>`;
  const face = settings.drawings
    ? `<div class="fc" role="button" tabindex="0" data-act="flip" aria-pressed="${flipped.has(e.key)}" aria-label="Turn the card over"><div class="in"><div class="f">${poem(e)}</div><div class="b">${art(e)}</div></div></div>`
    : `<div class="fc"><div class="in"><div class="f">${poem(e)}</div></div></div>`;
  const acts = e.decision === "saved" ? `<span class="acts"><span class="badge">Kept</span><button class="${e.published ? "keep" : ""}" data-act="publish" aria-pressed="${!!e.published}">${e.published ? "Published" : "Publish"}</button></span>`
    : e.decision ? "" : '<span class="acts"><button data-act="discarded">Discard</button><button class="keep" data-act="saved">Save</button></span>';
  const tag = e.version ? `<span class="vtag">${esc(e.version.split(",")[0])}</span>` : "";
  return `<div class="slide" data-k="${k}">${face}<div class="sub"><p class="hint">${tag}${settings.drawings ? (flipped.has(e.key) && e.images?.[settings.style || "penwash"] === "done" ? '<button class="turn" data-act="redraw">Redraw</button>' : "Tap to flip") : ""}</p>${acts}</div></div>`;
}

// Claude's honest read of the poem, on its own card right after it.
function take(e) {
  if (e.status !== "ready") return "";
  const t = e.take;
  const body = t ? `<div class="tk"><p class="lbl">Claude's read</p><p class="score">${esc(t.rating)}<span> / 10</span></p><p class="why">${esc(t.why)}</p><p class="rd">${esc(t.reading)}</p></div>`
    : e.take_status === "pending" ? `<p class="wait"><span><span class="dot"></span>Reading…</span></p>`
    : `<p class="wait"><span>${e.take_status === "failed" ? "The read did not come out." : "No read for this one yet."}<br><button class="turn" data-act="take">Ask Claude to read it</button></span></p>`;
  return `<div class="slide" data-k="${esc(e.key)}"><div class="fc"><div class="in"><div class="f">${body}</div></div></div><div class="sub"></div></div>`;
}

let toEnd = null, view = "all", lastDiscard = null, toastT = null;
function render() {
  const keep = {};
  document.querySelectorAll(".rail").forEach((r) => { keep[r.dataset.post] = r.scrollLeft; });
  const kept = view === "kept";
  const posts = entries.filter((e) => !e.of).sort((a, b) => b.created_at - a.created_at);
  const html = posts.map((p) => {
    const cards = entries.filter((x) => (x.key === p.key || x.of === p.key) && (kept ? x.decision === "saved" : x.decision !== "discarded"))
      .sort((a, b) => (a.of ? 1 : 0) - (b.of ? 1 : 0) || Number(a.key.slice(1)) - Number(b.key.slice(1)));
    if (kept && !cards.length) return "";
    // Claude's read is hidden from the feed for now; it still comes with Copy all.
    const n = cards.length + (kept ? 0 : 1);
    const more = kept ? "" : `<div class="slide" data-k="${esc(p.key)}"><button class="more" data-act="another">+ Another one</button></div>`;
    return `<section class="post"><div class="ph"><p class="w">${esc(p.text)}</p><span class="when">${esc(day(p.created_at))}</span></div>
      <div class="rail" data-post="${esc(p.key)}" data-n="${n}">${cards.map(slide).join("")}${more}</div>
      <p class="count2">1 / ${n}</p></section>`;
  }).join("");
  $("feed").innerHTML = html || (kept ? '<p class="empty">Nothing kept yet. Tap Save on a card you love.</p>' : "");
  $("vAll").setAttribute("aria-pressed", !kept);
  $("vKept").setAttribute("aria-pressed", kept);
  $("bar").hidden = !posts.length;
  document.querySelectorAll(".rail").forEach((r) => {
    const c = r.nextElementSibling, n = r.dataset.n;
    const upd = () => { const w = r.firstElementChild?.offsetWidth || 1; c.textContent = `${Math.min(n, Math.round(r.scrollLeft / (w + 12)) + 1)} / ${n}`; };
    r.addEventListener("scroll", upd, { passive: true });
    if (toEnd === r.dataset.post) { r.scrollLeft = r.scrollWidth; toEnd = null; }
    else if (keep[r.dataset.post] != null) r.scrollLeft = keep[r.dataset.post];
    upd();
  });

  if (!PEN) {}
  else if (watcher) { watcher.disconnect(); for (const el of document.querySelectorAll(".slide[data-k]")) if (entries.find((x) => x.key === el.dataset.k && x.status === "ready")) watcher.observe(el); }
  else entries.filter((x) => x.status === "ready" && x.decision !== "discarded").forEach(wantInk);
  sharpen();
  fit();
  if ($("hands")) $("hands").value = hand();
  $("artOn").setAttribute("aria-pressed", settings.drawings);
  document.querySelectorAll("#styles button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.style === (settings.style || "penwash")));
  $("styleRow").hidden = !settings.drawings;
  $("artOff").setAttribute("aria-pressed", !settings.drawings);
  $("ver").textContent = `Live poet: ${live || "unknown"}. ${PAGE}.`;
  $("cfg").textContent = [PAGE, live || "poet ?", PEN && "hand " + HANDS[hand()], settings.drawings ? models[settings.style || "penwash"] : "text only"].filter(Boolean).join(" · ");
}

document.body.addEventListener("keydown", (ev) => {
  if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches?.(".fc[data-act]")) { ev.preventDefault(); ev.target.click(); }
});
document.body.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-act]");
  if (!b) return;
  const k = b.closest("[data-k]")?.dataset.k;
  const a = b.dataset.act;
  if (a === "flip") {
    // Turn the card in place so the 3D turn animates, then re-render once it has landed (for the Redraw link).
    flipped.has(k) ? flipped.delete(k) : flipped.add(k);
    b.setAttribute("aria-pressed", flipped.has(k));
    // The drawing sharpens out of a blur the first time it is turned to.
    const img = b.querySelector("img.art.hide");
    if (img && flipped.has(k)) setTimeout(() => { img.classList.remove("hide"); seen.add(img.dataset.src); }, 180);
    clearTimeout(flipT); flipT = setTimeout(render, 600);
    return;
  }
  b.disabled = true;
  try {
    if (a === "another") { await api(`/api/entries/${k}/another`, {}); toEnd = k; }
    else if (a === "take") await api(`/api/entries/${k}/take`, {});
    else if (a === "draw") await api(`/api/entries/${k}/draw`, {});
    else if (a === "redraw") await api(`/api/entries/${k}/redraw`, {});
    else if (a === "retry") await api(`/api/entries/${k}/retry`, {});
    else if (a === "publish") await api(`/api/entries/${k}/publish`, { on: b.getAttribute("aria-pressed") !== "true" });
    else await api(`/api/entries/${k}/decision`, { decision: a });
    if (a === "discarded") showUndo(k);
    await load();
  } catch (x) { b.disabled = false; }
});
$("sendBtn").addEventListener("click", async () => {
  const text = $("page").value.trim();
  if (!text) return;
  $("sendBtn").disabled = true;
  try {
    await api("/api/entries", { text });
    $("page").value = ""; count();
    try { localStorage.removeItem(draftKey); } catch (e) {}
    view = "all";
    await load();
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (x) { if (x.message !== "locked") alertLine("Could not send this page. Your words are still in the box."); }
  finally { $("sendBtn").disabled = false; }
});
function alertLine(t) { $("status").hidden = false; $("status").textContent = t; }
function showUndo(k) {
  lastDiscard = k; $("toast").hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { $("toast").hidden = true; lastDiscard = null; }, 7000);
}
$("undo").addEventListener("click", async () => {
  const k = lastDiscard; $("toast").hidden = true; lastDiscard = null; clearTimeout(toastT);
  if (!k) return;
  try { await api(`/api/entries/${k}/decision`, { decision: "undo" }); await load(); } catch (x) {}
});
$("vAll").addEventListener("click", () => { view = "all"; render(); });
$("vKept").addEventListener("click", () => { view = "kept"; render(); });
// Copy every post as plain text: the word, each poem, its brief and Claude's read, to paste into a chat.
function asText() {
  const posts = entries.filter((e) => !e.of).sort((a, b) => b.created_at - a.created_at);
  return posts.map((p) => {
    const cards = entries.filter((x) => (x.key === p.key || x.of === p.key) && x.status === "ready")
      .sort((a, b) => (a.of ? 1 : 0) - (b.of ? 1 : 0) || Number(a.key.slice(1)) - Number(b.key.slice(1)));
    const body = cards.map((c, i) => {
      const lines = [`Card ${i + 1}${c.version ? ", " + c.version.split(",")[0] : ""}${c.decision === "saved" ? " (kept)" : c.decision === "discarded" ? " (discarded)" : ""}`, c.haiku];
      if (c.brief) lines.push(`Brief: ${[c.brief.underneath, c.brief.tone, c.brief.place].filter(Boolean).join(" | ")}`);
      if (c.take) lines.push(`Read: ${c.take.rating}/10, ${c.take.why} ${c.take.reading}`);
      return lines.join("\n");
    }).join("\n\n");
    return `## ${p.text} (${fmt(p.created_at)}, ${time(p.created_at)})\n\n${body || "No finished cards."}`;
  }).join("\n\n");
}
$("copyAll").addEventListener("click", async () => {
  const t = asText(), b = $("copyAll");
  let ok = false;
  try { await navigator.clipboard.writeText(t); ok = true; } catch (x) {
    const ta = document.createElement("textarea"); ta.value = t; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); try { ok = document.execCommand("copy"); } catch (y) {} ta.remove();
  }
  b.textContent = ok ? "Copied" : "Could not copy";
  setTimeout(() => { b.textContent = "Copy all"; }, 2000);
});
$("styles").addEventListener("click", async (ev) => {
  const b = ev.target.closest("button[data-style]");
  if (!b) return;
  settings.style = b.dataset.style; render();
  try { await api("/api/settings", { style: b.dataset.style }); } catch (x) {}
});
$("hands")?.addEventListener("change", async (ev) => {
  settings.hand = ev.target.value; render();
  try { await api("/api/settings", { hand: ev.target.value }); } catch (x) {}
});
const setArt = async (on) => { settings.drawings = on; render(); try { await api("/api/settings", { drawings: on }); await load(); } catch (x) {} };
$("artOn").addEventListener("click", () => setArt(true));
// The settings panel: open or closed is remembered on this phone.
function dock(open) {
  $("dock").hidden = !open; $("dockTab").setAttribute("aria-expanded", open);
  try { localStorage.setItem("hj-dock", open ? "1" : ""); } catch (x) {}
}
$("dockTab").addEventListener("click", () => { dock(true); $("dockX").focus(); });
$("dockX").addEventListener("click", () => { dock(false); $("dockTab").focus(); });
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !$("dock").hidden) { dock(false); $("dockTab").focus(); } });
try { if (localStorage.getItem("hj-dock")) dock(true); } catch (x) {}
// The look comes from /admin (title font, sizes, background, corners, shadow).
function look(l) {
  if (!l) return;
  const r = document.documentElement;
  r.dataset.title = l.title;
  for (const [k, v] of [["--bg", l.bg], ["--tsize", l.titleSize + "px"], ["--psize", l.poemSize + "px"], ["--pweight", l.poemWeight], ["--radius", l.radius + "px"], ["--shadow", l.shadow / 100]]) r.style.setProperty(k, v);
}
$("artOff").addEventListener("click", () => setArt(false));
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
load();
}

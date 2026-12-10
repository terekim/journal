{
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const time = (ts) => new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
$("today").textContent = fmt(Date.now());

let entries = [], settings = { drawings: true }, poll = null, live = "", models = {};
const PAGE = "page 30"; // bump on every change to this page, so we can tell which page the phone has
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
    entries = s.entries; settings = s.settings; live = s.live || ""; models = s.models || {};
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
    return `<img src="${whitened.get(src) || src}" data-src="${src}" alt="A drawing of the poem">`;
  }
  if (s === "pending") return `<p class="wait"><span><span class="dot"></span>Drawing…</span></p>`;
  if (s === "failed") return `<p class="wait"><span>The drawing did not come out.${e.image_err?.[st] ? `<br><small class="err">${esc(e.image_err[st])}</small>` : ""}<br><button class="turn" data-act="draw">Try again</button></span></p>`;
  return `<p class="wait"><span>No ${esc(STYLE_NAMES[st].toLowerCase())} drawing yet.<br><button class="turn" data-act="draw">Draw it in this style</button></span></p>`;
};
const poem = (e) => `<div class="txt"><p class="poem">${esc(e.haiku)}</p></div>`;

function slide(e) {
  const k = esc(e.key);
  if (e.status === "pending") return `<div class="slide" data-k="${k}"><div class="fc"><div class="in"><div class="f"><p class="wait"><span><span class="dot"></span>Writing…</span></p></div></div></div><div class="sub"></div></div>`;
  if (e.status === "failed") return `<div class="slide" data-k="${k}"><div class="fc"><div class="in"><div class="f"><p class="wait">This one did not come out.</p></div></div></div><div class="sub"><span></span><span class="acts"><button data-act="retry">Try again</button></span></div></div>`;
  if (e.status === "crisis") return `<div class="slide" data-k="${k}"><div class="fc"><div class="in"><div class="f"><div class="txt"><p class="note">${esc(e.haiku)}</p></div></div></div></div><div class="sub"><span></span>${e.decision ? "" : '<span class="acts"><button class="keep" data-act="seen">Thank you</button></span>'}</div></div>`;
  const face = settings.drawings
    ? `<div class="fc" role="button" tabindex="0" data-act="flip" aria-pressed="${flipped.has(e.key)}" aria-label="Turn the card over"><div class="in"><div class="f">${poem(e)}</div><div class="b">${art(e)}</div></div></div>`
    : `<div class="fc"><div class="in"><div class="f">${poem(e)}</div></div></div>`;
  const acts = e.decision === "saved" ? '<span class="badge">Kept</span>'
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
    return `<section class="post"><div class="ph"><p class="w">${esc(p.text)}</p><span class="when">${esc(fmt(p.created_at))}, ${esc(time(p.created_at))}</span></div>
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

  $("artOn").setAttribute("aria-pressed", settings.drawings);
  document.querySelectorAll("#styles button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.style === (settings.style || "penwash")));
  $("styles").hidden = !settings.drawings || !posts.length;
  $("artOff").setAttribute("aria-pressed", !settings.drawings);
  $("ver").textContent = `Live poet: ${live || "unknown"}. ${PAGE}.`;
  $("cfg").textContent = [PAGE, live || "poet ?", settings.drawings ? models[settings.style || "penwash"] : "text only"].filter(Boolean).join(" · ");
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
const setArt = async (on) => { settings.drawings = on; render(); try { await api("/api/settings", { drawings: on }); await load(); } catch (x) {} };
$("artOn").addEventListener("click", () => setArt(true));
$("artOff").addEventListener("click", () => setArt(false));
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
load();
}

{
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const time = (ts) => new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
$("today").textContent = fmt(Date.now());

let entries = [], settings = { drawings: true }, poll = null;
const flipped = new Set(), opened = new Set();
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
    entries = s.entries; settings = s.settings;
    $("status").hidden = true; $("lock").hidden = true; $("app").hidden = false;
    render();
    const busy = entries.some((e) => e.status === "pending" || e.image_status === "pending");
    clearTimeout(poll);
    if (busy) poll = setTimeout(load, 4000);
  } catch (x) {
    if (x.message !== "locked") { $("status").hidden = false; $("status").textContent = "Could not reach your journal. Pull down to try again."; }
  }
}

const back = (e) => {
  if (!settings.drawings) return "";
  if (e.has_image) return `<img src="/api/image/${esc(e.key)}" alt="A drawing of the haiku">`;
  if (e.image_status === "pending") return `<p class="wait"><span><span class="dot"></span>Drawing…</span></p>`;
  if (e.image_status === "failed") return `<p class="wait"><span>The drawing did not come out.<br><button class="turn" data-act="retry">Try again</button></span></p>`;
  return `<p class="wait">No drawing for this one.</p>`;
};

function render() {
  const open = entries.filter((e) => (e.status === "ready" || e.status === "crisis") && !e.decision);
  $("morning").innerHTML = open.map((e) => e.status === "crisis" ? `
    <div class="card" data-k="${esc(e.key)}"><p class="from">For your page of ${esc(fmt(e.created_at))}</p>
      <p class="note">${esc(e.haiku)}</p>
      <div class="row"><button class="keep" data-act="seen">Thank you</button></div></div>` : `
    <div class="card${flipped.has(e.key) ? " flipped" : ""}" data-k="${esc(e.key)}"><span class="seal" aria-hidden="true">詩</span><p class="from">For your page of ${esc(fmt(e.created_at))}</p>
      ${settings.drawings ? `
      <div class="front">${back(e)}<button class="turn" data-act="flip">Turn over to read the haiku</button></div>
      <div class="back"><p class="poem">${esc(e.haiku)}</p><button class="turn" data-act="flip">Turn back to the drawing</button></div>` : `
      <div class="front"><p class="poem">${esc(e.haiku)}</p></div>`}
      <div class="row"><button data-act="discarded">Discard</button><button class="keep" data-act="saved">Save</button></div>
      <p style="text-align:center;margin:10px 0 -8px"><button class="turn" style="margin:0" data-act="another">Another one</button></p></div>`).join("");

  const waiting = entries.filter((e) => !e.decision && !open.includes(e));
  $("sealed").innerHTML = waiting.length ? `<section><h2>Being written</h2>${waiting.map((e) => {
    const s = e.status === "pending" ? '<span class="dot"></span>Writing your card…' : "No haiku passed the checks this time.";
    const act = e.status === "failed" ? '<button data-act="retry">Try again</button>' : "";
    return `<div class="sealed" data-k="${esc(e.key)}"><div><p>Page of ${esc(fmt(e.created_at))}</p><p class="s">${s}</p></div>${act}</div>`;
  }).join("")}</section>` : "";

  const kept = entries.filter((e) => e.decision === "saved");
  $("keptS").hidden = !kept.length;
  $("kept").innerHTML = kept.map((e) => `<div class="k" data-k="${esc(e.key)}"><p class="poem">${esc(e.haiku)}</p>
    <div class="d"><span>${esc(fmt(e.created_at))}</span><span>${settings.drawings ? '<button class="link" data-act="art">Drawing</button>' : ""}<button class="link" data-act="page">Show the page</button></span></div>
    <div class="artbox" ${opened.has("a" + e.key) ? "" : "hidden"}>${back(e)}</div>
    <p class="page" ${opened.has("p" + e.key) ? "" : "hidden"}>${esc(e.text)}</p></div>`).join("");

  const all = entries.filter((e) => !e.of);
  $("pagesS").hidden = !all.length;
  const cards = (e) => entries.filter((x) => x.key === e.key || x.of === e.key);
  const tag = (e) => { const c = cards(e); const kept = c.filter((x) => x.decision === "saved").length; return `${c.length} card${c.length === 1 ? "" : "s"}${kept ? `, ${kept} kept` : ""}`; };
  $("pages").innerHTML = all.map((e) => `<div class="k pg${opened.has("g" + e.key) ? " open" : ""}" data-k="${esc(e.key)}"><div class="d"><span>${esc(fmt(e.created_at))}, ${esc(time(e.created_at))} · ${esc(tag(e))}</span><span><button class="link" data-act="another">Another card</button><button class="link" data-act="more">${opened.has("g" + e.key) ? "Show less" : "Read all"}</button></span></div>
    <p class="t">${esc(e.text)}</p>${opened.has("g" + e.key) ? cards(e).filter((x) => x.haiku && x.status === "ready").map((x) => `<p class="h">${esc(x.haiku)}</p>`).join("") : ""}</div>`).join("");

  $("artOn").setAttribute("aria-pressed", settings.drawings);
  $("artOff").setAttribute("aria-pressed", !settings.drawings);
  const v = entries.find((e) => e.version);
  $("ver").textContent = v ? `Prompts and model: ${v.version}.` : "";
}

const toggle = (id) => (opened.has(id) ? opened.delete(id) : opened.add(id));
document.body.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-act]");
  if (!b) return;
  const k = b.closest("[data-k]")?.dataset.k;
  const a = b.dataset.act;
  if (a === "flip") { flipped.has(k) ? flipped.delete(k) : flipped.add(k); return render(); }
  if (a === "art") { toggle("a" + k); return render(); }
  if (a === "page") { toggle("p" + k); return render(); }
  if (a === "more") { toggle("g" + k); return render(); }
  b.disabled = true;
  try {
    if (a === "another") { await api(`/api/entries/${k}/another`, {}); window.scrollTo({ top: 0, behavior: "smooth" }); }
    else if (a === "retry") await api(`/api/entries/${k}/retry`, {});
    else await api(`/api/entries/${k}/decision`, { decision: a });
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
    await load();
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (x) { if (x.message !== "locked") alertLine("Could not send this page. Your words are still in the box."); }
  finally { $("sendBtn").disabled = false; }
});
function alertLine(t) { $("status").hidden = false; $("status").textContent = t; }

const setArt = async (on) => { settings.drawings = on; render(); try { await api("/api/settings", { drawings: on }); await load(); } catch (x) {} };
$("artOn").addEventListener("click", () => setArt(true));
$("artOff").addEventListener("click", () => setArt(false));
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
load();
}

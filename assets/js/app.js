// PLUG front end. Real data only: every number comes from the API, and with
// no API (before launch, or the github.io preview) the page shows empty states.
import { smooth } from "../fx/smooth.js";
import { grain } from "../fx/grain.js";

document.documentElement.classList.add("js");
const { gsap, ScrollTrigger } = window;
gsap.registerPlugin(ScrollTrigger, window.DrawSVGPlugin);

const API = (document.querySelector('meta[name="plug-api"]')?.content || "").replace(/\/$/, "");
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (w) => (w ? `${w.slice(0, 4)}…${w.slice(-4)}` : "");
const fmtSol = (n) => {
  if (!n) return "0";
  if (n < 0.001) return n.toFixed(6);
  if (n < 1) return n.toFixed(4);
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
};
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const phone = () => innerWidth <= 900;

/* ---------- state ---------- */
const S = {
  live: false, mint: null, cut: 50, minHold: 100000, roundSeconds: 600, nextRoundAt: null,
  wallet: null, provider: null, me: null, board: [], busy: false, err: null,
  ref: readRef(),
};

function readRef() {
  const q = new URLSearchParams(location.search).get("r");
  const p = location.pathname.match(/\/r\/([a-z0-9]{4,16})\/?$/);
  const c = (q || (p && p[1]) || "").toLowerCase();
  return /^[a-z0-9]{4,16}$/.test(c) ? c : null;
}

async function api(path, body) {
  if (API === "off") throw new Error("Not live yet."); // static preview with no engine behind it
  const res = await fetch(API + path, body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

/* ---------- wallet ---------- */
function providers() {
  const out = [];
  const ph = window.phantom?.solana;
  if (ph?.isPhantom) out.push({ name: "Phantom", p: ph });
  if (window.solflare?.isSolflare) out.push({ name: "Solflare", p: window.solflare });
  if (window.backpack?.solana) out.push({ name: "Backpack", p: window.backpack.solana });
  if (!out.length && window.solana?.connect) out.push({ name: "Wallet", p: window.solana });
  return out;
}

async function connect(entry) {
  S.err = null;
  try {
    const r = await entry.p.connect();
    const pk = r?.publicKey || entry.p.publicKey;
    S.wallet = pk.toString();
    S.provider = entry.p;
    $("#wallet-chip").hidden = false;
    $("#wallet-chip").innerHTML = `${short(S.wallet)} <button type="button" id="disc">Disconnect</button>`;
    $("#disc").onclick = disconnect;
    await loadMe();
  } catch (e) {
    S.err = e?.message?.includes("User rejected") ? "Connection cancelled." : "Couldn't connect that wallet.";
  }
  render();
}
function disconnect() {
  try { S.provider?.disconnect?.(); } catch {}
  S.wallet = S.provider = S.me = null;
  $("#wallet-chip").hidden = true;
  render();
}

function b64(bytes) {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}

async function signAndSend(purpose) {
  S.busy = true; S.err = null; render();
  try {
    const { nonce, message } = await api("/api/nonce", { wallet: S.wallet, purpose, code: purpose === "join" ? S.ref : undefined });
    const out = await S.provider.signMessage(new TextEncoder().encode(message), "utf8");
    const sig = out?.signature || out;
    const signature = b64(new Uint8Array(sig));
    if (purpose === "create") {
      await api("/api/link/create", { wallet: S.wallet, nonce, signature });
      toast("Your link is ready.");
    } else {
      const r = await api("/api/link/join", { wallet: S.wallet, nonce, signature });
      toast(r.linked ? "Plugged in. Buy anywhere and it counts." : "This wallet was already linked.");
    }
    await loadMe();
    plugIn();
  } catch (e) {
    S.err = /reject|cancel/i.test(e.message) ? "Signature cancelled." : e.message;
  }
  S.busy = false;
  render();
}

/* ---------- data ---------- */
async function loadState() {
  try {
    const s = await api("/api/state");
    Object.assign(S, { live: s.live, mint: s.mint, cut: s.refCutPct, minHold: s.minHoldPlug, roundSeconds: s.roundSeconds, nextRoundAt: s.nextRoundAt, totals: s.totals, links: s.links, engine: s.engine, note: s.note });
  } catch {
    S.live = false; // no API reachable: pre-launch preview
  }
}
async function loadBoard() {
  if (!S.live) return;
  try { S.board = (await api("/api/leaderboard")).rows || []; } catch { S.board = []; }
}
async function loadMe() {
  if (!S.live || !S.wallet) return;
  try { S.me = await api(`/api/me/${S.wallet}`); } catch { S.me = null; }
}

/* ---------- render ---------- */
const linkFor = (code) => `${location.origin}${location.pathname.replace(/\/r\/[a-z0-9]+\/?$/, "/")}?r=${code}`;
const pumpUrl = () => `https://pump.fun/coin/${S.mint}`;

function viewLink() {
  const busy = S.busy ? " aria-busy=\"true\" disabled" : "";
  const err = S.err ? `<p class="err">${esc(S.err)}</p>` : "";
  const from = S.ref ? `<span class="from">Sent by link ${esc(S.ref)}</span>` : "";

  if (!S.live) {
    return `${from}<h2 class="state-h">${S.ref ? "Plug in at launch" : "Get your link"}</h2>
      <p class="state-p">${S.ref
        ? "This link works the minute $PLUG launches. Come back to it then, sign once, and you're in."
        : "Links open the minute $PLUG launches. Hold $PLUG, sign once, and every wallet you bring in pays you."}</p>
      <div class="kpis" aria-label="Your numbers"><div><dt>Wallets</dt><dd>0</dd></div><div><dt>Earned</dt><dd>0<small>SOL</small></dd></div><div><dt>Owed</dt><dd>0<small>SOL</small></dd></div></div>
      <p class="fine">Nothing to connect yet. No sign-ups before launch.</p>`;
  }

  if (!S.wallet) {
    const list = providers();
    const btns = list.length
      ? `<div class="wallet-pick">${list.map((w, i) => `<button class="btn btn-solid btn-wide" data-w="${i}" type="button">Connect ${esc(w.name)}</button>`).join("")}</div>`
      : /Android|iPhone|iPad/i.test(navigator.userAgent)
        ? `<a class="btn btn-solid btn-wide" href="https://phantom.app/ul/browse/${encodeURIComponent(location.href)}?ref=${encodeURIComponent(location.origin)}">Open in Phantom</a>`
        : `<p class="state-p">Install Phantom or Solflare to sign in.</p>`;
    return `${from}<h2 class="state-h">${S.ref ? "Plug in first" : "Get your link"}</h2>
      <p class="state-p">${S.ref
        ? "Connect and sign once to lock your wallet to this link. Then buy anywhere: every trade counts."
        : `Hold <b>${S.minHold.toLocaleString("en-US")} $PLUG</b>, sign one message, and you get a link. You earn <b>${S.cut}%</b> of the creator fees every wallet you bring in makes.`}</p>
      ${btns}${err}<p class="fine">Signing is free. It never sends a transaction.</p>`;
  }

  const me = S.me || {};
  // Came through a link, not yet linked, and not a referrer: the join flow.
  if (S.ref && !me.linkedTo && !me.code) {
    return `${from}<h2 class="state-h">Lock it in</h2>
      <p class="state-p">Sign once to link <b>${short(S.wallet)}</b> to this referrer. It's permanent, and it's only for wallets new to $PLUG.</p>
      <button class="btn btn-cobalt btn-wide" id="do-join" type="button"${busy}>${S.busy ? "Waiting for your wallet…" : "Sign and plug in"}</button>${err}`;
  }
  if (me.linkedTo && !me.code) {
    return `<span class="from">Linked to ${esc(me.linkedTo)}</span><h2 class="state-h">You're plugged in</h2>
      <p class="state-p">Buy $PLUG anywhere. When you hold ${S.minHold.toLocaleString("en-US")}, make your own link here.</p>
      <a class="btn btn-solid btn-wide" href="${pumpUrl()}" target="_blank" rel="noopener">Buy on pump.fun</a>
      <button class="btn btn-wide" id="do-create" type="button" style="margin-top:8px;border-color:var(--i12)"${busy}>Make my link</button>${err}`;
  }
  if (!me.code) {
    return `<h2 class="state-h">Get your link</h2>
      <p class="state-p">You need <b>${S.minHold.toLocaleString("en-US")} $PLUG</b> in <b>${short(S.wallet)}</b>. Sign once and your link is made.</p>
      <button class="btn btn-cobalt btn-wide" id="do-create" type="button"${busy}>${S.busy ? "Waiting for your wallet…" : "Sign and get my link"}</button>${err}
      <p class="fine">Signing is free. It never sends a transaction.</p>`;
  }
  const url = linkFor(me.code);
  const rows = (me.wallets || []).slice(0, 4).map((w) =>
    `<li><span>${short(w.wallet)}</span><span class="muted">${fmtSol(w.volumeSol)} SOL vol</span><span>${fmtSol(w.earnSol)} SOL</span></li>`).join("");
  const more = (me.wallets || []).length > 4 ? `<li><span class="muted">and ${me.wallets.length - 4} more</span><span></span><span></span></li>` : "";
  return `<h2 class="state-h">Your link</h2>
    <div class="linkbox"><output>${esc(url.replace(/^https?:\/\//, ""))}</output>
      <button class="btn btn-solid" id="copy-link" type="button">Copy</button>
      <a class="btn btn-cobalt" target="_blank" rel="noopener" href="https://x.com/intent/post?text=${encodeURIComponent(`Plug in through my link and I get a cut of your fees. You get your own link too.\n${url}`)}">Post</a></div>
    <dl class="kpis"><div><dt>Wallets</dt><dd>${(me.wallets || []).length}</dd></div>
      <div><dt>Earned</dt><dd>${fmtSol(me.earnedSol)}<small>SOL</small></dd></div>
      <div><dt>Next payout</dt><dd>${fmtSol(me.owedSol)}<small>SOL</small></dd></div></dl>
    ${rows ? `<ul class="wlist">${rows}${more}</ul>` : `<p class="fine">No wallets yet. Share the link: anyone new who signs through it is yours.</p>`}
    ${me.pendingSol ? `<p class="fine">${fmtSol(me.pendingSol)} SOL more is waiting for the next fee claim.</p>` : ""}${err}`;
}

function render() {
  $("#state-body").innerHTML = viewLink();
  document.querySelectorAll("[data-w]").forEach((b) => (b.onclick = () => connect(providers()[+b.dataset.w])));
  $("#do-join") && ($("#do-join").onclick = () => signAndSend("join"));
  $("#do-create") && ($("#do-create").onclick = () => signAndSend("create"));
  $("#copy-link") && ($("#copy-link").onclick = () => copy(linkFor(S.me.code), "Link copied."));

  // mini board + full board
  const board = S.board || [];
  $("#mini-board").innerHTML = board.length
    ? board.slice(0, 7).map((r) => `<li><span class="who">${short(r.wallet)}</span><span class="amt">${fmtSol(r.earnedSol)} SOL</span></li>`).join("")
    : `<li class="empty">${S.live ? "No referrers on the board yet. The first link to bring in a trader takes the top spot." : "The board fills up after launch."}</li>`;
  $("#board-rows").innerHTML = board.length
    ? board.map((r, i) => `<div class="tr${r.wallet === S.wallet ? " me" : ""}" role="row"><span class="rk">${String(i + 1).padStart(2, "0")}</span>
        <span class="who">${short(r.wallet)} <span style="color:var(--i55)">· ${esc(r.code)}</span></span>
        <span class="big">${r.wallets}</span><span class="hide-s">${fmtSol(r.volumeSol)} SOL</span><span class="big">${fmtSol(r.earnedSol)}</span></div>`).join("")
    : `<div class="board-empty"><p>${S.live ? "Nobody's on the board yet." : "The board starts at launch."}</p><span>${S.live ? "Make a link, bring in one trader, and you're first." : "Every referrer and what they've earned will show here, straight from the payout ledger."}</span></div>`;

  // numbers
  const t = S.totals;
  $("#s-refs").textContent = t ? t.referrers.toLocaleString("en-US") : "0";
  $("#s-linked").textContent = t ? t.linked.toLocaleString("en-US") : "0";
  $("#s-paid").textContent = `${t ? fmtSol(t.paidSol) : "0"} SOL`;
  document.querySelectorAll("#cut-a, .cut-b").forEach((e) => (e.textContent = `${S.cut}%`));
  $("#s-cut").textContent = `${S.cut}%`;
  document.querySelectorAll(".min-hold").forEach((e) => (e.textContent = S.minHold.toLocaleString("en-US")));

  // CA + buy
  const ca = $("#ca");
  if (S.mint) {
    ca.disabled = false;
    $("#ca-v").textContent = short(S.mint);
    ca.onclick = () => copy(S.mint, "Contract address copied.");
    ["#buy-nav", "#buy-foot"].forEach((s) => { const a = $(s); a.href = pumpUrl(); a.target = "_blank"; a.rel = "noopener"; a.removeAttribute("aria-disabled"); });
    $("#foot-ca").textContent = `CA ${S.mint}`;
  }
  const links = S.links || {};
  $("#foot-links").innerHTML = [links.x && `<a href="${esc(links.x)}" target="_blank" rel="noopener">X</a>`, links.telegram && `<a href="${esc(links.telegram)}" target="_blank" rel="noopener">Telegram</a>`].filter(Boolean).join("");
  $("#engine-dot").classList.toggle("live", S.live);
  $("#engine-text").textContent = S.live ? (S.note || "Live. Paying every 10 minutes") : "Not launched yet";
}

/* ---------- countdown (epoch-aligned, same as the engine) ---------- */
function tick() {
  const el = $("#countdown"), fill = $("#cd-fill");
  if (!S.live) { el.textContent = "Starts at launch"; el.classList.add("idle"); fill.style.width = "0"; return; }
  el.classList.remove("idle");
  const ms = S.roundSeconds * 1000;
  const next = Math.ceil((Date.now() + 1) / ms) * ms;
  const left = Math.max(0, next - Date.now());
  const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
  el.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  fill.style.width = `${(1 - left / ms) * 100}%`;
}

/* ---------- small things ---------- */
let toastT;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.classList.add("on");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2600);
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast("Couldn't copy. Select it instead."); }
}
document.querySelectorAll('[role="tab"]').forEach((tab) => tab.addEventListener("click", () => {
  document.querySelectorAll('[role="tab"]').forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
  $("#view-link").hidden = tab.id !== "tab-link";
  $("#view-board").hidden = tab.id !== "tab-board";
}));

/* ---------- giant title fitted to its box (Range width, not element width) ---------- */
function fitTitle() {
  const h = $("#hero-title"), box = h.parentElement;
  const avail = box.clientWidth;
  h.style.setProperty("--fit", "100px");
  const spans = [...h.querySelectorAll("span")];
  const widthAt = () => {
    if (phone()) return Math.max(...spans.map((s) => { const r = document.createRange(); r.selectNodeContents(s); return r.getBoundingClientRect().width; }));
    const r = document.createRange(); r.selectNodeContents(h); return r.getBoundingClientRect().width;
  };
  const w = widthAt();
  const size = Math.min(phone() ? 170 : 300, (100 * avail * 0.995) / w);
  h.style.setProperty("--fit", `${size}px`);
}

/* ---------- the plug: placed against the socket, slides in on connect ---------- */
const PRONG = { upY: 0.494, lowY: 0.672, upX: 0.008, lowX: 0.075, thick: 0.05 }; // measured on plug-side.png
let plugged = false;
function placePlug() {
  const plug = $("#plug"), panel = $("#panel"), grid = plug.parentElement;
  if (phone()) { plug.style.left = plug.style.top = ""; gsap.set(plug, { x: plugged ? -14 : 0 }); return; }
  // offset* ignore transforms, so the entrance animation can't skew the maths
  const pTop = panel.offsetTop, pH = panel.offsetHeight, pRight = panel.offsetLeft + panel.offsetWidth;
  const W = plug.offsetWidth, H = W * (550 / 1118);
  const midY = pTop + pH * 0.5;
  plug.style.top = `${midY - PRONG.upY * H}px`;
  plug.style.left = `${pRight - PRONG.upX * W}px`;
  const gap = Math.min(110, innerWidth * 0.06);
  const inX = -(PRONG.lowX * W) - 12; // both tips hidden behind the socket
  gsap.set(plug, { x: plugged ? inX : gap });
  plug.classList.add("placed");
  const slotA = panel.querySelector(".slot-a"), slotB = panel.querySelector(".slot-b");
  const t = Math.max(8, PRONG.thick * H);
  [slotA, slotB].forEach((s) => (s.style.height = `${t}px`));
  slotA.style.setProperty("--y", `${midY - pTop - t / 2}px`);
  slotB.style.setProperty("--y", `${midY - pTop + (PRONG.lowY - PRONG.upY) * H - t / 2}px`);
  placePlug.inX = inX; placePlug.gap = gap;
}
function plugIn() {
  if (plugged) return;
  plugged = true;
  const plug = $("#plug");
  const x = phone() ? -14 : placePlug.inX;
  if (reduce) { gsap.set(plug, { x }); return; }
  gsap.timeline()
    .to(plug, { x: (phone() ? 0 : placePlug.gap) + 18, duration: 0.25, ease: "power2.out" })
    .to(plug, { x, duration: 0.42, ease: "expo.in" })
    .to("#panel", { x: -6, duration: 0.07, yoyo: true, repeat: 1, ease: "power1.inOut" }, "<0.4")
    .fromTo("#spark", { opacity: 0.95, scale: 0.4 }, { opacity: 0, scale: 1.8, duration: 0.5, ease: "power2.out" }, "<");
}

/* ---------- entrance (the one orchestrated moment) ---------- */
function entrance() {
  if (reduce) return;
  const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
  tl.from(".hero-title .ht-a, .hero-title .ht-b", { yPercent: 105, duration: 1.1, stagger: 0.08, clipPath: "inset(0 0 100% 0)" })
    .from(".hero-sub", { y: 16, opacity: 0, duration: 0.8 }, 0.35)
    .from("#panel", { y: 30, opacity: 0, duration: 0.9 }, 0.45)
    .from("#plug img, #plug .cable", { x: () => innerWidth * 0.6, duration: 1.3, ease: "expo.out" }, 0.55)
    .from(".strip > div", { y: 12, opacity: 0, duration: 0.6, stagger: 0.06 }, 0.8);
}

/* ---------- the wire in "How it pays" ---------- */
function drawWire() {
  const svg = $("#wire-svg"), wire = $("#wire");
  const nodes = [...wire.querySelectorAll(".n")];
  const w = wire.clientWidth, h = wire.clientHeight;
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const pts = nodes.map((n) => { const r = n.getBoundingClientRect(), b = wire.getBoundingClientRect(); return [r.left - b.left + r.width / 2, r.top - b.top + r.height / 2]; });
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    if (Math.abs(y1 - y0) < 4) d += ` L ${x1} ${y1}`;
    else { const my = (y0 + y1) / 2; d += ` C ${x0} ${my}, ${x1} ${my}, ${x1} ${y1}`; }
  }
  svg.innerHTML = `<path d="${d}" fill="none" stroke="#0a0e26" stroke-width="3" stroke-linecap="round" opacity=".14"/>
    <path id="wire-live" d="${d}" fill="none" stroke="#1d3cf2" stroke-width="3" stroke-linecap="round"/>`;
  if (reduce) return;
  ScrollTrigger.getById("wire")?.kill();
  gsap.fromTo("#wire-live", { drawSVG: "0%" }, { drawSVG: "100%", ease: "none", scrollTrigger: { id: "wire", trigger: wire, start: "top 75%", end: "bottom 55%", scrub: 0.6 } });
}

/* ---------- nav colour per section ---------- */
function navWatch() {
  const nav = $("#nav");
  const set = (bg, paper) => { nav.style.setProperty("--navbg", bg); nav.classList.toggle("on-paper", paper); };
  [["#how", "#f3f1ea", true], ["#rules", "#0a0e26", false], ["#board", "#f3f1ea", true], ["#foot", "#1d3cf2", false]].forEach(([sel, bg, paper]) => {
    ScrollTrigger.create({ trigger: sel, start: `top ${parseInt(getComputedStyle(document.documentElement).getPropertyValue("--nav")) || 64}px`, end: "bottom top",
      onToggle: (st) => st.isActive && set(bg, paper) });
  });
  ScrollTrigger.create({ trigger: ".hero", start: "top top", end: "bottom 64px", onToggle: (st) => st.isActive && set("#1d3cf2", false) });
  const sc = () => nav.classList.toggle("scrolled", scrollY > 8);
  addEventListener("scroll", sc, { passive: true }); sc();
}

/* ---------- boot ---------- */
(async function boot() {
  smooth();
  grain({ opacity: 0.05 });
  render();
  tick();
  setInterval(tick, 1000);
  await document.fonts.ready;
  fitTitle();
  placePlug();
  entrance();
  drawWire();
  navWatch();
  addEventListener("resize", () => { fitTitle(); placePlug(); drawWire(); });
  if (S.ref) $("#panel").scrollIntoView?.({ block: "nearest" });

  await loadState();
  await loadBoard();
  render();
  placePlug();
  ScrollTrigger.refresh();
  if (S.live) setInterval(async () => { await loadState(); await loadBoard(); await loadMe(); render(); }, 30_000);
})();

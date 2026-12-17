/* Collection: the units you own (Inventory), what they're worth over time (Stats),
   value / collector ranks that pay XP once each (Ranks, claim_xp_task colv1-7 / colc1-7)
   and the public collections leaderboard with fake-item reports (collection-leaderboard.sql).
   collection.html is yours; collection.html?id=<discord id> is someone else's, read-only,
   and only if they made it public. Saved through the col_* functions (sql/collections.sql). */
(() => {
  const $ = id => document.getElementById(id);
  const { el } = BB;
  const asked = new URLSearchParams(location.search).get("id");
  const ERR = {
    "col:login": "Log in to keep a collection.",
    "col:profile": "Create your Bloombot account first.",
    "col:bad_item": "That unit isn't on the value list.",
    "col:full": "Your collection is full (500 different units).",
    "col:bad_user": "That trader doesn't exist.",
  };
  const codeOf = e => (String((e && e.message) || e || "").match(/col:[a-z_]+/) || [])[0];
  const errText = e => ERR[codeOf(e)] || "Something went wrong. Try again.";
  const rpc = async (fn, args) => { const { data, error } = await BB.sb.rpc(fn, args || {}); if (error) throw error; return data; };

  let me = null, mine = false, values = [], byName = new Map(), rows = [], pub = false, started = false;
  let order = [];               // row order: sorted on load / sort change, then kept while you edit
  let sortBy = "worth";
  const picked = new Set();
  const timers = new Map();
  const rowEls = new Map();     // name -> { d, n, sum } so + and − update one row instead of redrawing all
  const pastCache = new Map();
  const RAR = ["secret", "leaderboard", "exclusive", "godly", "mythic", "legendary", "epic", "rare", "uncommon", "common", "lowrarityvaluable", "item"];
  const RCOL = { secret: "#3b3f4a", leaderboard: "#dc3232", exclusive: "#e07a10", godly: "#f5c83c", mythic: "#a94fff", legendary: "#f0a020", epic: "#8a3ff0", rare: "#14aeea", uncommon: "#28a828", common: "#6b7280", lowrarityvaluable: "#1f9d8a", item: "#5b6b8a" };
  const rkey = it => String((it && it.rarity) || "").toLowerCase().replace(/\W/g, "");
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);

  /* Ranks. Needs and XP must match collection-ranks.sql (col_rank_need, xp_task_amount)
     and XP_TASKS in the bot. Tier 0 is where everyone starts. */
  const TRACKS = {
    v: { title: "Value rank", what: "Total value of your collection", unit: "value", fmt: n => BB.fmt(n), tiers: [
      ["Pebble", 0, 0], ["Bronze", 1e3, 20], ["Silver", 5e3, 30], ["Gold", 15e3, 50],
      ["Emerald", 5e4, 75], ["Sapphire", 15e4, 100], ["Amethyst", 4e5, 150], ["Ruby", 1e6, 200]] },
    c: { title: "Collector rank", what: "Different units in your collection", unit: "units", fmt: n => Math.round(n).toLocaleString(), tiers: [
      ["Newcomer", 0, 0], ["Picker", 10, 20], ["Gatherer", 25, 30], ["Collector", 50, 50],
      ["Curator", 100, 75], ["Archivist", 150, 100], ["Master Collector", 225, 150], ["Completionist", 300, 200]] },
  };
  const tierOf = (k, n) => { const t = TRACKS[k].tiers; let i = 0; while (i + 1 < t.length && n >= t[i + 1][1]) i++; return i; };
  const rankImg = (k, i) => "img/crank_" + k + i + ".png";
  let claims = null;            // task -> { status, reason }, for your own ranks (null: not loaded / not yours)
  /* a rank counts as claimed once Bloombot has it (pending, processing or given). A failed
     one shows why and can be tried again, but never adds to "+XP" or "Claim all". */
  const claimed = task => { const c = claims && claims.get(task); return !!c && c.status !== "failed"; };
  const failedClaim = task => { const c = claims && claims.get(task); return c && c.status === "failed" ? c : null; };
  let claimWatch = null;
  let lastTier = null;          // { v, c } after the first draw, to cheer a rank up
  let tab = "inventory";
  const dirty = { stats: true, ranks: true, lb: true };
  let modHidden = false;        // a moderator took your collection off the leaderboard: no rank XP
  let isOwner = false, lbKind = "value";
  const lbCache = {};
  let range = 90;

  /* Value 30 days ago from the price history: the last point on or before then. */
  function past(it) {
    if (pastCache.has(it.name)) return pastCache.get(it.name);
    const h = (it.history || []).filter(p => p[1] > 0);
    let v = null;
    if (!h.length) v = it.est;
    else {
      const cut = Date.now() - 30 * 864e5;
      for (const [d, x] of h) if (new Date(d).getTime() <= cut) v = x;
      if (v == null) v = h[0][1];
    }
    pastCache.set(it.name, v);
    return v;
  }
  /* the 30-day move the value list shows (change_30d skips stale catch-ups) */
  const move = it => (it && it.change_30d != null ? it.change_30d : null);
  /* one unit's 30-day move and what it did to your value, both from that same number, so the
     percent and the gain never disagree */
  function moveOf(r) {
    const it = byName.get(r.name), mv = move(it);
    if (!it || mv == null || !(it.est > 0) || mv <= -100) return null;
    const then = it.est / (1 + mv / 100);
    return { r, it, mv, gain: Math.round((it.est - then) * r.qty) };
  }
  /* demand out of 10 ("8", "8/10", "7.5") */
  const demandOf = it => { const m = String((it && it.demand) || "").match(/\d+(?:\.\d+)?/); const n = m ? Number(m[0]) : NaN; return n >= 0 && n <= 10 ? n : null; };

  /* "Saving…" / "Saved" next to the title */
  let saveT = 0;
  function saving(state) {
    const s = $("csave");
    clearTimeout(saveT);
    s.className = "col-save " + state;
    s.textContent = state === "busy" ? "Saving…" : state === "ok" ? "Saved" : state === "bad" ? "Not saved" : "";
    if (state === "ok") saveT = setTimeout(() => { s.className = "col-save"; s.textContent = ""; }, 1800);
  }

  /* totals everything else reads */
  function totals() {
    let now = 0, then = 0, n = 0, kinds = 0;
    for (const r of rows) {
      n += r.qty; kinds++;
      const it = byName.get(r.name);
      if (!it || !(it.est > 0)) continue;
      now += it.est * r.qty;
      then += (it.oc ? it.est : past(it)) * r.qty;
    }
    const ch = then > 0 ? Math.round((now - then) / then * 1000) / 10 : null;
    return { now, then, n, kinds, ch };
  }
  const chgCls = ch => "chg " + (ch > 0 ? "up" : ch < 0 ? "down" : "flat");
  const pct = ch => (ch == null ? "–" : (ch > 0 ? "+" : "") + ch + "%");

  function summary() {
    const T = totals();
    $("ctotal").textContent = BB.fmt(T.now);
    const c = $("cchange");
    c.className = chgCls(T.ch);
    c.textContent = pct(T.ch);
    $("ccount").textContent = T.n.toLocaleString();
    $("ckinds").textContent = T.kinds === 1 ? "1 different" : T.kinds.toLocaleString() + " different";
    $("ctab-n").textContent = T.kinds ? T.kinds.toLocaleString() + (T.kinds === 1 ? " unit" : " units") : "What you own";
    /* the two rank badges in the header */
    const tv = tierOf("v", T.now), tc = tierOf("c", T.kinds);
    for (const [k, i] of [["v", tv], ["c", tc]]) {
      const b = $("crk-" + k);
      b.querySelector("img").src = rankImg(k, i);
      b.querySelector("b").textContent = TRACKS[k].tiers[i][0];
      b.setAttribute("aria-label", TRACKS[k].title + ": " + TRACKS[k].tiers[i][0] + ". Open ranks");
    }
    if (lastTier && mine && (tv > lastTier.v || tc > lastTier.c)) {
      const k = tv > lastTier.v ? "v" : "c", i = k === "v" ? tv : tc;
      BB.toast("You reached " + TRACKS[k].tiers[i][0] + ". Claim +" + TRACKS[k].tiers[i][2] + " XP on the Ranks tab.", "ok", { title: "New " + TRACKS[k].title.toLowerCase() + "!", action: { label: "Open", run: () => show("ranks") } });
      if (BB.confetti) BB.confetti(90);
    }
    lastTier = { v: tv, c: tc };
    claimBadge();
    dirty.stats = dirty.ranks = true;
    if (tab === "stats") stats();
    if (tab === "ranks") ranks();
  }

  /* ── tabs ── */
  const PANES = { inventory: "cp-inv", stats: "cp-stats", ranks: "cp-ranks", leaderboard: "cp-lb" };
  function show(name, focus) {
    if (!PANES[name]) name = "inventory";
    tab = name;
    const nav = document.querySelector(".col-tabs");
    [...nav.querySelectorAll(".ctab")].forEach((b, i) => { if (b.dataset.tab === name) nav.dataset.tab = i; });
    for (const b of nav.querySelectorAll(".ctab")) {
      const on = b.dataset.tab === name;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    }
    for (const [k, id] of Object.entries(PANES)) $(id).hidden = k !== name;
    document.body.classList.toggle("col-on-inv", name === "inventory");
    const h = name === "inventory" ? "" : "#" + name;
    if (location.hash !== h) history.replaceState(null, "", location.pathname + location.search + h);
    if (name === "stats" && dirty.stats) stats();
    if (name === "ranks" && dirty.ranks) ranks();
    if (name === "leaderboard" && dirty.lb) leaderboard();
    bar();
  }
  function tabs() {
    const list = [...document.querySelectorAll(".col-tabs .ctab")];
    list.forEach((b, i) => {
      b.onclick = () => show(b.dataset.tab);
      b.onkeydown = e => {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        show(list[(i + d + list.length) % list.length].dataset.tab, true);
      };
    });
    for (const b of document.querySelectorAll(".col-rk")) b.onclick = () => { show("ranks"); $("cp-ranks").scrollIntoView({ behavior: "smooth", block: "start" }); };
    addEventListener("hashchange", () => show(location.hash.slice(1)));
    show(location.hash.slice(1));
  }

  /* ── stats ── */
  /* the collection's worth on each day: today's amounts at that day's prices */
  function series(days) {
    const now = Date.now(), own = [];
    let total = 0;
    for (const r of rows) {
      const it = byName.get(r.name);
      if (!it || !(it.est > 0)) continue;
      total += it.est * r.qty;
      const h = it.oc ? [] : (it.history || []).map(p => [new Date(p[0]).getTime(), Number(p[1])])
        .filter(p => isFinite(p[0]) && p[1] > 0).sort((a, b) => a[0] - b[0]);
      own.push({ q: r.qty, h, v: it.est });
    }
    let first = now - 30 * 864e5;
    for (const o of own) if (o.h.length && o.h[0][0] < first) first = o.h[0][0];
    const start = days ? now - days * 864e5 : first;
    const ts = new Set([start, now]);
    for (const o of own) for (const p of o.h) if (p[0] > start && p[0] < now) ts.add(p[0]);
    const pts = [...ts].sort((a, b) => a - b).map(t => [t, 0]);
    for (const o of own) {
      if (!o.h.length) { for (const p of pts) p[1] += o.q * o.v; continue; }
      let k = 0;
      for (const p of pts) {
        while (k + 1 < o.h.length && o.h[k + 1][0] <= p[0]) k++;
        p[1] += o.q * o.h[k][1];
      }
    }
    pts[pts.length - 1][1] = total;
    return { pts, total, has: own.some(o => o.h.length) };
  }
  const day = t => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const RANGE_TXT = { 30: "in a month", 90: "in 3 months", 180: "in 6 months", 365: "in a year", 0: "since the start" };
  function graph() {
    const box = $("cg-box");
    const { pts, total, has } = series(range);
    $("cg-now").textContent = BB.fmt(total);
    const a = pts[0][1], b = total;
    const ch = a > 0 ? Math.round((b - a) / a * 1000) / 10 : null;
    $("cg-chg").className = chgCls(ch);
    $("cg-chg").textContent = pct(ch);
    $("cg-chg-v").textContent = ch == null || a === b ? "" : (b > a ? "+" : "−") + BB.fmt(Math.abs(b - a)) + " " + RANGE_TXT[range];
    for (const r of document.querySelectorAll(".cg-range button")) r.classList.toggle("on", Number(r.dataset.r) === range);
    box.replaceChildren();
    if (!total) { box.append(el("p", "cg-empty", "Add units with a value to see the graph.")); return; }
    const x0 = pts[0][0], x1 = pts[pts.length - 1][0];
    let lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
    if (hi - lo < hi * 0.02) { hi = hi * 1.05 || 1; lo = Math.max(0, lo * 0.95); }
    const pad = (hi - lo) * 0.12;
    hi += pad; lo = Math.max(0, lo - pad);
    const X = t => (x1 > x0 ? (t - x0) / (x1 - x0) : 1) * 100;
    const Y = v => (1 - (v - lo) / (hi - lo)) * 100;
    let d = "M0," + Y(pts[0][1]).toFixed(2);
    for (let i = 1; i < pts.length; i++) d += "H" + X(pts[i][0]).toFixed(2) + "V" + Y(pts[i][1]).toFixed(2);
    d += "H100";
    const up = b >= a, col = up ? "#33c46a" : "#ef4b4f";
    const wrap = el("div", "cg");
    wrap.style.setProperty("--cg", col);
    wrap.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="cgf" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + col + '" stop-opacity=".32"/><stop offset="1" stop-color="' + col + '" stop-opacity="0"/></linearGradient></defs>' +
      [0, 1, 2, 3].map(i => '<line class="cg-gl" x1="0" x2="100" y1="' + (i / 3 * 100) + '" y2="' + (i / 3 * 100) + '" vector-effect="non-scaling-stroke"/>').join("") +
      '<path d="' + d + 'V100H0Z" fill="url(#cgf)"/><path class="cg-line" d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>';
    for (let i = 0; i <= 3; i++) {
      const v = lo + (hi - lo) * (1 - i / 3);
      const g = el("span", "cg-y", BB.fmt(v));
      g.style.top = (i / 3 * 100) + "%";
      wrap.append(g);
    }
    const xa = el("div", "cg-x");
    const short = t => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
    xa.append(el("span", null, day(x0)));
    if (x1 - x0 > 20 * 864e5) for (const f of [1 / 3, 2 / 3]) xa.append(el("span", "cg-xm", short(x0 + f * (x1 - x0))));
    xa.append(el("span", null, "Today"));
    const cross = el("i", "cg-cross"), dot = el("i", "cg-dot"), tip = el("div", "cg-tip");
    cross.hidden = dot.hidden = tip.hidden = true;
    wrap.append(cross, dot, tip);
    box.append(wrap, xa);
    if (!has) box.append(el("p", "cg-empty sm", "No price history for these units yet, so the line is flat."));
    const at = t => { let v = pts[0][1]; for (const p of pts) { if (p[0] <= t) v = p[1]; else break; } return v; };
    const move = e => {
      const r = wrap.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const t = x0 + f * (x1 - x0), v = at(t);
      cross.hidden = dot.hidden = tip.hidden = false;
      cross.style.left = dot.style.left = f * 100 + "%";
      dot.style.top = Y(v) + "%";
      const dv = a > 0 ? Math.round((v - a) / a * 1000) / 10 : null;
      tip.replaceChildren(el("strong", null, BB.fmt(v)), el("span", null, f > 0.995 ? "Today" : day(t)));
      if (dv) tip.append(el("em", chgCls(dv) + " sm", pct(dv)));
      const w = tip.offsetWidth;
      tip.style.left = Math.min(r.width - w - 4, Math.max(4, f * r.width - w / 2)) + "px";
    };
    const leave = () => { cross.hidden = dot.hidden = tip.hidden = true; };
    wrap.addEventListener("pointermove", move);
    wrap.addEventListener("pointerdown", move);
    wrap.addEventListener("pointerleave", leave);
  }

  function card(label, big, small, cls) {
    const c = el("div", "col-card" + (cls ? " " + cls : ""));
    c.append(el("span", null, label));
    if (typeof big === "string") c.append(el("strong", null, big)); else c.append(big);
    if (small) c.append(el("small", null, small));
    return c;
  }
  function topRow(r, i, right, sub) {
    const it = byName.get(r.name);
    const li = el("li");
    const a = el("a", "col-tu");
    a.href = BB.unitUrl(r.name);
    a.append(el("b", "col-tn", String(i + 1)), BB.itemImg(it || { name: r.name }, "col-timg"));
    const t = el("span", "col-tt");
    t.append(el("strong", null, r.name), el("small", null, sub));
    a.append(t, right);
    li.append(a);
    return li;
  }
  function stats() {
    dirty.stats = false;
    graph();
    const T = totals();
    const valued = rows.filter(r => worth(r) > 0).sort((a, b) => worth(b) - worth(a));
    const cards = [];
    const ch = el("strong");
    ch.append(el("em", chgCls(T.ch), pct(T.ch)));
    cards.push(card("Last 30 days", ch, T.ch == null || !T.then ? "No price moves yet" : (T.now >= T.then ? "+" : "−") + BB.fmt(Math.abs(T.now - T.then)) + " in value"));
    const mvs = valued.map(moveOf).filter(Boolean);
    /* the highest the collection has been worth (today's amounts at past prices) */
    {
      const all = series(0).pts;
      let top = all[0];
      for (const p of all) if (p[1] >= top[1]) top = p;
      const big = el("strong", null, BB.fmt(top[1]));
      const off = top[1] > 0 ? Math.round((T.now - top[1]) / top[1] * 1000) / 10 : 0;
      cards.push(card("All-time high", big, T.now >= top[1] - 0.5 ? "You're at your highest right now" : pct(off) + " from it · " + day(top[0])));
    }
    /* how many of your units went up or down this month */
    {
      const up = mvs.filter(m => m.mv > 0).length, down = mvs.filter(m => m.mv < 0).length;
      const big = el("strong", "col-updown");
      big.append(el("em", "chg up", "▲ " + up), el("em", "chg down", "▼ " + down));
      const bar = el("span", "col-cbar ud");
      if (up + down) { const a = el("i", "u"), b = el("i", "d"); a.style.flexGrow = up; b.style.flexGrow = down; bar.append(a, b); }
      const c = card("Rising and falling", big, up + down ? "of " + valued.length + " units moved in 30 days" : "No price moves in 30 days");
      c.insertBefore(bar, c.querySelector("small"));
      cards.push(c);
    }
    /* how much of the value sits in the top 3 */
    if (valued.length > 3 && T.now > 0) {
      const share = Math.round(valued.slice(0, 3).reduce((a, r) => a + worth(r), 0) / T.now * 100);
      const big = el("strong", null, share + "%");
      const bar = el("span", "col-cbar rank");
      const fill = el("i"); fill.style.transform = "scaleX(" + (share / 100).toFixed(3) + ")";
      bar.append(fill);
      const c = card("In your top 3", big, share >= 70 ? "of your value. A drop in one hits hard." : share >= 40 ? "of your value. Fairly spread out." : "of your value. Nicely spread out.");
      c.insertBefore(bar, c.querySelector("small"));
      cards.push(c);
    }
    /* how easy it is to trade: value in units traders want most */
    let rated = 0, hot = 0;
    for (const r of valued) { const d = demandOf(byName.get(r.name)); if (d == null) continue; rated += worth(r); if (d >= 7) hot += worth(r); }
    if (rated > 0) {
      const share = Math.round(hot / rated * 100);
      const big = el("strong");
      big.append(share + "%");
      const bar = el("span", "col-cbar " + (share >= 60 ? "hi" : share >= 30 ? "mid" : "lo"));
      const fill = el("i"); fill.style.transform = "scaleX(" + (share / 100).toFixed(3) + ")";
      bar.append(fill);
      let dsum = 0;
      for (const r of valued) { const d = demandOf(byName.get(r.name)); if (d != null) dsum += d * worth(r); }
      const c = card("Easy to trade", big, "of your value is in high-demand units (7+/10). Average demand " + (Math.round(dsum / rated * 10) / 10) + "/10.");
      c.insertBefore(bar, c.querySelector("small"));
      cards.push(c);
    }
    /* the next value rank */
    {
      const i = tierOf("v", T.now), tr = TRACKS.v, cur = tr.tiers[i], nx = tr.tiers[i + 1];
      const big = el("strong", "col-cbest");
      const im = el("img", "col-cimg col-crk"); im.src = rankImg("v", nx ? i + 1 : i); im.alt = "";
      big.append(im, el("span", null, nx ? nx[0] : cur[0]));
      const bar = el("span", "col-cbar rank");
      const f = nx ? Math.max(0, Math.min(1, (T.now - cur[1]) / (nx[1] - cur[1]))) : 1;
      const fill = el("i"); fill.style.transform = "scaleX(" + f.toFixed(3) + ")";
      bar.append(fill);
      const c = card(nx ? "Next value rank" : "Value rank", big, nx ? BB.fmt(nx[1] - T.now) + " more value to go" : "Top rank reached");
      c.insertBefore(bar, c.querySelector("small"));
      c.classList.add("col-c-rank");
      c.tabIndex = 0;
      c.setAttribute("role", "button");
      c.onclick = () => show("ranks");
      c.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show("ranks"); } };
      cards.push(c);
    }
    $("cs-cards").replaceChildren(...cards);
    split(T.now);
    $("csplit-none").hidden = T.now > 0;
    $("cs-top").replaceChildren(...(valued.length ? valued.slice(0, 5).map((r, i) => {
      const right = el("span", "col-tm");
      right.append(el("strong", "col-tv", BB.fmt(worth(r))), el("small", null, Math.max(1, Math.round(worth(r) / (T.now || 1) * 100)) + "% of total"));
      const li = topRow(r, i, right, (r.qty > 1 ? "×" + r.qty + " · " : "") + BB.fmt(byName.get(r.name).est) + " each");
      const bar = el("span", "col-share");
      const fill = el("i"); fill.style.transform = "scaleX(" + Math.min(1, worth(r) / (T.now || 1)).toFixed(3) + ")";
      bar.append(fill);
      li.querySelector(".col-tt").append(bar);
      return li;
    }) : [el("li", "hint", "Nothing with a value yet.")]));
    const moves = mvs.filter(m => m.mv).sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain)).slice(0, 5);
    $("cs-move").replaceChildren(...(moves.length ? moves.map((m, i) => {
      const right = el("span", "col-tm");
      right.append(el("em", chgCls(m.mv) + " sm", pct(Math.round(m.mv * 10) / 10)), el("small", null, (m.gain >= 0 ? "+" : "−") + BB.fmt(Math.abs(m.gain))));
      return topRow(m.r, i, right, (m.r.qty > 1 ? "×" + m.r.qty + " · " : "") + BB.fmt(byName.get(m.r.name).est) + " each");
    }) : [el("li", "hint", "No price moves in the last 30 days.")]));
  }

  /* ── ranks ── */
  function claimable() {
    if (!mine || !claims || modHidden) return [];
    const T = totals(), out = [];
    for (const [k, tr] of Object.entries(TRACKS)) {
      const top = tierOf(k, k === "v" ? T.now : T.kinds);
      for (let i = 1; i <= top; i++) if (!claims.has("col" + k + i)) out.push("col" + k + i);  /* failed ones: "Try again" only */
    }
    return out;
  }
  function claimBadge() {
    const n = claimable().length;
    $("ctab-xp").hidden = !n;
    $("ctab-xp").textContent = "+XP";
    $("ctab-xp").title = n ? n + " rank reward" + (n === 1 ? "" : "s") + " to claim" : "";
    $("ctab-ranks").querySelector("small").textContent = n ? n + (n === 1 ? " reward" : " rewards") + " to claim" : "Earn XP";
  }
  async function loadClaims() {
    if (!mine) return;
    try {
      claims = await readClaims();
    } catch (e) { claims = null; }
    claimBadge();
    if (tab === "ranks") ranks(); else dirty.ranks = true;
    if (claims && [...claims.values()].some(c => c.status === "pending" || c.status === "processing")) watchClaims();
  }
  /* sql/collection-claims.sql: col_my_claims reads your claims in the database itself, and
     col_claim checks the claim was saved. Until it's run, the older direct calls are used. */
  const missingFn = err => /function|schema cache|does not exist|PGRST202/i.test(String((err && (err.message || err.code)) || err));
  async function readClaims() {
    let { data, error } = await BB.sb.rpc("col_my_claims");
    if (error && missingFn(error)) ({ data, error } = await BB.sb.from("xp_task_claims").select("task,status,reason").eq("discord_id", me).like("task", "col%"));
    if (error) throw error;
    return new Map((Array.isArray(data) ? data : []).map(x => [x.task, { status: x.status, reason: x.reason }]));
  }
  async function claimRpc(task) {
    let res = await BB.sb.rpc("col_claim", { t: task });
    if (res.error && missingFn(res.error)) res = await BB.sb.rpc("claim_xp_task", { t: task });
    return res;
  }
  const xpOf = task => (TRACKS[task[3]] ? TRACKS[task[3]].tiers[Number(task[4])][2] : 0);
  /* after a claim: wait for Bloombot to add the XP (or say why it didn't), like the Levels page */
  function watchClaims() {
    if (claimWatch) return;
    let tries = 0;
    claimWatch = setInterval(async () => {
      tries++;
      let next;
      try { next = await readClaims(); } catch (e) { return; }
      const was = claims || new Map();
      let given = 0, xp = 0;
      for (const [task, c] of next) {
        const old = was.get(task);
        if (!old || old.status === c.status) continue;
        if (c.status === "given") { given++; xp += xpOf(task); }
        if (c.status === "failed") BB.toast(c.reason || "Bloombot couldn't add this XP.", "bad", { title: "Rank XP not added" });
      }
      claims = next;
      if (given) BB.toast("+" + xp + " XP is now on your level.", "ok", { title: given === 1 ? "Rank XP added" : given + " rank rewards added", action: { label: "Levels", run: () => { location.href = "levels.html"; } } });
      claimBadge();
      if (tab === "ranks") ranks(); else dirty.ranks = true;
      const waiting = [...next.values()].some(c => c.status === "pending" || c.status === "processing");
      if (!waiting || tries > 48) { clearInterval(claimWatch); claimWatch = null; }
    }, 2500);
  }
  async function claim(task, xp, btn) {
    btn.disabled = true;
    btn.classList.add("busy");
    let data, error;
    try { ({ data, error } = await claimRpc(task)); } catch (e) { error = e; }
    btn.disabled = false;
    btn.classList.remove("busy");
    if (error) {
      const why = String((error && error.message) || error || "");
      BB.toast(missingFn(error) ? "Rank XP isn't switched on yet. Try again later." : "Couldn't claim: " + (why || "try again."), "bad", { title: "Not claimed" });
      return;
    }
    if (data === "ok" || data === "done") {
      const again = !!failedClaim(task);
      claims.set(task, { status: "pending" });
      const row = btn.closest(".cr-tier");
      if (row) row.classList.add("claimed-now");
      if (data === "ok" || again) {
        BB.toast("Bloombot adds the +" + xp + " XP to your level in a moment.", "ok", { title: "Rank reward claimed" });
        if (BB.confetti && !again) BB.confetti(70);
      } else BB.toast("You already claimed this rank. Its XP was only given once.", "info", { title: "Already claimed" });
      claimBadge();
      setTimeout(ranks, 650);
      setTimeout(loadClaims, 1500);
      return;
    }
    const msg = String(data || "Not yet.");
    const verify = /roblox/i.test(msg) && /verif/i.test(msg);
    BB.toast(msg, "bad", { title: "Not claimed", action: verify ? { label: "Verify", run: () => { location.href = "levels.html#verify"; } } : null });
  }
  /* every reached rank in one go */
  async function claimAll(btn) {
    const list = claimable();
    btn.disabled = true;
    let got = 0, xp = 0, stop = null;
    for (const task of list) {
      btn.textContent = "Claiming " + (got + 1) + " of " + list.length + "…";
      let data, error;
      try { ({ data, error } = await claimRpc(task)); } catch (e) { error = e; }
      if (error || (data !== "ok" && data !== "done")) { stop = error ? "Couldn't claim: " + String((error && error.message) || error || "try again.") : String(data || "Not yet."); break; }
      claims.set(task, { status: "pending" });
      if (data === "ok") { got++; xp += xpOf(task); }
    }
    claimBadge();
    ranks();
    if (got) {
      BB.toast("Bloombot adds the +" + xp + " XP from " + got + (got === 1 ? " rank" : " ranks") + " to your level in a moment.", "ok", { title: "Rank rewards claimed" });
      if (BB.confetti) BB.confetti(120);
    }
    setTimeout(loadClaims, 1500);
    if (stop) {
      const verify = /roblox/i.test(stop) && /verif/i.test(stop);
      BB.toast(stop, "bad", { title: got ? "Some ranks not claimed" : "Not claimed", action: verify ? { label: "Verify", run: () => { location.href = "levels.html#verify"; } } : null });
    }
  }
  function ranks() {
    dirty.ranks = false;
    const T = totals();
    const box = $("cr-tracks");
    const open = claimable();
    let all = $("cr-all");
    if (!all) {
      all = el("div", "cr-all");
      all.id = "cr-all";
      box.before(all);
    }
    all.hidden = open.length < 2;
    if (open.length >= 2) {
      const xp = open.reduce((a, t) => a + xpOf(t), 0);
      const txt = el("span");
      txt.append("You have " + open.length + " rank rewards waiting: ", el("b", null, "+" + xp + " XP"));
      const b = el("button", "brick green sm", "Claim all");
      b.type = "button";
      b.onclick = () => claimAll(b);
      all.replaceChildren(txt, b);
    }
    box.replaceChildren(...Object.entries(TRACKS).map(([k, tr]) => {
      const have = k === "v" ? T.now : T.kinds, i = tierOf(k, have), cur = tr.tiers[i], nx = tr.tiers[i + 1];
      const c = el("section", "panel cr-track cr-" + k);
      const head = el("div", "cr-head");
      const im = el("img", "cr-big"); im.src = rankImg(k, i); im.alt = "";
      const ht = el("div", "cr-ht");
      ht.append(el("span", "cr-k", tr.title), el("strong", null, cur[0]), el("small", null, tr.what + ": " + tr.fmt(have)));
      head.append(im, ht);
      c.append(head);
      const prog = el("div", "cr-prog");
      const barEl = el("div", "cr-bar");
      const fill = el("i");
      const f = nx ? Math.max(0, Math.min(1, (have - cur[1]) / (nx[1] - cur[1]))) : 1;
      fill.style.transform = "scaleX(" + f.toFixed(3) + ")";
      barEl.append(fill);
      prog.append(barEl, el("span", "cr-next", nx ? tr.fmt(nx[1] - have) + " more " + tr.unit + " to " + nx[0] : "Top rank reached. Amazing!"));
      c.append(prog);
      const lad = el("ol", "cr-ladder");
      tr.tiers.forEach((t, j) => {
        if (!j) return;
        const task = "col" + k + j, got = claimed(task), bad = failedClaim(task), reached = j <= i;
        const li = el("li", "cr-tier" + (reached ? " reached" : "") + (got ? " got" : "") + (j === i + 1 ? " next" : ""));
        const ti = el("img"); ti.src = rankImg(k, j); ti.alt = ""; ti.loading = "lazy";
        const tt = el("span", "cr-tt");
        tt.append(el("strong", null, t[0]), el("small", null, (k === "v" ? BB.fmt(t[1]) + " value" : t[1] + " different units")));
        const act = el("span", "cr-act");
        if (!mine) act.append(el("span", "cr-xp", reached ? "Reached" : "+" + t[2] + " XP"));
        else if (got) act.append(el("span", "cr-done", claims.get(task).status === "given" ? "Claimed" : "Adding XP…"));
        else if (bad && reached && !modHidden) {
          /* "Unknown task." comes from a Bloombot that predates rank XP; it retries these by itself once updated */
          const reason = /^unknown task\.?$/i.test(String(bad.reason || "").trim()) ? "Bloombot isn't ready for rank XP yet" : BB.plain(bad.reason || "") || "Bloombot couldn't add it";
          const why = el("span", "cr-xp", "Not given: " + reason);
          const b = el("button", "brick dark sm cr-claim", "Try again");
          b.type = "button";
          b.onclick = () => claim(task, t[2], b);
          act.append(why, b);
        } else if (reached && claims && !modHidden) {
          const b = el("button", "brick green sm cr-claim", "Claim +" + t[2] + " XP");
          b.type = "button";
          b.onclick = () => claim(task, t[2], b);
          act.append(b);
        } else act.append(el("span", "cr-xp", "+" + t[2] + " XP"));
        li.append(ti, tt, act);
        lad.append(li);
      });
      c.append(lad);
      return c;
    }));
    const left = Object.values(TRACKS).reduce((s, tr) => s + tr.tiers.reduce((a, t) => a + t[2], 0), 0);
    $("cr-note").textContent = mine
      ? (modHidden ? "Rank XP is paused because a moderator took your collection off the leaderboard. " : "") + "Each rank pays XP once (up to " + left.toLocaleString() + " XP in all), and needs a verified Roblox account. Your value rank is also a role in the official Bloombot Discord while your collection is public. Only count units you really own: fake items get collections moderated."
      : "Ranks use the live value list.";
  }

  /* ── leaderboard: public collections only, ranked by value or different units ── */
  function dialog({ title, text, input, buttons }) {
    return new Promise(done => {
      const back = el("div", "wm-back");
      const box = el("form", "wm panel cf lb-dlg");
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-labelledby", "lbd-h");
      const h = el("h2", null, title); h.id = "lbd-h";
      box.append(h, el("p", "hint", text));
      let area = null;
      if (input) {
        const l = el("label", "lb-in");
        l.append(el("span", null, input.label));
        area = el("textarea", "search");
        area.rows = 3; area.maxLength = input.max || 300; area.placeholder = input.placeholder || ""; area.value = input.value || "";
        l.append(area);
        box.append(l);
      }
      const acts = el("div", "post-actions");
      const close = v => { back.remove(); document.removeEventListener("keydown", esc); done(v); };
      const esc = e => { if (e.key === "Escape") close(null); };
      const no = el("button", "brick dark sm", "Cancel"); no.type = "button"; no.onclick = () => close(null);
      acts.append(no);
      for (const b of buttons) {
        const x = el("button", "brick sm " + (b.cls || "green"), b.label);
        x.type = "button";
        x.onclick = () => close({ value: b.value, text: area ? area.value.trim() : "" });
        acts.append(x);
      }
      box.append(acts);
      box.onsubmit = e => e.preventDefault();
      back.append(box);
      document.body.append(back);
      document.addEventListener("keydown", esc);
      back.onclick = e => { if (e.target === back) close(null); };
      setTimeout(() => (area || no).focus(), 50);
    });
  }
  async function report(id, name) {
    const r = await dialog({
      title: "Report " + name + "'s collection",
      text: "Use this when a collection lists units its owner doesn't have. A moderator checks every report. False reports break the rules too.",
      input: { label: "What looks fake? (optional)", placeholder: "For example: 5 Rainbow Golems on a new account" },
      buttons: [{ label: "Send report", cls: "red", value: "send" }],
    });
    if (!r) return;
    let msg;
    try { msg = await rpc("col_report", { p_user: id, p_note: r.text || null }); } catch (e) { msg = null; }
    if (msg === "ok") BB.toast("Thanks. A moderator will check it.", "ok", { title: "Report sent" });
    else BB.toast(msg || "Couldn't send it. Try again.", "bad", { title: "Not sent" });
  }
  async function moderate(id, name, hidden) {
    const buttons = hidden
      ? [{ label: "Put back on the board", cls: "green", value: "unhide" }, { label: "Clear collection", cls: "red", value: "clear" }]
      : [{ label: "Take off the board", cls: "purple", value: "hide" }, { label: "Clear collection", cls: "red", value: "clear" }];
    const r = await dialog({
      title: "Moderate " + name + "'s collection",
      text: hidden ? "It's off the leaderboard and gets no rank XP." : "Taking it off the board also stops its rank XP. Clearing deletes every unit in it too. They see the reason on their collection page.",
      input: hidden ? null : { label: "Reason they see", value: "Units they don't own", max: 200 },
      buttons,
    });
    if (!r) return;
    if (r.value === "clear" && !(await BB.confirm({ title: "Clear " + name + "'s collection?", text: "Every unit in it is deleted. This can't be undone.", ok: "Clear it" }))) return;
    await modAct(id, r.value, r.text);
  }
  async function modAct(id, action, why) {
    let msg;
    try { msg = await rpc("col_admin_moderate", { p_user: id, p_action: action, p_reason: why || null }); } catch (e) { msg = null; }
    if (msg !== "ok") { BB.toast(msg || "Couldn't do that. Try again.", "bad"); return; }
    BB.toast({ hide: "Taken off the leaderboard.", unhide: "Back on the leaderboard.", clear: "Collection cleared and taken off the leaderboard.", dismiss: "Reports dismissed." }[action], "ok", { title: "Done" });
    for (const k of Object.keys(lbCache)) delete lbCache[k];
    leaderboard();
  }
  function lbAct(r, name) {
    if (r.id === me) return null;
    const b = el("button", "lb-act" + (isOwner ? " lb-modb" : ""));
    b.type = "button";
    if (isOwner) {
      b.title = "Moderate"; b.setAttribute("aria-label", "Moderate " + name + "'s collection");
      const i = el("img"); i.src = "img/shield.png"; i.alt = ""; b.append(i);
      b.onclick = () => moderate(r.id, name, false);
    } else {
      b.title = "Report fake items"; b.setAttribute("aria-label", "Report " + name + "'s collection");
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M5 21V4m0 0h11l-2 4 2 4H5"/></svg>';
      b.onclick = () => report(r.id, name);
    }
    return b;
  }
  const lbAvatar = (r, cls) => {
    const av = el("img", cls);
    av.alt = ""; av.loading = "lazy";
    av.src = BB.safeUrl(r.avatar) || "img/flower.png";
    av.onerror = () => { if (av.src.indexOf("img/flower.png") < 0) av.src = "img/flower.png"; };
    return av;
  };
  const lbMain = (r, byk) => (byk ? r.kinds.toLocaleString() + (r.kinds === 1 ? " unit" : " units") : BB.fmt(r.worth));
  const lbSide = (r, byk) => (byk ? BB.fmt(r.worth) + " value" : r.kinds.toLocaleString() + (r.kinds === 1 ? " unit" : " units"));
  /* the top three, on a podium: 2nd, 1st, 3rd */
  function lbPodium(top, byk) {
    const box = el("div", "lb-podium");
    for (const r of [top[1], top[0], top[2]]) {
      if (!r) { box.append(el("div", "lb-pod lb-pod-empty")); continue; }
      const name = BB.plain(r.name || "") || "Trader";
      const k = byk ? "c" : "v", t = tierOf(k, byk ? r.kinds : r.worth);
      const card = el("div", "lb-pod weld " + ["g-gold", "g-silver", "g-bronze"][r.place - 1] + " lb-pod" + r.place + (r.id === me ? " lb-you" : ""));
      const medal = el("img", "lb-pod-medal"); medal.src = "img/medal_" + ["gold", "silver", "bronze"][r.place - 1] + ".png"; medal.alt = "#" + r.place;
      const ring = el("span", "lb-pod-ring");
      ring.append(lbAvatar(r, "lb-pod-av"));
      const a = el("a", "lb-n", name); a.href = "collection.html?id=" + encodeURIComponent(r.id);
      const rk = el("span", "lb-rk");
      const ri = el("img"); ri.src = rankImg(k, t); ri.alt = ""; ri.loading = "lazy";
      rk.append(ri, TRACKS[k].tiers[t][0]);
      const v = el("span", "lb-pod-v");
      v.append(el("b", null, lbMain(r, byk)), el("small", null, lbSide(r, byk)));
      const step = el("span", "lb-pod-step", "#" + r.place);
      card.append(medal, ring, a, rk, v, step);
      const act = lbAct(r, name);
      if (act) card.append(act);
      box.append(card);
    }
    return box;
  }
  function lbRow(r, byk, top) {
    const li = el("li", "lb-row" + (r.place <= 3 ? " lb-p" + r.place : "") + (r.id === me ? " lb-you" : ""));
    const pl = el("span", "lb-pl");
    if (r.place <= 3) { const m = el("img"); m.src = "img/medal_" + ["gold", "silver", "bronze"][r.place - 1] + ".png"; m.alt = "#" + r.place; pl.append(m); }
    else { pl.classList.add("weld", "g-purple"); pl.textContent = r.place; }
    const av = lbAvatar(r, "lb-av");
    const name = BB.plain(r.name || "") || "Trader";
    const who = el("span", "lb-who");
    const a = el("a", "lb-n", name);
    a.href = "collection.html?id=" + encodeURIComponent(r.id);
    const k = byk ? "c" : "v", t = tierOf(k, byk ? r.kinds : r.worth);
    const rk = el("small", "lb-rk");
    const ri = el("img"); ri.src = rankImg(k, t); ri.alt = ""; ri.loading = "lazy";
    rk.append(ri, TRACKS[k].tiers[t][0] + (r.id === me ? " · you" : ""));
    who.append(a, rk);
    /* how this collection compares with #1 */
    const lead = top ? (byk ? top.kinds : top.worth) : 0, mineV = byk ? r.kinds : r.worth;
    const bar = el("span", "lb-bar");
    const fill = el("i"); fill.style.transform = "scaleX(" + (lead > 0 ? Math.max(0.02, Math.min(1, mineV / lead)) : 0).toFixed(3) + ")";
    bar.append(fill);
    who.append(bar);
    const v = el("span", "lb-v");
    v.append(el("b", null, lbMain(r, byk)), el("small", null, lbSide(r, byk)));
    li.append(pl, av, who, v);
    const act = lbAct(r, name);
    if (act) li.append(act);
    return li;
  }
  function lbMe(res, byk) {
    const box = $("lb-me"), m = res.me;
    box.hidden = !m;
    if (!m) return;
    const what = byk ? "different units" : "total value";
    const txt = el("span");
    let act = null;
    if (m.hidden) txt.append(el("b", null, "Your collection is off the leaderboard."), " A moderator took it off. See Inventory for why.");
    else if (!m.kinds) txt.append(el("b", null, "No place yet."), " Add the units you own to join.");
    else if (!m.public) {
      txt.append(el("b", null, "You'd be #" + m.place + " by " + what + "."), " Your collection is private, so it isn't listed.");
      if (mine) {
        act = el("button", "brick green sm", "Show me on it");
        act.type = "button";
        act.onclick = () => {
          act.disabled = true;
          $("cpub").checked = true;
          $("cpub").dispatchEvent(new Event("change"));   // saves it, then reloads the board
        };
      }
    } else {
      txt.append(el("b", null, "You're #" + m.place + " of " + res.total.toLocaleString()), " by " + what + ".");
      /* how far to the next place, when both are on the board */
      const you = res.rows.find(r => r.id === me), above = res.rows.find(r => r.place === m.place - 1);
      if (you && above) {
        const gap = byk ? above.kinds - you.kinds : above.worth - you.worth;
        if (gap >= 0) txt.append(el("small", "lb-gap", (byk ? (gap + 1).toLocaleString() + " more different " + (gap + 1 === 1 ? "unit" : "units") : BB.fmt(Math.max(1, gap)) + " more value") + " to pass " + (BB.plain(above.name || "") || "Trader") + " (#" + above.place + ")"));
      } else if (m.place === 1) txt.append(el("small", "lb-gap", "Nobody has a bigger collection. Keep it up!"));
    }
    box.className = "lb-me" + (m.public && !m.hidden && m.kinds ? " on weld g-orange" : "");
    const T = mine ? totals() : null;
    if (T && m.kinds) {
      const k = byk ? "c" : "v", t = tierOf(k, byk ? T.kinds : T.now);
      const ri = el("img", "lb-me-rk"); ri.src = rankImg(k, t); ri.alt = TRACKS[k].tiers[t][0];
      box.replaceChildren(ri, txt);
    } else box.replaceChildren(txt);
    if (act) box.append(act);
  }
  async function leaderboard(force) {
    dirty.lb = false;
    const list = $("lb-list"), empty = $("lb-empty"), byk = lbKind === "kinds";
    for (const b of document.querySelectorAll(".lb-kind button")) b.classList.toggle("on", b.dataset.k === lbKind);
    if (!lbCache[lbKind] || force) {
      if (!list.children.length || force) { list.replaceChildren(...[0, 1, 2, 3, 4].map(() => el("li", "lb-row lb-skel"))); if ($("lb-podium")) $("lb-podium").replaceChildren(); }
      try { lbCache[lbKind] = await rpc("col_leaderboard", { p_kind: lbKind, p_limit: 50 }); }
      catch (e) {
        list.replaceChildren();
        empty.hidden = false;
        empty.textContent = /function|schema|exist/i.test(String((e && e.message) || e)) ? "The leaderboard opens soon. Check back later." : "Couldn't load the leaderboard. Try again.";
        return;
      }
    }
    const res = lbCache[lbKind];
    if (byk !== (lbKind === "kinds")) return;
    empty.hidden = res.rows.length > 0;
    empty.textContent = "No public collections yet. Turn on \"Show on my profile and the leaderboard\" in Inventory to be the first.";
    let pod = $("lb-podium");
    if (!pod) { pod = el("div"); pod.id = "lb-podium"; list.before(pod); }
    const top3 = res.rows.filter(r => r.place <= 3);
    pod.replaceChildren(...(top3.length ? [lbPodium(top3, byk)] : []));
    list.replaceChildren(...res.rows.filter(r => r.place > 3).map(r => lbRow(r, byk, res.rows[0])));
    lbMe(res, byk);
    if (isOwner) reports();
  }
  async function reports() {
    let list = [];
    try { list = await rpc("col_admin_reports"); } catch (e) { list = []; }
    const box = $("lb-mod");
    box.hidden = !list.length;
    $("lb-reps").replaceChildren(...list.map(r => {
      const li = el("li", "lb-rep");
      const name = BB.plain(r.name || "") || "Trader";
      const t = el("div", "lb-rt");
      const a = el("a", null, name); a.href = "collection.html?id=" + encodeURIComponent(r.id);
      const st = r.status && r.status !== "open" ? (r.status === "actioned" ? " · handled" : " · dismissed") : "";
      t.append(a, el("small", null, r.n + (r.n === 1 ? " report" : " reports") + st + (r.hidden ? " · off the board" : "")));
      if (st) li.classList.add("done");
      for (const n of (r.notes || [])) t.append(el("q", null, BB.plain(n)));
      const acts = el("div", "lb-ra");
      const mk = (label, cls, fn) => { const b = el("button", "brick sm " + cls, label); b.type = "button"; b.onclick = fn; acts.append(b); };
      mk("Moderate", "purple", () => moderate(r.id, name, r.hidden));
      if (!st) mk("Dismiss", "dark", () => modAct(r.id, "dismiss"));
      li.append(t, acts);
      return li;
    }));
  }
  /* your own collection: did a moderator take it off the board? */
  async function modStatus() {
    let st = null;
    try { st = await rpc("col_my_status"); } catch (e) { return; }
    modHidden = !!(st && st.hidden);
    const box = $("cmod");
    box.hidden = !modHidden;
    if (modHidden) {
      const t = el("span");
      t.append(el("b", null, "A moderator took your collection off the leaderboard."), " Reason: " + (BB.plain(st.reason || "") || "units you don't own") + ". Rank XP is paused. Think it's a mistake? ");
      const a = el("a", null, "Ask in the support server"); a.href = "https://discord.gg/tGuXfcJxwf"; a.target = "_blank"; a.rel = "noopener";
      t.append(a, ".");
      const i = el("img"); i.src = "img/shield.png"; i.alt = "";
      box.replaceChildren(i, t);
      claimBadge();
      dirty.ranks = true;
      if (tab === "ranks") ranks();
    }
  }

  /* value share by rarity: one bar, biggest first */
  function split(total) {
    const by = new Map();
    for (const r of rows) {
      const it = byName.get(r.name);
      if (!it || !(it.est > 0)) continue;
      const k = rkey(it) || "item";
      const x = by.get(k) || { v: 0, n: 0 };
      x.v += it.est * r.qty; x.n += 1;
      by.set(k, x);
    }
    const parts = [...by].sort((a, b) => b[1].v - a[1].v);
    $("csplit").hidden = !(total > 0) || parts.length < 1;
    if ($("csplit").hidden) return;
    $("csbar").replaceChildren(...parts.map(([k, x]) => {
      const i = el("i");
      i.style.flexGrow = x.v;
      i.style.background = RCOL[k] || "#5b6b8a";
      i.title = cap(k === "lowrarityvaluable" ? "low rarity valuable" : k) + ": " + Math.max(1, Math.round(x.v / total * 100)) + "%";
      return i;
    }));
    const most = parts[0][1].v;
    $("clegend").replaceChildren(...parts.map(([k, x]) => {
      const li = el("li");
      const col = RCOL[k] || "#5b6b8a";
      const name = el("span", "cl-n");
      const dot = el("i"); dot.style.background = col;
      name.append(dot, el("span", null, cap(k === "lowrarityvaluable" ? "low rarity valuable" : k)), el("small", null, x.n === 1 ? "1 unit" : x.n + " units"));
      const bar = el("span", "cl-bar");
      const fill = el("i"); fill.style.background = col; fill.style.transform = "scaleX(" + (x.v / most).toFixed(3) + ")";
      bar.append(fill);
      li.append(name, bar, el("b", null, Math.max(1, Math.round(x.v / total * 100)) + "%"), el("small", "cl-v", BB.fmt(x.v)));
      return li;
    }));
  }

  function save(name, qty) {
    clearTimeout(timers.get(name));
    saving("busy");
    timers.set(name, setTimeout(async () => {
      timers.delete(name);
      try { await rpc("col_set", { p_item: name, p_qty: qty }); if (!timers.size) saving("ok"); }
      catch (e) { saving("bad"); BB.toast(errText(e), "bad", { title: "Not saved" }); await load(); draw(); }
    }, 450));
  }

  function setQty(name, qty) {
    qty = Math.max(0, Math.min(9999, Math.round(qty) || 0));
    const r = rows.find(x => x.name === name);
    if (!r) return;
    if (qty === 0) {
      rows = rows.filter(x => x !== r);
      picked.delete(name);
      save(name, 0);
      draw();
      const undo = r.qty;
      BB.toast(name, "info", { title: "Removed from your collection", action: { label: "Undo", run: () => { if (!rows.some(x => x.name === name)) rows.push({ name, qty: undo }); save(name, undo); draw(); } } });
      return;
    }
    r.qty = qty;
    save(name, qty);
    /* same row, new number: update it in place */
    const ref = rowEls.get(name), it = byName.get(name);
    if (ref && ref.d.isConnected) {
      if (ref.n && document.activeElement !== ref.n) ref.n.value = qty;
      ref.sum.textContent = it && it.est > 0 ? BB.fmt(it.est * qty) : "–";
      summary();
      bar();
    } else draw();
  }

  function row(r) {
    const it = byName.get(r.name);
    const d = el("div", "col-row" + (picked.has(r.name) ? " on" : ""));
    if (mine) {
      const pick = el("label", "col-pick");
      const cb = el("input");
      cb.type = "checkbox";
      cb.checked = picked.has(r.name);
      cb.setAttribute("aria-label", "Select " + r.name + " for a trade ad");
      cb.dataset.f = r.name + "|pick";
      cb.onchange = () => { if (cb.checked) picked.add(r.name); else picked.delete(r.name); d.classList.toggle("on", cb.checked); bar(); };
      pick.append(cb, el("i"));
      d.append(pick);
    }
    const a = el("a", "col-unit");
    a.href = BB.unitUrl(r.name);
    a.append(BB.itemImg(it || { name: r.name }, "col-img"));
    const t = el("span", "col-t");
    t.append(el("strong", null, r.name));
    const sub = el("span", "col-sub");
    if (it && it.rarity) sub.append(el("span", "rar r-" + it.rarity.toLowerCase().replace(/\W/g, ""), it.rarity));
    sub.append(el("span", null, it && it.est > 0 ? BB.fmt(it.est) + " each" : "No value listed"));
    const mv = move(it);
    if (mv) sub.append(el("span", "chg sm " + (mv > 0 ? "up" : "down"), (mv > 0 ? "+" : "") + mv + "%"));
    t.append(sub);
    a.append(t);
    d.append(a);
    if (mine) {
      const q = el("div", "col-qty");
      const minus = el("button", "col-qb", "−"); minus.type = "button"; minus.setAttribute("aria-label", "One less " + r.name);
      const plus = el("button", "col-qb", "+"); plus.type = "button"; plus.setAttribute("aria-label", "One more " + r.name);
      const n = el("input", "col-qn");
      n.type = "number"; n.min = "0"; n.max = "9999"; n.value = r.qty; n.inputMode = "numeric";
      n.setAttribute("aria-label", "How many " + r.name);
      minus.dataset.f = r.name + "|minus"; plus.dataset.f = r.name + "|plus"; n.dataset.f = r.name + "|qty";
      minus.onclick = () => setQty(r.name, r.qty - 1);
      plus.onclick = () => setQty(r.name, r.qty + 1);
      n.onchange = () => setQty(r.name, parseInt(n.value, 10));
      q.append(minus, n, plus);
      d.append(q);
    } else d.append(el("span", "col-x", "×" + r.qty));
    const sum = el("strong", "col-sum", it && it.est > 0 ? BB.fmt(it.est * r.qty) : "–");
    d.append(sum);
    rowEls.set(r.name, { d, sum, n: d.querySelector(".col-qn") });
    if (mine) {
      const x = el("button", "col-del");
      x.type = "button";
      x.title = "Remove";
      x.setAttribute("aria-label", "Remove " + r.name);
      x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M7 7l10 10M17 7 7 17"/></svg>';
      x.dataset.f = r.name + "|del";
      x.onclick = () => setQty(r.name, 0);
      d.append(x);
    }
    return d;
  }

  const worth = r => { const it = byName.get(r.name); return it && it.est > 0 ? it.est * r.qty : -1; };
  const SORTS = {
    worth: (a, b) => worth(b) - worth(a),
    change: (a, b) => (move(byName.get(b.name)) ?? -1e9) - (move(byName.get(a.name)) ?? -1e9),
    drop: (a, b) => (move(byName.get(a.name)) ?? 1e9) - (move(byName.get(b.name)) ?? 1e9),
    qty: (a, b) => b.qty - a.qty,
    rarity: (a, b) => { const x = RAR.indexOf(rkey(byName.get(a.name))), y = RAR.indexOf(rkey(byName.get(b.name))); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || worth(b) - worth(a); },
    name: () => 0,
  };
  function resort() {
    order = rows.slice().sort((a, b) => SORTS[sortBy](a, b) || a.name.localeCompare(b.name)).map(r => r.name);
  }
  function draw() {
    const q = $("cfilter").value.trim().toLowerCase();
    const pos = n => { const i = order.indexOf(n); return i < 0 ? -1 : i; };   // new ones first
    const list = rows.filter(r => !q || r.name.toLowerCase().includes(q)).sort((a, b) => pos(a.name) - pos(b.name));
    /* Redrawing replaces the buttons, so put keyboard focus back on the same control. */
    const was = document.activeElement && document.activeElement.closest && document.activeElement.closest("#clist") ? document.activeElement.dataset.f : null;
    const wasRow = was ? [...$("clist").children].indexOf(document.activeElement.closest(".col-row")) : -1;
    rowEls.clear();
    $("clist").replaceChildren(...list.map(row));
    if (was) {
      const back = $("clist").querySelector('[data-f="' + CSS.escape(was) + '"]');
      if (back) back.focus();
      else {
        /* that row was removed: move to the same control on the next row, or the search box */
        const rowsNow = $("clist").querySelectorAll(".col-row");
        const next = wasRow >= 0 ? rowsNow[Math.min(wasRow, rowsNow.length - 1)] : null;
        const f = next && next.querySelector('[data-f$="|' + was.split("|")[1] + '"]');
        if (f) f.focus(); else if (mine) $("cq").focus();
      }
    }
    $("cempty").hidden = rows.length > 0;
    $("cnomatch").hidden = !rows.length || list.length > 0;
    $("cfilter").hidden = rows.length < 8;
    $("csort").hidden = rows.length < 3;
    $("cacts").hidden = !rows.length;
    summary();
    bar();
  }

  /* "Trade these away": opens a new trade ad with the selected units on your side. */
  function bar() {
    if (!mine) return;
    const sel = rows.filter(r => picked.has(r.name));
    $("ctip").hidden = !rows.length || sel.length > 0;
    $("cbar").hidden = !sel.length || tab !== "inventory";
    $("cbar-n").textContent = sel.length === 1 ? "1 unit selected" : sel.length + " units selected";
    const have = sel.slice(0, 15).map(r => encodeURIComponent(r.name) + (r.qty > 1 ? "*" + r.qty : "")).join(",");
    $("cbar-go").href = "trades.html#have=" + have;
    $("cbar-calc").href = "calculator.html#give=" + sel.map(r => encodeURIComponent(r.name).replace(/%20/g, "_") + (r.qty > 1 ? "~" + r.qty : "")).join("!");
  }

  /* add-a-unit search, same feel as the trade calculator's */
  function picker() {
    const input = $("cq"), list = $("csug");
    let opts = [], idx = 0;
    const find = t => {
      const s = t.trim().toLowerCase();
      return values.filter(v => v.name.toLowerCase().includes(s))
        .sort((a, b) => (b.name.toLowerCase().startsWith(s) - a.name.toLowerCase().startsWith(s)) || b.est - a.est).slice(0, 8);
    };
    const drawSug = () => {
      list.replaceChildren(...opts.map((it, i) => {
        const o = el("button", "sug" + (i === idx ? " on" : ""));
        o.type = "button";
        const have = rows.find(r => r.name === it.name);
        o.append(BB.itemImg(it, "sug-img"), el("span", null, it.name), el("em", null, have ? "You have " + have.qty : it.est > 0 ? BB.fmt(it.est) : (it.value_text || "N/A")));
        o.onmousedown = e => { e.preventDefault(); choose(it); };
        return o;
      }));
      list.hidden = !opts.length;
    };
    const choose = it => {
      const have = rows.find(r => r.name === it.name);
      if (have) setQty(it.name, have.qty + 1);
      else { rows.push({ name: it.name, qty: 1 }); order = [it.name].concat(order.filter(n => n !== it.name)); save(it.name, 1); draw(); }
      BB.toast(it.name, "ok", { title: have ? "One more added" : "Added to your collection" });
      input.value = ""; opts = []; drawSug(); input.focus();
    };
    /* Empty box: the most traded units you don't own yet, to get started quickly. */
    const popular = () => {
      const dem = d => { const m = String(d || "").match(/[\d.]+/); return m ? parseFloat(m[0]) : -1; };
      return values.filter(v => v.est > 0 && v.category !== "gamepasses" && !rows.some(r => r.name === v.name))
        .sort((a, b) => dem(b.demand) - dem(a.demand) || b.est - a.est).slice(0, 8);
    };
    input.onfocus = () => { if (!input.value.trim()) { opts = popular(); idx = 0; drawSug(); } };
    input.oninput = () => { opts = input.value.trim() ? find(input.value) : popular(); idx = 0; drawSug(); };
    input.onkeydown = e => {
      if (e.key === "ArrowDown") { idx = Math.min(idx + 1, opts.length - 1); drawSug(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { idx = Math.max(idx - 1, 0); drawSug(); e.preventDefault(); }
      else if (e.key === "Enter" && opts[idx]) { choose(opts[idx]); e.preventDefault(); }
      else if (e.key === "Escape") { opts = []; drawSug(); }
    };
    input.onblur = () => setTimeout(() => { opts = []; drawSug(); }, 120);
  }

  /* "Import": the reader (js/inv-scan.js, js/inv-import.js) loads only when asked */
  let impLoad = null;
  function loadImport(v) {
    if (!impLoad) {
      const add = src => new Promise((ok, bad) => {
        const s = document.createElement("script");
        s.src = src + "?v=" + encodeURIComponent(v);
        s.async = false;
        s.onload = ok;
        s.onerror = () => { s.remove(); bad(new Error("load")); };
        document.head.append(s);
      });
      impLoad = Promise.all([add("js/inv-scan.js"), add("js/inv-import.js")]).catch(e => { impLoad = null; throw e; });
    }
    return impLoad;
  }
  async function openImport(btn) {
    const v = $("cimp").dataset.v || "";
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    try { await loadImport(v); }
    catch (e) { BB.toast("Couldn't load the screenshot reader. Check your connection and try again.", "bad"); return; }
    finally { btn.disabled = false; btn.removeAttribute("aria-busy"); }
    BB.invImport.open({
      v, values, errText,
      have: name => { const r = rows.find(x => x.name === name); return r ? r.qty : 0; },
      owned: () => rows.map(r => ({ name: r.name, qty: r.qty })),
      apply: applyImport,
    });
  }
  /* save what the import found: a few at a time, stop at the first error */
  async function applyImport(list, step) {
    const queue = list.slice();
    let done = 0, failed = null;
    for (const x of list) { clearTimeout(timers.get(x.name)); timers.delete(x.name); }
    saving("busy");
    const work = async () => {
      while (queue.length && !failed) {
        const x = queue.shift();
        try {
          await rpc("col_set", { p_item: x.name, p_qty: x.qty });
          const r = rows.find(o => o.name === x.name);
          if (x.qty <= 0) rows = rows.filter(o => o.name !== x.name);
          else if (r) r.qty = x.qty;
          else rows.push({ name: x.name, qty: x.qty });
        } catch (e) { failed = failed || e; }
        step(++done, list.length);
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    resort();
    draw();
    saving(failed ? "bad" : "ok");
    if (failed) throw failed;
  }

  async function load() {
    const res = await rpc("col_get", { p_user: asked && asked !== me ? asked : null });
    mine = !!res.mine;
    pub = !!res.public;
    rows = (res.items || []).map(x => ({ name: x.name, qty: x.qty }));
    resort();
    return res;
  }

  async function start() {
    $("cload").hidden = false;
    let res;
    try {
      [values] = await Promise.all([BB.loadValues()]);
      values = values.filter(v => v.name);
      byName = new Map(values.map(v => [v.name, v]));
      res = await load();
    } catch (e) {
      $("cload").hidden = true;
      const box = $("cmsg");
      box.hidden = false;
      box.replaceChildren(el("p", null, errText(e)));
      if (codeOf(e) === "col:profile") { const a = el("a", "brick green sm", "Create your account"); a.href = "profile.html#edit"; box.append(a); }
      return;
    }
    $("cload").hidden = true;
    if (!mine && !res.public) {
      const box = $("cmsg");
      box.hidden = false;
      box.replaceChildren(el("p", null, "This collection is private."));
      return;
    }
    $("cmain").hidden = false;
    document.body.classList.toggle("col-mine", mine);
    $("cadd").hidden = !mine;
    $("cpub-row").hidden = !mine;
    $("cempty-own").hidden = !mine;
    $("cempty-other").hidden = mine;
    if (mine) {
      $("cpub").checked = pub;
      const pubHint = () => { $("cpub-row").querySelector("span:last-child > span").textContent = $("cpub").checked ? "On: it shows on your profile and the leaderboard." : "Off: only you can see it."; };
      pubHint();
      $("cpub").addEventListener("change", pubHint);
      $("cpub").onchange = async () => {
        const on = $("cpub").checked;
        $("cpub").disabled = true;
        try {
          await rpc("col_set_public", { p_on: on });
          BB.toast(on ? "It shows on your profile and the leaderboard." : "Only you can see it now.", "ok", { title: on ? "Collection is public" : "Collection is private" });
          for (const k of Object.keys(lbCache)) delete lbCache[k];
          dirty.lb = true;
          if (tab === "leaderboard") leaderboard();
        } catch (e) { $("cpub").checked = !on; pubHint(); BB.toast(errText(e), "bad"); }
        $("cpub").disabled = false;
      };
      picker();
      $("cimp").hidden = false;
      $("cimp").onclick = () => openImport($("cimp"));
      $("cimp2").hidden = false;
      $("cimp2").onclick = () => openImport($("cimp2"));
      $("cbar-x").onclick = () => { picked.clear(); draw(); };
      $("crule").hidden = false;
      modStatus();
    } else {
      const { data: p } = await BB.sb.from("profiles").select("discord_name,discord_avatar").eq("discord_id", asked).maybeSingle();
      const name = BB.plain((p && p.discord_name) || "") || "Trader";
      $("ch").textContent = name + "'s collection";
      $("csub").textContent = "Units " + name + " owns, valued with the live value list.";
      document.title = name + "'s collection · Bloombot";
      const back = $("cwho");
      back.hidden = false;
      back.href = "profile.html?id=" + encodeURIComponent(asked);
      back.dataset.name = name;
      $("crep").hidden = false;
      $("crep").onclick = () => report(asked, name);
    }
    let ft = 0;
    $("cfilter").oninput = () => { clearTimeout(ft); ft = setTimeout(draw, 120); };
    $("csort").value = sortBy;
    $("csort").onchange = () => {
      sortBy = $("csort").value;
      resort();
      draw();
    };
    resort();
    for (const b of document.querySelectorAll(".cg-range button")) b.onclick = () => { range = Number(b.dataset.r); graph(); };
    /* copy as text, ready to paste in Discord */
    $("ccopy").onclick = () => {
      const list = order.map(n => rows.find(r => r.name === n)).filter(Boolean);
      const txt = list.map(r => r.name + (r.qty > 1 ? " x" + r.qty : "")).join(", ");
      BB.copy((mine ? "My" : $("ch").textContent.replace(/'s collection$/, "'s")) + " GTD collection (" + $("ctotal").textContent + "): " + txt, "List copied");
    };
    const shareUrl = () => location.origin + location.pathname + "?id=" + encodeURIComponent(mine ? me : asked);
    const showShare = () => { $("cshare").hidden = mine ? !$("cpub").checked : false; };
    showShare();
    if (mine) $("cpub").addEventListener("change", showShare);
    $("cshare").onclick = () => BB.share(shareUrl(), $("ch").textContent + " · Bloombot");
    for (const b of document.querySelectorAll(".lb-kind button")) b.onclick = () => { lbKind = b.dataset.k; leaderboard(); };
    BB.sb.rpc("is_site_owner").then(({ data }) => { isOwner = data === true; if (isOwner && tab === "leaderboard") leaderboard(); }, () => {});
    tabs();
    draw();
    loadClaims();
  }

  BB.onAuth(s => {
    const u = s ? BB.user(s) : null;
    $("clogin").hidden = !!(u && u.id);
    if (!s) { $("cmain").hidden = true; return; }
    if (!u.id) { BB.requireDiscord(); return; }
    if (started && me === u.id) return;
    started = true;
    me = u.id;
    start();
  });
  addEventListener("beforeunload", () => { /* flush pending saves */ timers.forEach((t, name) => { clearTimeout(t); const r = rows.find(x => x.name === name); BB.sb.rpc("col_set", { p_item: name, p_qty: r ? r.qty : 0 }); }); });
})();

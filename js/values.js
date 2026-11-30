/* Values page: every unit and gamepass with its picture, value, demand and trend. */
(() => {
  const $ = id => document.getElementById(id);
  const { el } = BB;
  let items = [], cat = "all", favs = BB.favs.all();
  const RARITY_ORDER = ["leaderboard", "exclusive", "godly", "secret", "mythic", "legendary", "epic", "rare", "uncommon", "common", "item"];
  const cap = s => (s || "").replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase());
  const demandNum = d => { const m = String(d || "").match(/[\d.]+/); return m ? parseFloat(m[0]) : -1; };

  function changeBadge(ch) {
    if (ch == null) return null;
    const b = el("span", "chg " + (ch > 0 ? "up" : ch < 0 ? "down" : "flat"), (ch > 0 ? "+" : "") + ch + "%");
    b.title = "Change in the last 30 days";
    return b;
  }

  const statusKind = st => {
    const s = String(st || "").toLowerCase();
    return /ris|up|incr/.test(s) ? "up" : /drop|fall|down|decr/.test(s) ? "down" : /over|infl/.test(s) ? "over" : /under/.test(s) ? "under"
      : /^stab/.test(s) ? "stable" : /unstab|fluct|volat/.test(s) ? "swing" : "other";
  };
  /* "N/A" and "Outdated" say nothing on a card */
  const showStatus = st => !!st && !/^(n\/?a|none|-|outdated)$/i.test(String(st).trim());
  const rarKey = r => String(r || "").toLowerCase().replace(/\W/g, "");
  let notes = {};
  function noteLine(n, cls) {
    const t = BB.NOTE_TONES[n.tone] || BB.NOTE_TONES.info;
    const box = el("div", cls + " tone-" + (BB.NOTE_TONES[n.tone] ? n.tone : "info"));
    const i = el("img"); i.src = t.icon; i.alt = "";
    box.append(i, el("span", null, n.note.replace(/[*_`~>#]/g, "").replace(/\s+/g, " ")));
    box.title = t.label + ": " + n.note;
    return box;
  }
  function demandBar(d) {
    const n = demandNum(d), box = el("span", "vdem");
    box.append(el("span", "vdem-l", "Demand"));
    if (n >= 0 && n <= 10) {
      const pips = el("span", "pips " + (n >= 7 ? "hi" : n >= 4 ? "mid" : "lo"));
      for (let i = 1; i <= 10; i++) pips.append(el("i", i <= Math.round(n) ? "on" : null));
      pips.title = "Demand " + d;
      box.append(pips, el("b", null, Math.round(n * 10) / 10 + "/10"));
    } else box.append(el("b", null, d || "?"));
    return box;
  }

  function card(it, rank) {
    const c = el("button", "vcard");
    c.type = "button";
    c.dataset.r = rarKey(it.rarity) || "none";
    c.onclick = () => open(it);
    if (rank) {
      const rk = el("span", "vrank" + (rank <= 3 ? " top" + rank : ""), "#" + rank);
      rk.title = "#" + rank + " by value";
      c.append(rk);
    }
    const top = el("div", "vtop");
    const pic = el("span", "vpic");
    pic.append(BB.itemImg(it, "vimg"));
    top.append(pic);
    const t = el("div", "vtitle");
    t.append(el("strong", null, it.name));
    if (it.rarity) t.append(el("span", "rar r-" + rarKey(it.rarity), cap(it.rarity)));
    top.append(t);
    if (favs.has(it.name)) { const st = el("span", "vstar"); const si = el("img"); si.src = "img/wish_star.png"; si.alt = "On your wishlist"; st.append(si); st.title = "On your wishlist"; top.append(st); }
    const val = el("div", "vval");
    val.append(el("span", "vnum", it.est > 0 ? BB.fmt(it.est) : (it.value_text || "N/A")));
    if (it.oc) { const oc = el("span", "oc", "O/C"); oc.title = "Owner's choice: no fixed value"; val.append(oc); }
    const badge = changeBadge(it.change_30d);
    if (badge) val.append(badge);
    if (showStatus(it.status)) val.append(el("span", "vst st-" + statusKind(it.status), it.status));
    const meta = el("div", "vmeta");
    meta.append(demandBar(it.demand));
    const spark = el("div", "spark");
    /* The same line on every redraw (search, "Show more"), so it's drawn once per unit. */
    if (it._spark === undefined) it._spark = BB.chart(it.history, 200, 40);
    spark.innerHTML = it._spark;
    c.append(top, val, meta, spark);
    const n = notes[it.name];
    if (n) { c.classList.add("has-note"); c.append(noteLine(n, "vnote")); }
    return c;
  }

  let view = "grid";
  try { view = localStorage.getItem("bb-vview") === "list" ? "list" : "grid"; } catch (e) { /* blocked */ }
  function setView(v) {
    view = v;
    $("vgrid").classList.toggle("list", v === "list");
    document.querySelectorAll("[data-view]").forEach(b => { b.classList.toggle("on", b.dataset.view === v); b.setAttribute("aria-pressed", b.dataset.view === v); });
    try { localStorage.setItem("bb-vview", v); } catch (e) { /* blocked */ }
  }
  setView(view);
  document.querySelectorAll("[data-view]").forEach(b => { b.onclick = () => setView(b.dataset.view); });

  const PAGE = 60;
  let shown = PAGE, lastKey = "";
  function render() {
    const q = $("vq").value.trim().toLowerCase(), r = $("vrar").value, sort = $("vsort").value;
    let list = items.filter(it => (cat === "all" || it.category === cat || (cat === "fav" && favs.has(it.name))) && (!r || (it.rarity || "").toLowerCase() === r) &&
      (!q || it.name.toLowerCase().includes(q)));
    const by = {
      value: (a, b) => b.est - a.est,
      low: (a, b) => (a.est || 1e12) - (b.est || 1e12),
      name: (a, b) => a.name.localeCompare(b.name),
      demand: (a, b) => demandNum(b.demand) - demandNum(a.demand) || b.est - a.est,
      up: (a, b) => (b.change_30d ?? -1e9) - (a.change_30d ?? -1e9),
      down: (a, b) => (a.change_30d ?? 1e9) - (b.change_30d ?? 1e9),
    }[sort];
    list.sort(by);
    const key = [q, r, sort, cat].join("|");
    if (key !== lastKey) { shown = PAGE; lastKey = key; }
    const ranked = sort === "value";
    $("vgrid").replaceChildren(...list.slice(0, shown).map((it, i) => card(it, ranked ? i + 1 : 0)));
    const more = $("vmore");
    more.hidden = list.length <= shown;
    more.innerHTML = `<span>Show ${Math.min(PAGE, list.length - shown)} more</span><em>${list.length - shown} left</em><i aria-hidden="true">▾</i>`;
    more.onclick = () => { shown += PAGE; render(); };
    $("vnone").hidden = list.length > 0;
    $("vnone").textContent = cat === "fav" && !favs.size ? "Your wishlist is empty. Open a unit and press Wishlist to add it." : "No unit matches that.";
    $("vcount").textContent = `${list.length} of ${items.length}`;
  }

  function open(it) {
    const m = $("vmodal");
    const body = $("vmbody");
    body.replaceChildren();
    m.querySelector(".modal-box").dataset.r = rarKey(it.rarity) || "none";
    /* header: picture on its rarity glow, name, rarity and rank */
    const head = el("div", "vm-head");
    const pic = el("span", "vm-pic");
    pic.append(BB.itemImg(it, "vm-img"));
    const t = el("div", "vm-ttl");
    t.append(el("h2", null, it.name));
    const tags = el("div", "vm-tags");
    if (it.rarity) tags.append(el("span", "rar r-" + rarKey(it.rarity), cap(it.rarity)));
    if (it.category === "gamepasses") tags.append(el("span", "u-cat", "Gamepass"));
    const rank = items.filter(x => x.category === it.category && x.est > it.est).length + 1;
    if (it.est > 0) tags.append(el("span", "u-rank" + (rank <= 3 ? " top" + rank : ""), "#" + rank + " by value"));
    t.append(tags);
    head.append(pic, t);
    /* stats: the value big (the list's own wording under it), then demand, status, 30 days */
    const stats = el("div", "vm-stats");
    const stat = (k, v, cls) => { const s = el("div", "vm-stat" + (cls ? " " + cls : "")); s.append(el("span", "vm-k", k), v); return s; };
    const val = el("div", "vm-v");
    val.append(el("strong", "vm-num", it.est > 0 ? BB.fmt(it.est) : (it.value_text || "N/A")));
    if (it.oc) { const oc = el("span", "oc", "O/C"); oc.title = "Owner's choice: no fixed value"; val.append(oc); }
    const vs = stat("Value", val, "big");
    const raw = String(it.value_text || "").replace(/\s*\(o\/c\)\s*/i, "").replace(/\s*->\s*/g, " → ").trim();
    if (raw && raw !== BB.fmt(it.est) && raw !== BB.fmt(it.est) + "+") vs.append(el("small", "vm-raw", "List: " + raw));
    const n = demandNum(it.demand), dem = el("div", "vm-dem");
    if (n >= 0 && n <= 10) {
      const pips = el("span", "pips " + (n >= 7 ? "hi" : n >= 4 ? "mid" : "lo"));
      for (let i = 1; i <= 10; i++) pips.append(el("i", i <= Math.round(n) ? "on" : null));
      dem.append(el("strong", null, Math.round(n * 10) / 10 + "/10"), pips);
    } else dem.append(el("strong", null, it.demand || "?"));
    const ch30 = it.change_30d;
    stats.append(vs, stat("Demand", dem),
      stat("Status", showStatus(it.status) ? el("strong", "vst st-" + statusKind(it.status), it.status) : el("strong", "vm-none", "Not rated")),
      stat("30 days", ch30 == null ? el("strong", "vm-none", "No change") : el("strong", "chg " + (ch30 > 0 ? "up" : ch30 < 0 ? "down" : "flat"), (ch30 > 0 ? "+" : "") + ch30 + "%")));
    const sn = notes[it.name];
    const noteBox = sn ? noteLine(sn, "vm-note") : null;
    const ch = el("div", "vm-chart");
    const changes = el("div", "vm-changes");
    const hist = (it.history || []).filter(p => p[1] > 0);
    if (hist.length > 1) {
      changes.append(el("h3", null, "Recent price changes"));
      const ul = el("ul");
      for (let i = hist.length - 1; i > 0 && ul.childElementCount < 4; i--) {
        const [d, v] = hist[i], prev = hist[i - 1][1];
        if (v === prev) continue;
        const pct = Math.round((v - prev) / prev * 1000) / 10;
        const li = el("li");
        li.append(el("span", null, new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })),
          el("strong", null, BB.fmt(prev) + " → " + BB.fmt(v)), el("em", pct >= 0 ? "up" : "down", (pct > 0 ? "+" : "") + pct + "%"));
        ul.append(li);
      }
      changes.append(ul);
    }
    /* buttons: three main ones in a row, then two quieter ones */
    const icon = (src, label) => { const i = el("img"); i.src = src; i.alt = ""; return [i, label]; };
    const full = el("a", "brick blue sm");
    full.append(...icon("img/chart_up.png", "Full page"));
    full.href = BB.unitUrl(it.name);
    full.title = "Price history, live trade ads and similar units";
    const add = el("a", "brick green sm");
    add.append(...icon("img/calculator.png", "Check a trade"));
    add.href = "calculator.html#give=" + encodeURIComponent(it.name);
    add.title = "Put it in the trade calculator";
    const star = el("button", "brick yellow sm");
    star.type = "button";
    const label = () => {
      star.replaceChildren(...icon("img/wish_star.png", favs.has(it.name) ? "On wishlist" : "Wishlist"));
      star.classList.toggle("on", favs.has(it.name));
    };
    label();
    star.onclick = () => {
      const on = BB.favs.toggle(it.name);
      favs = BB.favs.all();
      label();
      if (on === null) return;
      BB.toast(it.name, on ? "ok" : "info", { title: on ? "Added to your wishlist" : "Removed from your wishlist",
        action: { label: "Undo", run: () => { BB.favs.toggle(it.name); favs = BB.favs.all(); label(); render(); } } });
      render();
    };
    const share = el("button", "brick dark sm");
    share.type = "button";
    share.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>';
    share.append("Copy link");
    share.onclick = () => BB.share(location.origin + location.pathname + "#" + encodeURIComponent(it.name), it.name + " value · Bloombot");
    const acts = el("div", "vm-acts");
    const main = el("div", "vm-main"), more = el("div", "vm-more");
    main.append(full, add, star);
    if (BB.alertButton) more.append(BB.alertButton(it));
    more.append(share);
    acts.append(main, more);
    body.append(head, stats);
    if (noteBox) body.append(noteBox);
    body.append(ch, changes, acts);
    m.hidden = false;
    BB.interactiveChart(ch, it.history);   /* once it's on screen, so it's drawn at its real width */
    document.body.classList.add("noscroll");
    $("vmclose").focus();
  }
  function close() {
    $("vmodal").hidden = true;
    document.body.classList.remove("noscroll");
    if (location.hash && location.hash !== "#watchlist") history.replaceState(null, "", location.pathname);
  }
  function setCat(c) {
    cat = c;
    document.querySelectorAll(".chip[data-cat]").forEach(x => x.classList.toggle("on", x.dataset.cat === c));
    render();
  }
  function fromHash() {
    if (location.hash === "#watchlist") { setCat("fav"); return; }
    let want = location.hash.slice(1);
    try { want = decodeURIComponent(want); } catch (e) { return; }
    const hit = want && items.find(i => i.name === want);
    if (hit) open(hit);
  }
  addEventListener("hashchange", () => { if (items.length) fromHash(); });
  $("vmclose").onclick = close;
  $("vmodal").onclick = e => { if (e.target.id === "vmodal") close(); };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("vmodal").hidden) close(); });

  document.querySelectorAll(".chip[data-cat]").forEach(b => b.onclick = () => setCat(b.dataset.cat));
  /* the wishlist loaded from your account, or changed on another page part */
  document.addEventListener("bb:favs", () => { favs = BB.favs.all(); if (items.length) render(); });
  $("vq").oninput = render;
  $("vrar").onchange = render;
  $("vsort").onchange = render;

  let started = false;
  BB.onAuth(async () => {
    if (started) return;
    started = true;
    try {
      items = await BB.loadValues();
    } catch (e) {
      $("vloading").className = "loading";
      $("vloading").textContent = "Couldn't load values. Try again in a minute.";
      return;
    }
    $("vloading").hidden = true;
    /* charts draw in on the first render only, not on every search keystroke */
    $("vgrid").classList.add("intro");
    setTimeout(() => $("vgrid").classList.remove("intro"), 1200);
    const rars = [...new Set(items.map(i => (i.rarity || "").toLowerCase()).filter(Boolean))]
      .sort((a, b) => (RARITY_ORDER.indexOf(a) + 99) % 99 - (RARITY_ORDER.indexOf(b) + 99) % 99);
    rars.forEach(r => { const o = el("option", null, cap(r)); o.value = r; o.dataset.count = items.filter(i => (i.rarity || "").toLowerCase() === r).length; $("vrar").append(o); });
    $("vrar").options[0].dataset.count = items.length;
    const newest = items.map(i => i.updated_at).filter(Boolean).sort().pop();
    if (newest) $("vupdated").textContent = "Synced " + BB.ago(newest);
    render();
    fromHash();
    /* staff notes arrive after the values; draw again only if there are any */
    notes = await BB.unitNotes();
    if (Object.keys(notes).length) render();
  });
})();

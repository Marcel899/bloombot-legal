/* Home page: live numbers, newest trade ads, biggest value moves, new strategies and the Discord demo. */
(() => {
  const $ = id => document.getElementById(id);
  const { el } = BB;

  function mover(it) {
    const a = el("a", "mover");
    a.href = "values.html#" + encodeURIComponent(it.name);
    a.append(BB.itemImg(it, "mv-img"));
    const n = el("div", "mv-name");
    n.append(el("strong", null, it.name), el("span", null, BB.fmt(it.est || it.value)));
    const ch = el("span", "chg " + (it.change_30d > 0 ? "up" : "down"), (it.change_30d > 0 ? "+" : "") + it.change_30d + "%");
    a.append(n, ch);
    return a;
  }

  function adRow(a) {
    const r = el("a", "had");
    r.href = "trades.html";
    const av = el("img", "had-av");
    av.alt = "";
    av.loading = "lazy";
    av.src = BB.safeUrl(a.discord_avatar) || "img/flower.png";
    av.onerror = () => { av.src = "img/flower.png"; };
    const b = el("div", "had-b");
    const top = el("div", "had-top");
    top.append(el("strong", null, BB.plain(a.discord_name || "") || "Trader"), el("span", null, BB.ago(a.created_at)));
    const t = el("p", "had-t");
    BB.mdInline(t, String(a.content || "").replace(/\n+/g, " "), BB.adWords);
    b.append(top, t);
    r.append(av, b);
    return r;
  }

  /* Hero search: opens the site search (same as Ctrl+K) */
  const hs = $("hsearch");
  if (hs) hs.onclick = () => (BB.search ? BB.search() : $("qs") && $("qs").click());

  /* Discord demo tabs */
  const HINTS = {
    post: "Your ad goes to every server running Bloombot, not just one.",
    wish: "Add units to your wishlist and get a DM the moment someone offers one.",
    check: "Right-click any trade message and pick Check trade. Uses live values.",
  };
  const tabs = [...document.querySelectorAll(".dtab")];
  const show = k => {
    for (const t of tabs) { const on = t.dataset.d === k; t.classList.toggle("on", on); t.setAttribute("aria-selected", on); }
    for (const p of document.querySelectorAll(".dpane")) p.hidden = p.dataset.d !== k;
    $("demo-hint").textContent = HINTS[k];
  };
  tabs.forEach((t, i) => {
    t.onclick = () => { show(t.dataset.d); clearInterval(auto); };
    t.onkeydown = e => {
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); n.click(); }
    };
  });
  let k = 0;
  const auto = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : setInterval(() => {
    if (document.hidden) return;
    k = (k + 1) % tabs.length;
    show(tabs[k].dataset.d);
  }, 6000);

  /* Biggest moves: up / down switch */
  for (const b of document.querySelectorAll(".mv-tabs button")) {
    b.onclick = () => {
      for (const x of document.querySelectorAll(".mv-tabs button")) { const on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); }
      $("mv-up").hidden = b.dataset.m !== "up";
      $("mv-down").hidden = b.dataset.m !== "down";
    };
  }

  let started = false;
  BB.onAuth(async () => {
    if (started) return;
    started = true;
    BB.sb.rpc("site_stats").then(({ data }) => {
      if (!data) return;
      /* numbers count up once, quickly; straight to the value with reduced motion or in a background tab */
      const big = n => Number(n).toLocaleString("en-US");
      const count = (node, n) => {
        n = Number(n) || 0;
        if (n < 10 || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) { node.textContent = big(n); return; }
        const t0 = performance.now(), dur = 900;
        const step = t => {
          const k = Math.min(1, (t - t0) / dur);
          node.textContent = big(Math.round(n * (1 - Math.pow(1 - k, 3))));
          if (k < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        setTimeout(() => { node.textContent = big(n); }, dur + 300); // lands even if frames are paused
      };
      count($("st-ads"), data.ads);
      count($("st-values"), data.values);
      count($("st-strats"), data.strategies);
      let shown = 0;
      for (const k of ["servers", "users"]) {
        if (data[k] > 0) { count($("st-" + k), data[k]); $("st-" + k).parentElement.hidden = false; shown++; }
      }
      $("stats").classList.toggle("full", shown === 2);   // phones then keep one row: servers, users, live ads
      $("stats").classList.add("ready");
    });
    try {
      const all = await BB.loadValues();
      const items = all.filter(i => i.change_30d != null && i.change_30d !== 0 && i.est >= 100 && i.category !== "gamepasses");
      const up = items.filter(i => i.change_30d > 0).sort((a, b) => b.change_30d - a.change_30d).slice(0, 5);
      const down = items.filter(i => i.change_30d < 0).sort((a, b) => a.change_30d - b.change_30d).slice(0, 5);
      $("mv-up").replaceChildren(...up.map(mover));
      $("mv-down").replaceChildren(...down.map(mover));
      if (up.length || down.length) { $("mv-box").hidden = false; $("now").hidden = false; }
      const drawWish = () => {
        const favs = BB.favs.all();
        const watched = all.filter(i => favs.has(i.name)).sort((a, b) => b.est - a.est).slice(0, 12);
        $("wl").replaceChildren(...watched.map(it => {
          const a = mover(it);
          if (it.change_30d == null || it.change_30d === 0) a.querySelector(".chg").replaceWith(el("span", "chg flat", "steady"));
          return a;
        }));
        $("watch").hidden = !watched.length;
      };
      drawWish();
      document.addEventListener("bb:favs", drawWish);   // your account's wishlist arrives after login
    } catch (e) { /* values not synced yet */ }
    BB.sb.from("trade_ads").select("id,content,created_at,expires_at,discord_name,discord_avatar").order("created_at", { ascending: false }).limit(12).then(({ data }) => {
      const now = Date.now();
      const live = (data || []).filter(a => !a.expires_at || new Date(a.expires_at) > now).slice(0, 4);
      if (!live.length) return;
      $("hads").replaceChildren(...live.map(adRow));
      $("hads-box").hidden = false;
      $("now").hidden = false;
    });
    /* new strategies: rows like the news rows next to them; the column goes away if there are none */
    const CATS = { "meta-units": ["Meta units", "purple"], "map-specific": ["Map-specific", "blue"], "general": ["General", "green"] };
    const svg = (cls, d) => {
      const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      s.setAttribute("class", cls);
      s.setAttribute("viewBox", "0 0 24 24");
      s.setAttribute("aria-hidden", "true");
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      for (const [k, v] of Object.entries({ fill: "none", stroke: "currentColor", "stroke-width": "3", "stroke-linecap": "round", "stroke-linejoin": "round", d })) p.setAttribute(k, v);
      s.append(p);
      return s;
    };
    let strats = null;
    try { ({ data: strats } = await BB.sb.from("strategies").select("id,title,category,author_name").order("id", { ascending: false }).limit(3)); } catch (e) { /* offline */ }
    if (strats && strats.length) {
      $("hs-list").replaceChildren(...strats.map(s => {
        const [cat, col] = CATS[s.category] || ["Strategy", "orange"];
        const a = el("a", "tile nw-card nw-row hsr");
        a.href = "strategies.html#s-" + s.id;
        const band = el("span", "nw-band weld g-" + col);
        const ic = el("img");
        ic.src = "img/bullseye.png";
        ic.alt = "";
        band.append(ic);
        const cb = el("span", "nw-cb");
        const t = el("strong", "nw-ct");
        BB.mdInline(t, s.title.replace(/^#{1,3} /, ""));
        const by = el("span", "nw-when");
        by.append(el("span", null, cat), el("span", null, "·"), el("span", "hsr-by", s.author_name || "Bloombot player"));
        by.children[1].setAttribute("aria-hidden", "true");
        cb.append(t, by);
        a.append(band, cb, svg("nw-go", "m9 5 7 7-7 7"));
        return a;
      }));
    } else {
      $("hstrats").hidden = true;
    }
  });

  /* the mascot shines while you hover it, from the start each time */
  (() => {
    const f = document.getElementById("hflower");
    if (!f || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const still = f.src;
    let blob = null, url = null, loading = null;
    const get = () => loading || (loading = fetch(f.dataset.shine).then(r => (r.ok ? r.blob() : null)).then(b => (blob = b)).catch(() => null));
    const play = async () => {
      await get();
      if (!blob) return;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);    /* a fresh address restarts the animation */
      f.src = url;
    };
    const stop = () => { f.src = still; if (url) { URL.revokeObjectURL(url); url = null; } };
    const host = f.closest(".hero-mark") || f;
    host.addEventListener("pointerenter", play);
    host.addEventListener("pointerleave", stop);
    f.addEventListener("pointerdown", play);   /* a tap on phones */
  })();
})();

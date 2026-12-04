/* DPS list: the bot's weekly /dps ranking (copied to the dps_ranking table every Saturday). */
(() => {
  const $ = id => document.getElementById(id);
  const { el } = BB;
  const ORDER = ["Exclusive", "Godly", "Mythic", "Legendary", "Epic", "Rare", "Uncommon", "Common"];
  const STEP = 60;
  const MEDALS = ["medal_gold", "medal_silver", "medal_bronze"];
  let units = [], pics = new Map(), shown = STEP;

  const num = n => n == null || isNaN(n) ? "–" : n >= 100 ? Math.round(n).toLocaleString("en-US") : String(Math.round(n * 10) / 10);
  const cash = n => { n = n || 0; return "$" + (n >= 1e6 ? +(n / 1e6).toFixed(2) + "m" : n >= 1e5 ? Math.round(n / 1e3) + "k" : n >= 1e3 ? +(n / 1e3).toFixed(1) + "k" : n); };
  const rkey = r => String(r || "").toLowerCase().replace(/\W/g, "");
  const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

  /* The value list's picture and page for a unit, if it has one. */
  function pic(u, cls) {
    const it = pics.get(norm(u.name));
    return it ? BB.itemImg(it, cls) : Object.assign(el("img", cls), { src: "img/flower.png", alt: "", loading: "lazy" });
  }
  const pageOf = u => pics.has(norm(u.name)) ? BB.unitUrl(pics.get(norm(u.name)).name) : null;

  function move(m) {
    if (m == null) { const b = el("span", "d-mv new", "New"); b.title = "Not ranked last week"; return b; }
    if (!m) { const b = el("span", "d-mv same", "–"); b.title = "Same place as last week"; return b; }
    const b = el("span", "d-mv " + (m > 0 ? "up" : "down"), String(Math.abs(m)));
    b.title = (m > 0 ? "Up " : "Down ") + Math.abs(m) + (Math.abs(m) === 1 ? " place" : " places") + " since last week";
    return b;
  }
  const rar = r => el("span", "rar r-" + rkey(r), r || "Unit");

  function sorted() {
    const q = norm($("dq").value), r = $("drar").value, s = $("dsort").value;
    let list = units.filter(u => (!r || u.rarity === r) && (!q || norm(u.name + " " + (u.variants || []).join(" ")).includes(q)));
    const by = {
      max: (a, b) => b.max - a.max,
      per1k: (a, b) => b.per1k - a.per1k,
      base: (a, b) => b.base - a.base,
      cheap: (a, b) => (a.cost || 9e15) - (b.cost || 9e15) || b.max - a.max,
      up: (a, b) => (b.move ?? -1e9) - (a.move ?? -1e9) || a.rank - b.rank,
      name: (a, b) => a.name.localeCompare(b.name),
    }[s] || ((a, b) => a.rank - b.rank);
    return list.sort(by);
  }

  /* The bar shows whatever the list is sorted by, so the longest bar is always the top one. */
  const metric = () => ({ per1k: "per1k", base: "base" })[$("dsort").value] || "max";

  function row(u, top, key) {
    const href = pageOf(u);
    const r = el(href ? "a" : "div", "dprow");
    r.setAttribute("role", "listitem");
    if (href) r.href = href;
    r.dataset.r = rkey(u.rarity);
    const rank = el("span", "d-rank");
    rank.append(el("b", null, "#" + u.rank), move(u.move));
    const name = el("span", "d-name");
    const nm = el("strong", null, u.name);
    name.append(nm);
    const sub = el("span", "d-sub");
    sub.append(rar(u.rarity));
    if (u.variants && u.variants.length) sub.append(el("small", null, "+ " + u.variants.join(", ")));
    name.append(sub);
    const bar = el("span", "d-bar");
    const fill = el("i");
    fill.style.width = Math.max(1.5, top ? u[key] / top * 100 : 0).toFixed(1) + "%";
    const lab = { max: "max DPS", per1k: "DPS per 1k", base: "base DPS" }[key];
    bar.append(el("span", "d-track", ""), el("span", "d-val"));
    bar.firstChild.append(fill);
    bar.lastChild.append(el("b", null, num(u[key])), el("small", null, lab));
    const stats = el("span", "d-stats");
    const stat = (v, l, t) => { const s = el("span", "d-stat"); s.append(el("b", null, v), el("small", null, l)); if (t) s.title = t; return s; };
    if (key !== "max") stats.append(stat(num(u.max), "max", "Max DPS, fully upgraded"));
    if (key !== "base") stats.append(stat(num(u.base), "base", "DPS when placed, no upgrades"));
    stats.append(stat(cash(u.cost), "to max", "Cash to place and fully upgrade"));
    if (key !== "per1k") stats.append(stat(num(u.per1k), "per 1k", "Max DPS for every 1,000 cash"));
    r.append(rank, pic(u, "d-img"), name, bar, stats);
    return r;
  }

  function render() {
    const list = sorted(), key = metric();
    const top = Math.max(...list.map(u => u[key] || 0), 0);
    $("dlist").replaceChildren(...list.slice(0, shown).map(u => row(u, top, key)));
    $("dmore").hidden = list.length <= shown;
    $("dnone").hidden = list.length > 0;
    $("dcount").textContent = list.length === units.length ? units.length + " units" : list.length + " of " + units.length + " units";
  }

  function podium() {
    const box = $("dtop");
    box.replaceChildren(...units.slice(0, 3).map((u, i) => {
      const href = pageOf(u);
      const c = el(href ? "a" : "div", "dpod p" + (i + 1));
      if (href) c.href = href;
      c.dataset.r = rkey(u.rarity);
      const medal = el("img", "dpod-m"); medal.src = "img/" + MEDALS[i] + ".png"; medal.alt = "#" + (i + 1);
      const art = el("span", "dpod-art");
      art.append(pic(u, "dpod-img"));
      const n = el("strong", "dpod-n", u.name);
      const v = el("span", "dpod-v");
      v.append(el("b", null, num(u.max)), el("small", null, "max DPS"));
      const meta = el("span", "dpod-meta");
      meta.append(rar(u.rarity));
      if (u.move !== 0) meta.append(move(u.move));
      c.append(medal, art, n, v, meta);
      return c;
    }));
    box.hidden = units.length < 3;
  }

  function week(w, at) {
    const start = new Date(w + "T00:00:00Z");
    if (isNaN(start)) return "";
    const end = new Date(start.getTime() + 6 * 864e5);
    const f = d => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    return "Week of " + f(start) + " – " + f(end) + (at ? " · ranked " + BB.ago(at) : "");
  }

  let t;
  $("dq").oninput = () => { clearTimeout(t); t = setTimeout(() => { shown = STEP; render(); }, 120); };
  $("drar").onchange = $("dsort").onchange = () => { shown = STEP; render(); };
  $("dmore").onclick = () => { shown += STEP; render(); };

  let started = false;
  BB.onAuth(async () => {
    if (started) return;
    started = true;
    let data;
    try {
      const [res, vals] = await Promise.all([
        BB.sb.from("dps_ranking").select("week,computed_at,units").eq("id", 1).maybeSingle(),
        BB.loadValues().catch(() => []),
      ]);
      if (res.error) throw res.error;
      data = res.data;
      for (const it of vals) if (it.category !== "gamepasses") pics.set(norm(it.name), it);
    } catch (e) { data = null; }
    units = (data && Array.isArray(data.units) ? data.units : []).filter(u => u && u.name);
    $("dloading").hidden = true;
    if (!units.length) {
      $("dnone").hidden = false;
      $("dnone").textContent = data ? "The ranking is being worked out. Check back soon." : "Couldn't load the DPS list. Try again in a minute.";
      return;
    }
    const rars = [...new Set(units.map(u => u.rarity).filter(Boolean))].sort((a, b) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99);
    for (const r of rars) { const o = el("option", null, r); o.value = r; $("drar").append(o); }
    $("dweek").textContent = week(data.week, data.computed_at);
    podium();
    render();
  });
})();

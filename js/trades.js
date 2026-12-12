/* Trade ads page: live ads for logged-in users, and posting an ad from the site. */
(() => {
  const $ = id => document.getElementById(id);
  const { el } = BB;
  let ads = [], me = null, maxAds = 1, timer = null, stale = false, units = [], shown = 30;
  const PAGE = 30;

  /* Unit names in the ad text get their icon, longest names first. */
  let unitRe = null, unitMap = new Map();
  function prepUnits(items) {
    units = items.filter(i => i.name && i.name.length >= 4);
    unitMap = new Map(units.map(i => [i.name.toLowerCase(), i]));
    const names = units.map(i => i.name).sort((a, b) => b.length - a.length)
      .map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    unitRe = names.length ? new RegExp("\\b(" + names.join("|") + ")\\b", "gi") : null;
  }
  /* Plain text pieces of an ad: unit names get their picture. */
  /* Words between the units (LF, add, offers, 3x…) become the bot's block emojis. */
  function chips(parent, text) {
    const words = s => BB.adWords(parent, s);
    if (!unitRe) { words(text); return; }
    let last = 0;
    text.replace(unitRe, (m, _g, i) => {
      if (i > last) words(text.slice(last, i));
      const it = unitMap.get(m.toLowerCase());
      const chip = el("span", "uchip");
      chip.title = it.value > 0 ? `${it.name} · ${BB.fmt(it.value)}` : it.name;
      chip.append(BB.itemImg(it, "uimg"), document.createTextNode(m));
      parent.append(chip);
      last = i + m.length;
      return m;
    });
    if (last < text.length) words(text.slice(last));
  }
  const adText = text => BB.md(text, { cls: "tc-text", onText: chips });
  const left = t => {
    const h = (new Date(t) - Date.now()) / 36e5;
    if (!(h > 0)) return "";
    return h < 1 ? Math.max(1, Math.round(h * 60)) + "m left" : Math.round(h) + "h left";
  };

  /* ── compact list, like the in-game "All Trades" board ──
     One row per ad: who, the units they give, a swap tile, the units they want,
     then verified shield, time and View (opens the full ad). */
  const RCOL = { secret: "#3b3f4a", leaderboard: "#dc3232", exclusive: "#e07a10", godly: "#f5c83c", mythic: "#a94fff", legendary: "#f0a020", epic: "#8a3ff0", rare: "#14aeea", uncommon: "#28a828", common: "#6b7280", lowrarityvaluable: "#1f9d8a", item: "#5b6b8a" };
  const rcol = it => RCOL[String((it && it.rarity) || "").toLowerCase().replace(/\W/g, "")] || "#5b6b8a";
  /* Words that aren't units but still say something: "+ big add", "for offers", "overpay". */
  const TAGS = [
    [/\b(?:big|huge|large|good)\s*adds?\b(?!\s+(?:me|my|him|her|them|us|on|in)\b)/i, "big_add", "Big add", "add"],
    [/\b(?:small|tiny|smol|lil|little)\s*adds?\b(?!\s+(?:me|my|him|her|them|us|on|in)\b)/i, "tiny_add", "Small add", "add"],
    [/(?:^|[+,&(]|\band|\badn|\bw\/|\bwith|\bfor|\bplus|\bmedium|\bmed)\s*(?:an?\s+)?adds?\b(?!\s+(?:me|my|him|her|them|us|on|in)\b)/i, "add", "Add", "add"],
    [/\b(?:offers?|o\/c|ofs)\b/i, "offer", "Offers"], [/\bany(?:thing)?\b/i, "any", "Any"], [/\b(?:overpay|op)\b/i, "win", "Overpay"],
  ];
  function tagsOf(text) {
    const out = [], seen = new Set();
    for (const [re, img, label, group] of TAGS) {
      if (!re.test(text || "") || seen.has(group || img)) continue;
      seen.add(group || img);
      out.push({ img, label });
    }
    /* "any offers" is one thing: just Any. */
    return seen.has("any") ? out.filter(g => g.img !== "offer") : out;
  }
  const MAXT = 8;
  function tiles(rows, text, big) {
    const max = big ? 40 : MAXT;
    const out = rows.slice(0, max).map(r => {
      const t = el("span", "ut");
      t.style.setProperty("--rc", rcol(r.item));
      t.title = (r.bulk ? "Bulk " : r.qty > 1 ? r.qty + "x " : "") + r.item.name;
      const i = BB.itemImg(r.item);
      i.width = i.height = 48;
      t.append(i);
      if (r.bulk) { t.classList.add("bulk"); t.append(el("i", "ut-bulk", "BULK")); }
      else if (r.qty > 1) t.append(el("b", null, "x" + r.qty));
      if (big) { t.classList.add("big"); t.append(el("span", "ut-n", r.item.name)); }
      return t;
    });
    if (rows.length > max) out.push(el("span", "ut more", "+" + (rows.length - max)));
    for (const g of tagsOf(text)) {
      const t = el("span", "ut word" + (big ? " big" : ""));
      t.title = g.label;
      const i = el("img"); i.src = "img/" + g.img + ".png"; i.alt = g.label; i.loading = "lazy"; i.width = i.height = 48;
      t.append(i);
      if (big) t.append(el("span", "ut-n", g.label));
      out.push(t);
    }
    return out;
  }
  /* A block-emoji tile for a word: LF, NLF, Offers… */
  function wordTile(img, label, big, cls) {
    const t = el("span", "ut word" + (cls ? " " + cls : "") + (big ? " big" : ""));
    t.title = label;
    const i = el("img"); i.src = "img/" + img + ".png"; i.alt = label; i.loading = "lazy"; i.width = i.height = 48;
    t.append(i);
    if (big) t.append(el("span", "ut-n", label));
    return t;
  }
  const lfTile = big => wordTile("lf", "Looking for", big, "lf");
  /* NLF units: the NLF emoji, then the units greyed out with a red cross. */
  function nlfTiles(rows, big) {
    if (!rows || !rows.length) return [];
    const list = tiles(rows, "", big);
    list.forEach(t => { if (!t.classList.contains("more")) { t.classList.add("no"); t.title = "Not looking for " + t.title; } });
    return [wordTile("nlf", "Not looking for", big, "nlf"), ...list];
  }
  /* The ad's picture as a small tile; opens the ad. */
  function picTile(a) {
    const src = BB.safeUrl(a.image_url);
    if (!src) return null;
    const t = el("span", "ut pic");
    t.title = "Has a picture";
    const i = el("img"); i.src = src; i.alt = "Trade ad picture"; i.loading = "lazy"; i.referrerPolicy = "no-referrer";
    i.onerror = () => t.remove();
    t.append(i);
    return t;
  }
  /* Roblox-verified traders get the shield. Looked up once per trader. */
  const verified = new Map();
  async function loadVerified() {
    const ids = [...new Set(ads.concat(waiting).map(a => String(a.discord_id || "")))].filter(id => BB.isId(id) && !verified.has(id));
    if (!ids.length) return;
    ids.forEach(id => verified.set(id, false));
    let changed = false;
    const parts = [];
    for (let i = 0; i < ids.length; i += 150) parts.push(ids.slice(i, i + 150));
    /* All at once rather than one after another: the shields show up sooner. */
    await Promise.all(parts.map(async part => {
      try {
        const { data } = await BB.sb.from("profiles").select("discord_id,roblox_name,roblox_verified").in("discord_id", part);
        for (const p of data || []) if (p.roblox_verified && p.roblox_name) { verified.set(String(p.discord_id), true); changed = true; }
      } catch (e) { /* no shield is fine */ }
    }));
    if (changed) render();
  }
  const when = t => { const s = BB.ago(t); return s ? s[0].toUpperCase() + s.slice(1) : ""; };
  function row(a) {
    const own = a.discord_id === me;
    const hit = own ? [] : wanted(a);
    const r = el("article", "trow" + (own ? " own" : "") + (hit.length ? " match" : ""));
    const who = el("a", "tr-who");
    who.href = "profile.html?id=" + encodeURIComponent(a.discord_id);
    who.dataset.name = BB.plain(a.discord_name || "") || "Trader";
    who.title = "See " + (a.discord_name || "this trader") + "'s profile";
    if (BB.openProfile && BB.isId(String(a.discord_id))) who.onclick = e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); BB.openProfile(a.discord_id, { name: a.discord_name, avatar: a.discord_avatar }); };
    const av = el("img", "tr-av");
    av.alt = ""; av.loading = "lazy"; av.width = av.height = 40;
    av.src = BB.safeUrl(a.discord_avatar) || "img/flower.png";
    av.onerror = () => { av.onerror = null; av.src = "img/flower.png"; };
    const names = el("span", "tr-names");
    names.append(el("strong", null, BB.plain(a.discord_name || "") || "Trader"));
    const rb = BB.plain(a.roblox_name || "");
    names.append(el("span", null, rb ? "@" + rb : "Roblox not linked"));
    who.append(av, names);
    const side = el("div", "tr-side");
    if (own) side.append(el("span", "tag", "Yours"));
    if (hit.length) { const m = el("span", "tr-star"); const mi = el("img"); mi.src = "img/wish_star.png"; mi.alt = "Wishlist"; m.append(mi); m.title = "Has " + hit.join(", ") + " from your wishlist"; side.append(m); }
    if (verified.get(String(a.discord_id))) {
      const v = el("img", "tr-vf"); v.src = "img/shield.png"; v.alt = "Verified"; v.title = "Verified Roblox account"; v.width = v.height = 24;
      side.append(v);
    }
    const tm = el("time", "tr-time", when(a.created_at));
    tm.dateTime = a.created_at || "";
    tm.title = new Date(a.created_at).toLocaleString();
    const go = el("button", "gbtn gb-green tr-view");
    go.type = "button";
    go.textContent = "View";
    go.setAttribute("aria-label", "View " + (a.discord_name || "this") + "'s trade ad");
    go.onclick = () => view(a);
    side.append(tm, go);
    const s = BB.adSidesNow ? BB.adSidesNow(a.content) : null;
    const body = el("div", "tr-units");
    const give = s ? tiles(s.have, s.haveText) : [], get = s ? tiles(s.want, s.wantText) : [];
    const pic = picTile(a);
    if (s && (s.have.length || s.want.length)) {
      /* "LF X": LF emoji, then what they want; no swap arrow (nothing on the "has" side).
         Nothing named on one side otherwise means offers. */
      const lfOnly = !give.length && s && s.lf;
      if (lfOnly) give.push(lfTile());
      else if (!give.length) give.push(wordTile("offer", "Offers"));
      const sw = el("span", "ut swap");
      sw.setAttribute("aria-label", "for");
      const si = el("img"); si.src = "img/swap.png"; si.alt = ""; si.width = si.height = 28;
      sw.append(si);
      const nlf = nlfTiles(s && s.nlf);
      if (nlf.length) nlf.unshift(el("span", "ut gap"));
      body.append(...give, ...(lfOnly ? [] : [sw]), ...(get.length ? get : [wordTile("offer", "Open to offers")]), ...nlf);
      if (pic) body.append(pic);
    } else {
      body.classList.add("txt");
      body.append(adText(a.content));
      if (pic) { body.classList.add("has-pic"); body.append(pic); }
    }
    body.onclick = e => { if (!e.target.closest("a")) view(a); };
    r.append(who, side, body);
    return r;
  }
  /* View: one ad as an offer panel, like the game: "<name>'s Offer", Go Back + action,
     "<name> Has" / "<name> Wants" with big named tiles, then the ad text and how to reach them. */
  let closeView = null;
  const gbtn = (cls, text, title) => {
    const b = el("button", "gbtn " + cls, text);
    b.type = "button";
    if (title) b.title = title;
    return b;
  };
  function view(a) {
    if (closeView) closeView();
    const own = a.discord_id === me;
    const name = BB.plain(a.discord_name || "") || "Trader";
    const did = /^\d{5,25}$/.test(String(a.discord_id || "")) ? String(a.discord_id) : null;
    const opener = document.activeElement;
    const back = el("div", "wm-back tv-back");
    const box = el("div", "tview" + (own ? " own" : ""));
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "tv-h");

    /* header: title + Go Back + the main action */
    const head = el("div", "tv-head");
    const h = el("h2", null, name + "’s Offer");
    h.id = "tv-h";
    if (verified.get(String(a.discord_id))) {
      const v = el("img", "tr-vf"); v.src = "img/shield.png"; v.alt = "Verified"; v.title = "Verified Roblox account";
      h.append(v);
    }
    const acts = el("div", "tv-acts");
    const goBack = gbtn("gb-navy", "Go Back");
    acts.append(goBack);
    if (own) {
      const bump = gbtn("gb-green", "Bump", "Move this ad to the bottom of every trade channel");
      bump.onclick = async () => { bump.disabled = true; if (await BB.bumpMine(a.id)) { close(); await load(); return; } bump.disabled = false; };
      const del = gbtn("gb-red", "Delete", "Delete this trade ad");
      del.onclick = async () => {
        del.disabled = true;
        if (await BB.deleteMine("trade_ad", a.id)) { ads = ads.filter(x => x.id !== a.id); close(); render(); }
        else del.disabled = false;
      };
      acts.append(bump, del);
    } else if (did) {
      const of = gbtn("gb-purple", "Make Offer!", "Make " + name + " an offer");
      of.onclick = async () => {
        of.disabled = true;
        const sides = await BB.adSides(a.content).catch(() => ({ have: [], want: [] }));
        of.disabled = false;
        close(true);
        BB.offerDialog({ to: did, name: a.discord_name, give: sides.want, get: sides.have, ad: a.id });
      };
      acts.append(of);
    }
    head.append(h, acts);

    /* the two sides */
    const s = BB.adSidesNow ? BB.adSidesNow(a.content) : null;
    const give = s ? tiles(s.have, s.haveText, true) : [], get = s ? tiles(s.want, s.wantText, true) : [];
    const sides = el("div", "tv-sides");
    const side = (label, list, empty) => {
      const c = el("section", "tv-side");
      const t = el("div", "tv-tiles");
      if (list.length) t.append(...list); else t.append(el("p", "tv-none", empty));
      c.append(el("h3", null, label), t);
      return c;
    };
    if (s && (s.have.length || s.want.length)) {
      /* No empty sides: an LF ad pays with offers, an ad with no wants takes offers. */
      if (!give.length) give.push(wordTile("offer", "Offers", true));
      if (!get.length) get.push(wordTile("offer", "Open to offers", true));
      sides.append(side(name + " Has", give, ""), side(name + " Wants", get, ""));
    }
    const nlf = nlfTiles(s && s.nlf, true);
    if (nlf.length) {
      const c = el("section", "tv-side tv-nlf");
      const t = el("div", "tv-tiles");
      t.append(...nlf);
      c.append(el("h3", null, name + " Doesn’t Want"), t);
      sides.append(c);
    }
    const hit = own ? [] : wanted(a);

    /* ad text, picture, who */
    const more = el("div", "tv-more");
    if (hit.length) more.append(el("p", "tc-match", "Has " + hit.slice(0, 2).join(", ") + (hit.length > 2 ? " +" + (hit.length - 2) : "") + " from your wishlist"));
    const txt = el("div", "tv-text");
    txt.append(el("h3", null, sides.childElementCount ? "Ad text" : name + "’s ad"), adText(a.content));
    more.append(txt);
    const img = BB.safeUrl(a.image_url);
    if (img) {
      const l = el("a", "tc-imgl");
      l.href = img; l.target = "_blank"; l.rel = "noopener nofollow ugc"; l.title = "Open the picture";
      const i = el("img", "tc-img");
      i.alt = "Trade ad picture"; i.loading = "lazy"; i.src = img; i.referrerPolicy = "no-referrer"; i.onerror = () => l.remove();
      l.append(i);
      more.append(l);
    }
    const foot = el("div", "tv-foot");
    const who = el("a", "tr-who");
    who.href = "profile.html?id=" + encodeURIComponent(a.discord_id);
    who.dataset.name = BB.plain(a.discord_name || "") || "Trader";
    if (BB.openProfile && did) who.onclick = e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); close(true); BB.openProfile(did, { name: a.discord_name, avatar: a.discord_avatar }); };
    const av = el("img", "tr-av");
    av.alt = ""; av.src = BB.safeUrl(a.discord_avatar) || "img/flower.png";
    av.onerror = () => { av.onerror = null; av.src = "img/flower.png"; };
    const nm = el("span", "tr-names");
    nm.append(el("strong", null, name), el("span", null, when(a.created_at) + (a.expires_at && left(a.expires_at) ? " · " + left(a.expires_at) : "")));
    who.append(av, nm);
    /* accounts + Message: one row of game tiles, same height */
    const accs = el("div", "tv-accs");
    const tile = (kind, label, val, href, pic) => {
      const t = el(href ? "a" : "div", "gacc gacc-" + kind + (href ? "" : " off"));
      if (href) { t.href = href; if (/^https:/.test(href)) { t.target = "_blank"; t.rel = "noopener nofollow"; } }
      const i = el("img"); i.src = pic; i.alt = ""; i.width = i.height = 26;
      const tx = el("span", "gacc-t");
      tx.append(el("em", null, label), el("strong", null, val));
      t.append(i, tx);
      if (href) { const ar = el("span", "gacc-go"); ar.setAttribute("aria-hidden", "true"); ar.textContent = kind === "msg" ? "\u203a" : "\u2197"; t.append(ar); }
      return t;
    };
    accs.append(tile("discord", "Discord", a.discord_name || (did ? "User " + did.slice(-4) : "Unknown"), did ? "https://discord.com/users/" + did : null, "img/discord_stud_white.png"));
    const r = BB.safeUrl(a.roblox_url);
    accs.append(tile("roblox", "Roblox", a.roblox_name || (r ? "Profile" : "Not linked"), r, "img/rbx_stud.png"));
    if (did && !own) {
      const m = tile("msg", "Bloombot", "Message", "messages.html?to=" + encodeURIComponent(did), "img/envelope.png");
      m.title = "Message " + name + " on Bloombot";
      accs.append(m);
    }
    foot.append(who, accs);
    more.append(foot);

    box.append(head, sides, more);
    back.append(box);
    document.body.append(back);
    document.documentElement.classList.add("upop-lock");
    const key = e => { if (e.key === "Escape" && [...document.querySelectorAll(".wm-back")].pop() === back) close(); };
    function close(quick) {
      if (!back.isConnected) return;
      closeView = null;
      document.removeEventListener("keydown", key);
      if (!document.querySelector(".wm-back:not(.tv-back)")) document.documentElement.classList.remove("upop-lock");
      back.remove();
      if (!quick && opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true });
    }
    closeView = close;
    document.addEventListener("keydown", key);
    back.onclick = e => { if (e.target === back) close(); };
    goBack.onclick = () => close();
    goBack.focus({ preventScroll: true });
  }

  /* Units on your wishlist that an ad offers (its "have" side), cached per ad. */
  const offersCache = new Map();
  function wanted(a) {
    const favs = BB.favs.all();
    if (!favs.size || !BB.adSidesNow) return [];
    let have = offersCache.get(a.id + "|" + a.content);
    if (!have) {
      const s = BB.adSidesNow(a.content);
      if (!s) return [];
      have = s.have.map(r => r.item.name);
      offersCache.set(a.id + "|" + a.content, have);
    }
    return have.filter(n => favs.has(n));
  }
  function render() {
    const v = $("adq").value.trim().toLowerCase(), mine = $("mine").checked, now = Date.now();
    const wants = $("wants") && $("wants").checked;
    const list = ads.filter(a => (!a.expires_at || new Date(a.expires_at) > now) && (!mine || a.discord_id === me) &&
      (!wants || wanted(a).length) &&
      (!v || (a.content + " " + (a.discord_name || "") + " " + (a.roblox_name || "")).toLowerCase().includes(v)));
    const sort = $("adsort").value;
    if (sort === "old") list.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    else if (sort === "ending") list.sort((a, b) => new Date(a.expires_at || 8e15) - new Date(b.expires_at || 8e15));
    else list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    $("tlist").replaceChildren(...list.slice(0, shown).map(row));
    $("more").hidden = list.length <= shown;
    $("tnone").hidden = list.length > 0;
    $("tnone").textContent = mine ? "You have no live trade ads. Post one above!" : ads.length ? "No trade ad matches that." : "No trade ads right now.";
    $("count").textContent = list.length + " live";
    $("count").title = list.length + " live trade ad" + (list.length === 1 ? "" : "s");
    const nf = [!!v, mine, wants, sort !== "new"].filter(Boolean).length;
    const dot = document.querySelector(".tb-dot");
    dot.hidden = !nf;
    dot.textContent = nf || "";
    slots();
  }

  async function load() {
    const { data, error } = await BB.sb.from("trade_ads").select("*").order("created_at", { ascending: false }).limit(1000);
    if (error) {
      $("tnone").hidden = false;
      $("tnone").textContent = "Couldn't load trade ads. Try again in a minute.";
      return;
    }
    ads = data || [];
    waiting = [];
    pill();
    render();
    loadVerified();
    const open = new URLSearchParams(location.search).get("ad");
    if (open && !opened) { opened = true; const a = ads.find(x => String(x.id) === open); if (a) view(a); }
  }
  let opened = false;

  /* ── live: new ads wait behind a "3 new trade ads" button instead of moving the list under you ── */
  let live = null, liveOn = false, waiting = [];
  function pill() {
    let b = $("tnew");
    if (!b) {
      b = el("button", "live-pill");
      b.id = "tnew";
      b.type = "button";
      b.setAttribute("aria-live", "polite");   // screen readers hear "2 new trade ads"
      b.onclick = () => {
        ads = waiting.concat(ads);
        waiting = [];
        pill();
        render();
        $("tlist").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
      };
      $("tlist").before(b);
    }
    const n = waiting.length;
    b.hidden = !n;
    b.textContent = "";
    const ar = el("i", "live-ar"); ar.setAttribute("aria-hidden", "true"); ar.textContent = "↑";
    b.append(ar, document.createTextNode(n === 1 ? "1 new trade ad" : n + " new trade ads"));
    $("count").classList.toggle("is-live", liveOn);
    if (liveOn) $("count").title = "Live: new ads show up as they're posted";
  }
  function goLive() {
    if (live || !BB.sb.channel) return;
    const has = id => ads.some(x => x.id === id) || waiting.some(x => x.id === id);
    live = BB.sb.channel("trade-ads")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "trade_ads" }, ({ new: a }) => {
        if (!a || has(a.id)) return;
        if (a.discord_id === me) { ads.unshift(a); render(); return; }   // your own ad shows straight away
        waiting.unshift(a);
        pill();
        loadVerified();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "trade_ads" }, ({ new: a }) => {
        if (!a) return;
        const i = ads.findIndex(x => x.id === a.id);
        if (i >= 0) { ads[i] = a; render(); }
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "trade_ads" }, ({ old: o }) => {
        const id = o && o.id;
        if (id == null) return;
        const before = ads.length + waiting.length;
        ads = ads.filter(x => x.id !== id);
        waiting = waiting.filter(x => x.id !== id);
        if (ads.length + waiting.length !== before) { pill(); render(); }
      })
      .subscribe(st => {
        const was = liveOn;
        liveOn = st === "SUBSCRIBED";
        pill();
        if (liveOn && !was) load();   // catch anything posted while connecting
      });
  }

  /* ── posting ─────────────────────────────────────────────── */
  const MIN = 7, MAX = 200;
  /* What's wrong with the ad right now (null = ready to post). */
  function problem(t) {
    if (t.length > MAX) return ["bad", (t.length - MAX) + " character" + (t.length - MAX === 1 ? "" : "s") + " too long. Keep it to 200."];
    if (moneyText(t).some(x => MONEY.test(x) || PRICE.test(x) || MONEY_SPACED.test(x))) return ["bad", "No selling for Robux, money, gift cards, Nitro or crypto. Trade units for units."];
    if (AD_LINK.test(t.normalize("NFKC").replace(/[\u200b-\u200f\u2060-\u206f\ufeff\u00ad]/g, "").replace(/[。｡︒․]/g, "."))) return ["bad", "Links aren't allowed in trade ads."];
    if (!t.length) return ["", ""];
    if (t.length < MIN) return ["", "A little more: at least " + MIN + " characters."];
    return null;
  }
  function counter() {
    const t = $("adtext").value.trim(), n = t.length, p = problem(t);
    $("adcount").textContent = `${n}/${MAX}`;
    $("adcount").classList.toggle("bad", n > MAX);
    $("postbtn").disabled = busy || !!p;
    $("postbtn").classList.toggle("ready", !p);
    const h = $("adhint");
    h.className = "cz-hint" + (p ? (p[0] ? " " + p[0] : "") : " ok");
    h.textContent = p ? p[1] : "Looks good. Post it to every Bloombot server.";
    preview();
  }
  /* The preview is the real list row, so you see exactly what others will see. */
  let myRb = "";
  function preview() {
    const t = $("adtext").value.trim();
    $("adempty").hidden = !!t;
    $("adprevbody").hidden = !t;
    if (!t) { $("adprevbody").replaceChildren(); return; }
    const r = row({ id: "preview", discord_id: me, discord_name: $("mename").textContent, discord_avatar: $("meav").src, roblox_name: myRb, content: t, created_at: new Date().toISOString() });
    r.classList.add("preview");
    const v = r.querySelector(".tr-view"); if (v) v.remove();
    $("adprevbody").replaceChildren(r);
  }
  function status(kind, text) {
    const s = $("poststatus");
    s.hidden = !text;
    s.className = "post-status " + kind;
    s.textContent = text || "";
  }

  /* Composer: pick units for each side and the ad text writes itself. */
  const pick = { have: [], want: [], tags: new Set() };
  const qty = r => (r.bulk ? "bulk " : r.qty > 1 ? r.qty + "x " : "");
  function compose() {
    const side = (list, extra) => {
      const parts = list.map(r => qty(r) + r.item.name);
      let t = parts.length > 2 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts.join(" and ");
      if (extra) t += (t ? " + " : "") + extra;
      return t;
    };
    const haveExtra = pick.tags.has("have-big") ? "big add" : pick.tags.has("have-small") ? "small add" : pick.tags.has("have-add") ? "add" : "";
    let have = side(pick.have, haveExtra);
    const wantBits = [];
    if (pick.tags.has("want-overpay")) wantBits.push("overpay");
    let want = side(pick.want, pick.tags.has("want-add") ? "add" : "");
    if (!want && pick.tags.has("want-any")) want = "any";
    if (!want && (pick.tags.has("want-offers") || pick.have.length)) want = "offers";
    if (wantBits.length) want = want ? want + " (" + wantBits.join(", ") + ")" : wantBits.join(", ");
    let text = "";
    if (have && want) text = have + " for " + want;
    else if (have) text = "trading " + have;
    else if (pick.want.length) text = "LF " + want;
    $("adtext").value = text;
    counter();
  }
  /* Picked units as tiles: picture, name, amount stepper, bulk toggle. */
  const EMPTY = { have: "Search below to add the units you give.", want: "Leave empty to ask for offers." };
  function drawChips() {
    for (const [key, box, worth] of [["have", "hchips", "hworth"], ["want", "wchips", "wworth"]]) {
      const list = pick[key];
      let total = 0;
      for (const r of list) if (!r.bulk && r.item.est > 0) total += r.item.est * r.qty;
      $(worth).textContent = total > 0 ? "\u2248 " + BB.fmt(total) : "";
      if (!list.length) { $(box).replaceChildren(el("p", "cz-none", EMPTY[key])); continue; }
      $(box).replaceChildren(...list.map(r => {
        const c = el("div", "pchip" + (r.bulk ? " bulk" : "") + (r.fresh ? " fresh" : ""));
        c.style.setProperty("--rc", rcol(r.item));
        r.fresh = false;
        c.title = r.item.est > 0 ? r.item.name + " \u00b7 " + BB.fmt(r.item.est) + " each" : r.item.name;
        const x = el("button", "px", "\u00d7");
        x.type = "button";
        x.setAttribute("aria-label", "Remove " + r.item.name);
        x.onclick = () => { list.splice(list.indexOf(r), 1); drawChips(); compose(); };
        const pic = el("div", "pic");
        pic.append(BB.itemImg(r.item, "pimg"));
        if (r.bulk || r.qty > 1) pic.append(el("b", "pbadge", r.bulk ? "BULK" : "\u00d7" + r.qty));
        c.append(x, pic, el("span", "pname", r.item.name));
        const amt = el("div", "pamt");
        const minus = el("button", "pq", "\u2212"), plus = el("button", "pq", "+");
        minus.type = plus.type = "button";
        minus.setAttribute("aria-label", "One less");
        plus.setAttribute("aria-label", "One more");
        const n = el("input", "pnum");
        n.type = "number"; n.min = "1"; n.max = "999"; n.inputMode = "numeric";
        n.value = r.qty;
        n.setAttribute("aria-label", "Amount of " + r.item.name);
        n.disabled = minus.disabled = plus.disabled = !!r.bulk;
        const set = (v, redraw) => { r.qty = Math.max(1, Math.min(999, Math.round(v) || 1)); n.value = r.qty; if (redraw) drawChips(); compose(); };
        minus.onclick = () => set(r.qty - 1, true);
        plus.onclick = () => set(r.qty + 1, true);
        n.oninput = () => { if (n.value !== "") set(+n.value); };
        n.onchange = n.onblur = () => set(+n.value, true);
        amt.append(minus, n, plus);
        const bulk = el("button", "pbulk" + (r.bulk ? " on" : ""));
        bulk.type = "button";
        bulk.setAttribute("aria-pressed", r.bulk ? "true" : "false");
        const bi = el("img"); bi.src = "img/bulk.png"; bi.alt = "";
        bulk.append(bi, "Bulk");
        bulk.title = "Trading or wanting lots of this unit";
        bulk.onclick = () => { r.bulk = !r.bulk; drawChips(); compose(); };
        c.append(amt, bulk);
        return c;
      }));
    }
  }
  /* "Edit text": the ad writes itself, but you can open the box and change it. */
  function editText(open, focus) {
    $("adtext").hidden = !open;
    $("adedit").setAttribute("aria-expanded", open ? "true" : "false");
    $("adedit").textContent = open ? "Done" : "Edit text";
    $("adedit").classList.toggle("on", open);
    if (open && focus) {
      const t = $("adtext");
      t.focus({ preventScroll: true });
      t.setSelectionRange(t.value.length, t.value.length);
      t.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }
  $("adedit").onclick = () => editText($("adtext").hidden, true);
  $("adwrite").onclick = () => editText(true, true);
  /* Live ads at once by level: 1, 2 at level 5, 3 at level 10 (Rank.max_trade_ads in the bot). */
  const adsForLevel = lv => lv >= 10 ? 3 : lv >= 5 ? 2 : 1;
  async function loadLimit() {
    try {
      const { data: p } = await BB.sb.from("profiles").select("level, xp, roblox_name, roblox_verified").eq("discord_id", me).maybeSingle();
      if (p && p.roblox_name) { myRb = p.roblox_name; if (p.roblox_verified) verified.set(String(me), true); preview(); }
      const lv = p ? Number(p.level) || (p.xp != null ? BB.levelFromXp(p.xp).level : 1) : 1;
      maxAds = adsForLevel(lv);
    } catch (_) { maxAds = 1; }
    slots();
  }
  function slots() {
    const now = Date.now();
    const n = ads.filter(a => a.discord_id === me && (!a.expires_at || new Date(a.expires_at) > now)).length;
    const s = $("slots");
    s.querySelectorAll("i").forEach((d, i) => { d.hidden = i >= maxAds; d.classList.toggle("on", i < n); });
    s.querySelector("b").textContent = Math.min(n, maxAds) + "/" + maxAds + " live";
    s.classList.toggle("full", n >= maxAds);
    s.title = "You can have " + maxAds + " live trade ad" + (maxAds === 1 ? "" : "s") + " at once" +
      (maxAds < 3 ? " (" + (maxAds + 1) + " at level " + (maxAds === 1 ? 5 : 10) + ")" : "") + ". Posting more replaces your oldest.";
  }
  const norm = t => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  function find(q) {
    const k = norm(q);
    if (!k) return [];
    const starts = [], has = [];
    for (const it of units) { const n = norm(it.name); if (n.startsWith(k)) starts.push(it); else if (n.includes(k)) has.push(it); }
    return starts.concat(has).slice(0, 8);
  }
  function picker(key, inputId, listId) {
    const input = $(inputId), list = $(listId);
    let opts = [], idx = 0;
    const draw = () => {
      list.replaceChildren(...opts.map((it, i) => {
        const o = el("button", "sug" + (i === idx ? " on" : ""));
        o.type = "button";
        o.append(BB.itemImg(it, "sug-img"), el("span", null, it.name), el("em", null, it.est > 0 ? BB.fmt(it.est) : ""));
        o.onmousedown = e => { e.preventDefault(); choose(it); };
        return o;
      }));
      list.hidden = !opts.length;
      BB.fitSugs(list);
    };
    const choose = it => {
      const have = pick[key].find(r => r.item.name === it.name);
      if (have) have.qty = Math.min(999, have.qty + 1);
      else if (pick[key].length < 15) pick[key].push({ item: it, qty: 1, bulk: false, fresh: true });
      else BB.toast("Keep it to 15 per side.", "info", { title: "That\u2019s a lot of units" });
      if (key === "want") { pick.tags.delete("want-offers"); pick.tags.delete("want-any"); syncTags(); }
      input.value = ""; opts = []; draw(); drawChips(); compose(); input.focus();
    };
    input.oninput = () => { opts = find(input.value); idx = 0; draw(); };
    input.onkeydown = e => {
      if (e.key === "ArrowDown") { idx = Math.min(idx + 1, opts.length - 1); draw(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { idx = Math.max(idx - 1, 0); draw(); e.preventDefault(); }
      else if (e.key === "Enter") { e.preventDefault(); if (opts[idx]) choose(opts[idx]); }
      else if (e.key === "Escape") { opts = []; draw(); }
    };
    input.onblur = () => setTimeout(() => { opts = []; draw(); }, 120);
  }
  function syncTags() { document.querySelectorAll(".tagb").forEach(b => b.classList.toggle("on", pick.tags.has(b.dataset.tag))); }
  document.querySelectorAll(".tagb").forEach(b => b.onclick = () => {
    const t = b.dataset.tag;
    const on = !pick.tags.has(t);
    if (b.dataset.group) document.querySelectorAll(`.tagb[data-group="${b.dataset.group}"]`).forEach(x => pick.tags.delete(x.dataset.tag));
    if (on) pick.tags.add(t); else pick.tags.delete(t);
    if ((t === "want-offers" || t === "want-any") && on) pick.want = [];
    syncTags(); drawChips(); compose();
  });
  /* trades.html#post&have=Witchleaf*2&want=Corn fills the composer (from the calculator). */
  function prefill(values) {
    const p = new URLSearchParams(location.hash.slice(1));
    if (!p.has("have") && !p.has("want")) return;
    const by = new Map(values.map(v => [v.name, v]));
    for (const key of ["have", "want"]) for (const part of (p.get(key) || "").split(",").filter(Boolean)) {
      const [name, q] = part.split("*");
      const it = by.get(name);
      if (it && pick[key].length < 15) pick[key].push({ item: it, qty: Math.max(1, Math.min(999, parseInt(q) || 1)), bulk: false });
    }
    drawChips();
    compose();
    history.replaceState(null, "", location.pathname + "#post");
  }
  function clearComposer() {
    pick.have = []; pick.want = []; pick.tags.clear();
    syncTags(); drawChips();
    $("adtext").value = "";
    editText(false);
    counter();
  }

  // Same no-money rule as the bot (bot/trade_ads.py find_money_trade), which checks again.
  const MONEY = /(?<![a-z0-9])(?:r[o0]bux|robuxs|robucks|robuks?|robx|rbux|rbucks|rbx|r\$|bobux|robeux|usd|eur|gbp|cad|aud|dollars?|dollas?|dollaz|euros?|bucks|quid|cents?|pounds?|v[\s_-]*bucks?|donos?|donations?|donate|money(?![\s_-]*trees?)|cash|irl[\s_-]*money|real[\s_-]*money|pay[\s_-]*pal|cash[\s_-]*app|venmo|zelle|revolut|stripe|gift[\s_-]*cards?|giftcards?|g[\s_-]*cards?|amazon[\s_-]*cards?|steam[\s_-]*cards?|nitro|crypto|bitcoin|btc|eth|ethereum|ltc|litecoin|usdt|sol)(?![a-z0-9])/i;
  const PRICE = /[$€£¥₹₽₿₩₱₺₦₴₫₪¢]\s*\d|\d\s*[$€£¥₹₽₿₩₱₺₦₴₫₪¢]/;
  /* Spelled-out and look-alike tricks (r o b u x, p@ypal, ＄5): read a cleaned copy too. */
  const MONEY_SPACED = /(?<![a-z0-9])(?:r[\W_]+o[\W_]+b[\W_]+u[\W_]+x|p[\W_]+a[\W_]+y[\W_]+p[\W_]+a[\W_]+l|c[\W_]+a[\W_]+s[\W_]+h|n[\W_]+i[\W_]+t[\W_]+r[\W_]+o)(?![a-z0-9])/i;
  const moneyText = t => { const n = t.normalize("NFKC").replace(/[\u200b-\u200f\u2060-\u206f\ufeff\u00ad]/g, "");
    return [n, n.replace(/@/g, "a").replace(/0/g, "o").replace(/\$/g, "s")]; };
  /* Same link rule as the bot (bot/moderation.py find_link) for the common tricks. */
  const AD_LINK = /[a-z][a-z0-9+.-]*:\s*\/\s*\/|(?<![a-z0-9])www\s*\.|(?<![a-z0-9])(?:discord|dsc|disc)\s*\.?\s*gg\s*\/|[a-z0-9-]\.(?:com|net|org|gg|io|xyz|ru|ly|tk|me|co|app|link|gift|site|shop|live|top|click)(?![a-z0-9_])|[a-z0-9-]\s*(?:\(\s*dot\s*\)|\[\s*dot\s*\]|\s+\.\s*)(?:com|net|org|gg|xyz|ru|io|co|me|app)(?![a-z0-9_])/i;

  let busy = false;
  async function post(e) {
    if (e) e.preventDefault();
    const content = $("adtext").value.trim();
    if (busy) return;
    if (problem(content)) { counter(); $("adhint").classList.add("shake"); setTimeout(() => $("adhint").classList.remove("shake"), 400); return; }
    if (!BB.sb || !BB.session) { status("bad", "You're logged out. Log in again and retry."); return; }
    if (!BB.requireDiscord()) { status("bad", "Connect Discord to post trade ads."); return; }
    busy = true;
    counter();
    status("wait", "Sending your trade ad to Bloombot…");
    const tt = BB.toast("Sending it to Bloombot…", "wait", { title: "Posting your trade ad" });
    let data, error;
    try {
      ({ data, error } = await BB.sb.from("ad_submissions").insert({ content }).select("id").single());
    } catch (err) {
      error = { message: (err && err.message) || "network error" };
    }
    if (error) {
      busy = false;
      const why = /row-level security|violates/i.test(error.message)
        ? "You already have a trade ad waiting. Give it a few seconds."
        : /JWT|token|auth/i.test(error.message) ? "Your login expired. Log out and in again, then retry."
        : "Couldn't send it: " + error.message;
      status("bad", why);
      tt.update(why, "bad", { title: "Trade ad not posted" });
      counter();
      return;
    }
    const started = Date.now();
    const done = (kind, text) => { busy = false; status(kind, text); counter(); };
    const poll = async () => {
      let row = null;
      try { ({ data: row } = await BB.sb.from("ad_submissions").select("status,reason,servers").eq("id", data.id).single()); } catch (err) { /* retry */ }
      if (row && row.status === "posted") {
        clearComposer();
        done("ok", row.reason || `Posted to ${row.servers} server${row.servers === 1 ? "" : "s"}! It's on the board below.`);
        tt.update(`It's live in ${row.servers} server${row.servers === 1 ? "" : "s"} and on the board.`, "ok", { title: "Trade ad posted!" });
        load();
        return;
      }
      if (row && row.status === "rejected") { done("bad", row.reason || "Bloombot couldn't post that trade ad."); tt.update(row.reason || "Bloombot couldn't post that trade ad.", "bad", { title: "Trade ad not posted" }); return; }
      if (Date.now() - started > 90000) {
        done("wait", "Bloombot hasn't picked it up yet. If the bot is offline it will post when it's back.");
        tt.update("Bloombot seems busy or offline. It will post your ad when it's back.", "info", { title: "Still waiting" });
        return;
      }
      status("wait", row && row.status === "processing" ? "Posting to every server…" : "Waiting for Bloombot…");
      if (row && row.status === "processing" && tt.text !== "Posting to every server…") tt.update("Posting to every server…", "wait", { title: "Posting your trade ad" });
      setTimeout(poll, 2500);
    };
    setTimeout(poll, 1500);
  }

  function show(session) {
    $("loading").hidden = true;
    document.documentElement.setAttribute("data-auth", session ? "in" : "out");
    if (BB.loginError) { $("loginerr").hidden = false; $("loginerr").textContent = "Login failed: " + BB.loginError; }
    if (!session) {
      $("login").hidden = false; $("board").hidden = true;
      clearInterval(timer);
      stale = false;
      return;
    }
    const u = BB.user(session);
    if (me === u.id && timer) return; // same login fired twice
    me = u.id;
    $("meav").src = u.avatar;
    $("mename").textContent = u.name;
    $("login").hidden = true; $("board").hidden = false;
    if (new URLSearchParams(location.search).get("mine")) $("mine").checked = true;
    /* trades.html?q=Grim Gardener: open with that search, e.g. from a unit's page */
    const q0 = (new URLSearchParams(location.search).get("q") || "").slice(0, 60);
    if (q0) $("adq").value = q0;
    if (location.hash.startsWith("#post")) setTimeout(() => { $("post").scrollIntoView({ block: "center" }); $("hq").focus(); }, 50);
    Promise.all([BB.loadValues(), BB.extraUnits()]).then(([v, x]) => { prepUnits(BB.withExtras(v, x)); render(); preview(); prefill(v); }).catch(() => {});
    load();
    loadLimit();
    try { goLive(); } catch (e) { /* live updates are optional */ }
    clearInterval(timer);
    /* Without live updates, reload every minute; with them, every 2 minutes as a safety net
       (Realtime reports "connected" even before sql/live-trade-ads.sql has been run). */
    let ticks = 0;
    /* A hidden tab skips the reload and catches up as soon as it's looked at again. */
    stale = false;
    timer = setInterval(() => {
      if (!liveOn || ++ticks % 2 === 0) { if (document.hidden) stale = true; else load(); }
    }, 60000);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && stale) { stale = false; load(); } });

  const reset = () => { shown = PAGE; render(); };
  function filters(open) {
    $("tfilters").hidden = !open;
    $("tfilter").setAttribute("aria-expanded", String(open));
    $("tfilter").classList.toggle("on", open);
  }
  $("tfilter").onclick = () => { const open = $("tfilters").hidden; filters(open); if (open) $("adq").focus({ preventScroll: true }); };
  { const p = new URLSearchParams(location.search); if (p.get("q") || p.get("mine")) filters(true); }
  $("trefresh").onclick = async () => {
    const b = $("trefresh");
    if (b.disabled) return;
    b.disabled = true;
    b.classList.add("spin");
    await Promise.all([load(), new Promise(r => setTimeout(r, 500))]);
    b.disabled = false;
    b.classList.remove("spin");
  };
  $("adq").oninput = reset;
  $("mine").onchange = reset;
  if ($("wants")) $("wants").onchange = () => {
    if ($("wants").checked && !BB.favs.all().size) BB.toast("Add units to your wishlist on the values page or a unit's page first.", "info", { title: "Your wishlist is empty" });
    reset();
  };
  /* matches need the value list (to read ads) and your wishlist */
  if (BB.offerLoad) BB.offerLoad().then(() => { if (ads.length) render(); preview(); }).catch(() => {});
  document.addEventListener("bb:favs", () => { if (ads.length) render(); });
  $("adsort").onchange = reset;
  $("more").onclick = () => { shown += PAGE; render(); };
  document.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { $("adq").value = b.dataset.q; reset(); });
  $("adtext").oninput = counter;
  $("adtext").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); post(); } };
  $("postform").onsubmit = post;
  $("adclear").onclick = () => { clearComposer(); status("", ""); };
  picker("have", "hq", "hsug");
  picker("want", "wq", "wsug");
  drawChips();
  counter();
  BB.onAuth(show);
})();

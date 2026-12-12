/* Shared site code: Discord + Google login (Supabase), the profile menu, the phone menu,
   value loading and small helpers. Pages read window.BB. */
(() => {
  // Public project URL and publishable key: reads are limited by row level security.
  const C = { url: "https://rkzgsndfzzgezoltddvx.supabase.co", key: "sb_publishable_CfTjHiYYCGqLZMlgpiKN-Q_m7JNITb5" };
  // Google OAuth web client ID (public, not a secret). Empty hides the Google button.
  const GOOGLE_CLIENT_ID = "176922833460-baahbdu5amjao5etlos65cc056enai8l.apps.googleusercontent.com";
  const listeners = [];
  const BB = window.BB = {
    sb: null, session: null, ready: false,
    onAuth(fn) { listeners.push(fn); if (BB.ready) fn(BB.session); },
  };
  /* Match my banner: the last colours, straight away, so the page doesn't flash the default first */
  try {
    const k = localStorage.getItem("bb_bantheme") === "1" && localStorage.getItem("bb_bantheme_k");
    if (k && /^[a-z]+$/.test(k)) document.documentElement.dataset.bt = k;
  } catch (e) { /* storage blocked: no theme */ }

  /* ── helpers ─────────────────────────────────────────────── */
  BB.el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  BB.safeUrl = u => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
  /* Discord user ids only: keeps odd ?id= values out of profile links. */
  BB.isId = id => typeof id === "string" && /^[0-9]{15,22}$/.test(id);
  const hostOf = u => {
    try { return new URL(/^https?:\/\//i.test(u) ? u : "https://" + u).hostname.replace(/^www\./, "").toLowerCase(); }
    catch (e) { return ""; }
  };
  /* Link text that looks like a web address (e.g. "roblox.com/free") */
  const looksLikeUrl = t => /^\s*(?:https?:\/\/|www\.)\S|^\s*[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:[/:?#]\S*)?\s*$/i.test(t);
  /* Open a suggestion list upward when there is no room below it, and cap its height to the screen. */
  BB.fitSugs = list => {
    list.classList.remove("up");
    list.style.maxHeight = "";
    if (list.hidden) return;
    const box = list.parentElement.getBoundingClientRect(), h = list.scrollHeight;
    const below = innerHeight - box.bottom - 12, above = box.top - 12;
    const up = h > below && above > below;
    list.classList.toggle("up", up);
    list.style.maxHeight = Math.max(140, Math.min(340, up ? above : below)) + "px";
  };
  BB.fmt = n => {
    if (n == null || isNaN(n)) return "–";
    const a = Math.abs(n);
    const trim = x => (Math.round(x * 100) / 100).toString();
    if (a >= 1e6) return trim(n / 1e6) + "m";
    if (a >= 1e3) return trim(n / 1e3) + "k";
    return trim(n);
  };
  BB.parseValue = t => {
    const m = String(t || "").trim().toLowerCase().replace(/,/g, "").match(/^(\d+(?:\.\d+)?)\s*([km]?)\+?$/);
    if (!m) return null;
    return parseFloat(m[1]) * (m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : 1);
  };
  BB.ago = t => {
    const s = (Date.now() - new Date(t)) / 1000;
    if (!(s >= 0)) return "";
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    return Math.floor(s / 86400) + "d ago";
  };
  /* Discord-style formatting, built as DOM nodes (never innerHTML):
     # ## ### headings, -# small text, > quotes, - lists, **bold**, *italic*, __underline__,
     ~~strike~~, `code`, ||spoilers||, [links](https://…) and custom emojis <:name:id>. */
  const INLINE = /<(a?):(\w{2,32}):(\d{5,25})>|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\|\|(.+?)\|\||`([^`]+)`|(?<![\w*])\*(?!\s)([^*]+?)\*(?![\w*])|(?<![\w])_(?!\s)([^_]+?)_(?![\w])|<(@[!&]?|#)(\d{5,25})>|\[([^\]\n]{1,100})\]\((https:\/\/[^)\s]+)\)|(https:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g;
  BB.emoji = (id, name, animated, cls = "demoji") => {
    const img = BB.el("img", cls);
    img.alt = ":" + name + ":";
    img.title = name;
    img.loading = "lazy";
    img.src = `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}?size=48`;
    img.onerror = () => img.remove();
    return img;
  };
  function inline(parent, text, onText, depth = 0) {
    const plain = s => s && (onText ? onText(parent, s) : parent.append(s));
    if (depth > 4) return plain(text);
    let last = 0, m;
    INLINE.lastIndex = 0;
    const re = new RegExp(INLINE.source, "g");
    while ((m = re.exec(text))) {
      plain(text.slice(last, m.index));
      last = re.lastIndex;
      const wrap = (tag, cls, inner) => { const n = BB.el(tag, cls); inline(n, inner, onText, depth + 1); parent.append(n); };
      if (m[3]) parent.append(BB.emoji(m[3], m[2], m[1] === "a"));
      else if (m[4] != null) wrap("strong", null, m[4]);
      else if (m[5] != null) wrap("u", null, m[5]);
      else if (m[6] != null) wrap("s", null, m[6]);
      else if (m[7] != null) {
        const sp = BB.el("span", "spoiler");
        sp.tabIndex = 0;
        sp.title = "Spoiler: click to show";
        sp.onclick = sp.onkeydown = () => sp.classList.add("open");
        inline(sp, m[7], onText, depth + 1);
        parent.append(sp);
      }
      else if (m[8] != null) parent.append(BB.el("code", null, m[8]));
      else if (m[9] != null) wrap("em", null, m[9]);
      else if (m[10] != null) wrap("em", null, m[10]);
      else if (m[11]) parent.append(BB.el("span", "mention", m[11] === "#" ? "#channel" : m[11] === "@&" ? "@role" : "@user"));
      else {
        const href = BB.safeUrl(m[14] || m[15]);
        const a = BB.el("a", null);
        a.href = href; a.target = "_blank"; a.rel = "noopener nofollow ugc";
        a.title = href;
        /* A link whose text is a different web address is a trick: show where it really goes. */
        a.textContent = m[13] && looksLikeUrl(m[13]) && hostOf(m[13]) !== hostOf(href) ? href : (m[13] || m[15]);
        parent.append(a);
      }
    }
    plain(text.slice(last));
  }
  BB.mdInline = (parent, text, onText) => inline(parent, String(text || ""), onText);
  BB.md = (text, opts = {}) => {
    const root = BB.el("div", "md" + (opts.cls ? " " + opts.cls : ""));
    const lines = String(text || "").replace(/\r/g, "").split("\n");
    let box = root, quoting = false, rest = false, list = null, para = null;
    const fill = (node, s) => inline(node, s, opts.onText);
    for (let raw of lines) {
      let line = raw, quoted = rest;
      if (!rest && /^>>> /.test(line)) { rest = quoted = true; line = line.slice(4); }
      else if (!rest && /^> /.test(line)) { quoted = true; line = line.slice(2); }
      else if (!rest && line === ">") { quoted = true; line = ""; }
      if (quoted !== quoting) {
        list = para = null;
        if (quoted) { box = BB.el("blockquote"); root.append(box); } else box = root;
        quoting = quoted;
      }
      let h;
      if (!line.trim()) { list = para = null; continue; }
      if ((h = line.match(/^(#{1,3}) (.+)$/))) {
        list = para = null;
        const n = BB.el("div", "md-h md-h" + h[1].length);
        n.setAttribute("role", "heading");
        n.setAttribute("aria-level", String(3 + h[1].length));
        fill(n, h[2]);
        box.append(n);
      } else if ((h = line.match(/^-# (.+)$/))) {
        list = para = null;
        const n = BB.el("div", "md-sub");
        fill(n, h[1]);
        box.append(n);
      } else if ((h = line.match(/^(\s*)[-*•] (.+)$/))) {
        para = null;
        if (!list) { list = BB.el("ul"); box.append(list); }
        const li = BB.el("li", h[1].length >= 2 ? "sub" : null);
        fill(li, h[2]);
        list.append(li);
      } else if ((h = line.match(/^\s*(\d{1,3})[.)] (.+)$/))) {
        para = null;
        if (!list || list.tagName !== "OL") { list = BB.el("ol"); list.start = +h[1]; box.append(list); }
        const li = BB.el("li");
        fill(li, h[2]);
        list.append(li);
      } else {
        list = null;
        if (para) para.append(BB.el("br")); else { para = BB.el("p"); box.append(para); }
        fill(para, line);
      }
    }
    return root;
  };
  /* Trade ad words as the bot's block emojis (bot/ad_text.py): LF / NLF, "looking for",
     add / big add / tiny add, offers, any, bulk and amounts ("3x", "x2", "2+").
     Use as an onText handler: BB.md(text, { onText: BB.adWords }). `next` gets the plain text left over. */
  const ADD_SIZE = { tiny: "tiny_add", small: "tiny_add", smol: "tiny_add", lil: "tiny_add", little: "tiny_add", big: "big_add", huge: "big_add", large: "big_add", good: "big_add", medium: "add", med: "add" };
  const NOT_ADD = "(?!\\s+(?:me|my|him|her|them|us|on|in)\\b)";
  const AD_WORDS = new RegExp([
    "\\b(nlf|lf)\\b:?",
    "\\b((?:not\\s+)?looking\\s+for)\\b",
    "\\b(?:an?\\s+)?(" + Object.keys(ADD_SIZE).join("|") + ")\\s+adds?\\b" + NOT_ADD,
    "(?<=(?:^|[+,&(]|\\band|\\badn|\\bw\\/|\\bwith|\\bfor|\\bplus)\\s*(?:an?\\s+)?)(adds?)\\b" + NOT_ADD,
    "\\b(any\\s+(?:good\\s+)?offers?)\\b",
    "(?<!\\b(?:i|we|to|you|u|will|can|ill|i'll|could|would)\\s+)\\b(offers?|o\\/c)(?![\\w/])",
    "\\b(any)\\b(?!\\s*[a-z])",
    "\\b(bulk)\\b(?=\\s*[a-z<])",
    "(?<![\\w.,$])(\\d{1,2})(\\+|\\s?[x×])(?![a-z\\d])",
    "(?<![a-z\\d])[x×]\\s?(\\d{1,2})\\b",
  ].join("|"), "gi");
  const ADW = { lf: "LF", nlf: "NLF", add: "Add", big_add: "Big add", tiny_add: "Small add", offer: "Offers", any: "Any", bulk: "Bulk" };
  const wordImg = (key, label) => {
    const i = BB.el("img", "adw");
    i.src = /^(?:num|qty)_/.test(key) ? "img/q/" + key + ".webp" : "img/" + key + ".png";
    i.alt = label; i.title = label; i.loading = "lazy"; i.draggable = false;
    return i;
  };
  const amountImgs = (n, sign) => {
    const d = String(n), out = [...d.slice(0, -1)].map(c => wordImg("num_" + c, c));
    out.push(wordImg("qty_" + d.slice(-1) + (sign === "+" ? "_plus" : "x"), d + (sign === "+" ? "+" : "x")));
    return out;
  };
  BB.adWords = (parent, text, next) => {
    const plain = s => s && (next ? next(parent, s) : parent.append(s));
    const re = new RegExp(AD_WORDS.source, "gi");
    let last = 0, m;
    while ((m = re.exec(text))) {
      const add = [];
      if (m[1]) add.push(wordImg(m[1].toLowerCase(), m[1].toUpperCase() === "NLF" ? "Not looking for" : "Looking for"));
      else if (m[2]) { const nl = /^not/i.test(m[2]); add.push(wordImg(nl ? "nlf" : "lf", ADW[nl ? "nlf" : "lf"]), " " + m[2]); }
      else if (m[3]) add.push(wordImg(ADD_SIZE[m[3].toLowerCase()], ADW[ADD_SIZE[m[3].toLowerCase()]]));
      else if (m[4]) add.push(wordImg("add", ADW.add));
      else if (m[5]) add.push(wordImg("any", ADW.any), wordImg("offer", ADW.offer));
      else if (m[6]) add.push(wordImg("offer", ADW.offer));
      else if (m[7]) add.push(wordImg("any", ADW.any));
      else if (m[8]) add.push(wordImg("bulk", ADW.bulk));
      else if (m[9]) add.push(...amountImgs(+m[9], m[10].trim()));
      else if (m[11]) add.push(...amountImgs(+m[11], "x"));
      if (!add.length) continue;
      plain(text.slice(last, m.index));
      const w = BB.el("span", "adws");
      w.append(...add);
      parent.append(w);
      last = re.lastIndex;
    }
    plain(text.slice(last));
  };
  /* The same text with the formatting taken out, for titles, previews and search. */
  BB.plain = text => String(text || "")
    .replace(/<a?:(\w+):\d+>/g, "").replace(/<(@[!&]?|#)\d+>/g, "")
    .replace(/^(?:>>> |> |-# |#{1,3} |\s*[-*•] )/gm, "")
    .replace(/\*\*|__|~~|\|\||`/g, "").replace(/(^|[^\w])[*_](?=\S)|(?<=\S)[*_](?=[^\w]|$)/g, "$1")
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, "$1").replace(/[ \t]+/g, " ").trim();

  /* Notification popups. BB.toast(text, kind, opts) shows one and returns a handle:
     t.update(text, kind, opts) changes it in place (handy for "Saving…" -> "Saved"),
     t.close() hides it. Kinds: ok, bad, info, wait (spinner, stays until updated).
     opts: { title, time (ms, 0 = stay), action: { label, run } }. */
  const T_ICONS = {
    ok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bad: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v6.5M12 17.2v.1" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v6M12 7v.1" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
    wait: '<svg viewBox="0 0 24 24" aria-hidden="true" class="spin"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="34 60"/></svg>',
  };
  const T_TITLES = { ok: "Done", bad: "Something went wrong", info: "Heads up", wait: "Working on it" };
  const T_TIME = { ok: 3400, bad: 6500, info: 4200, wait: 0 };
  const T_MAX = 3;
  /* Is this login a site owner at all (menu link, Owner rank)? am_site_owner from
     sql/admin-security.sql ignores two-step verification, which only owner actions need;
     before that SQL is run, is_site_owner answers. Every owner action is still checked
     by Supabase itself. */
  BB.ownerCheck = () => BB.sb.rpc("am_site_owner").then(({ data, error }) => (error ? BB.sb.rpc("is_site_owner").then((r) => r.data) : data));
  BB.toast = (text, kind = "ok", opts = {}) => {
    if (!T_ICONS[kind]) kind = "ok";
    let box = document.getElementById("toasts");
    if (!box) { box = BB.el("div", "toasts"); box.id = "toasts"; document.body.append(box); }
    /* The same message twice in a row: bump a counter instead of stacking copies. */
    const same = [...box.children].find(x => x._h && !x._gone && x._h.text === text && x._h.kind === kind);
    if (same) { same._h.bump(); return same._h; }

    const t = BB.el("div", "toast");
    const ic = BB.el("span", "t-ic");
    const body = BB.el("div", "t-body");
    const head = BB.el("strong", "t-title");
    const msg = BB.el("span", "t-msg");
    const count = BB.el("span", "t-count");
    const act = BB.el("button", "t-act");
    act.type = "button";
    const x = BB.el("button", "t-x", "×");
    x.type = "button";
    x.setAttribute("aria-label", "Dismiss");
    const bar = BB.el("i", "t-bar");
    body.append(head, msg);
    t.append(ic, body, count, act, x, bar);

    let timer = null, left = 0, started = 0, n = 1;
    const h = { text, kind };
    const stop = () => { clearTimeout(timer); timer = null; };
    const run = () => {
      stop();
      if (!left) return;
      started = Date.now();
      timer = setTimeout(h.close, left);
    };
    h.close = () => {
      if (t._gone) return;
      t._gone = true; stop();
      t.classList.add("out");
      setTimeout(() => t.remove(), 260);
    };
    h.update = (newText, newKind = h.kind, o = {}) => {
      if (!T_ICONS[newKind]) newKind = "ok";
      h.text = newText; h.kind = newKind; h.o = o;
      t.className = "toast " + newKind + (t._gone ? " out" : "");
      t.setAttribute("role", newKind === "bad" ? "alert" : "status");
      ic.innerHTML = T_ICONS[newKind];
      head.textContent = o.title || T_TITLES[newKind];
      msg.textContent = newText || "";
      msg.hidden = !newText;
      act.hidden = !o.action;
      if (o.action) { act.textContent = o.action.label; act.onclick = () => { h.close(); o.action.run(); }; }
      left = o.time != null ? o.time : T_TIME[newKind];
      bar.hidden = !left;
      if (left) { bar.style.animation = "none"; void bar.offsetWidth; bar.style.animation = ""; bar.style.animationDuration = left + "ms"; }
      if (h.kind !== "wait" && t.isConnected) { t.classList.remove("flash"); void t.offsetWidth; t.classList.add("flash"); }
      run();
      return h;
    };
    h.bump = () => {
      n += 1; count.textContent = "×" + n; count.classList.remove("bump"); void count.offsetWidth; count.classList.add("bump");
      left = h.o.time != null ? h.o.time : T_TIME[h.kind];
      if (left) { bar.style.animation = "none"; void bar.offsetWidth; bar.style.animation = ""; bar.style.animationDuration = left + "ms"; }
      run();
    };
    t._h = h;
    x.onclick = h.close;
    /* Hover or touch pauses the timer, so there's time to read it. */
    const pause = () => { if (!timer) return; stop(); left = Math.max(800, left - (Date.now() - started)); t.classList.add("paused"); };
    const resume = () => { if (t._gone || !left || timer) return; t.classList.remove("paused"); run(); };
    t.addEventListener("mouseenter", pause);
    t.addEventListener("mouseleave", resume);
    /* Swipe it away on phones. */
    let sx = null;
    t.addEventListener("touchstart", e => { sx = e.touches[0].clientX; pause(); }, { passive: true });
    t.addEventListener("touchmove", e => { if (sx == null) return; const dx = e.touches[0].clientX - sx; t.style.transform = `translateX(${dx}px)`; t.style.opacity = String(Math.max(0, 1 - Math.abs(dx) / 220)); }, { passive: true });
    t.addEventListener("touchend", e => {
      const dx = sx == null ? 0 : e.changedTouches[0].clientX - sx; sx = null;
      if (Math.abs(dx) > 80) { t.classList.add(dx > 0 ? "swiped-r" : "swiped-l"); h.close(); return; }
      t.style.transform = ""; t.style.opacity = ""; resume();
    });

    h.update(text, kind, opts);
    box.append(t);
    const live = [...box.children].filter(c => !c._gone);
    if (live.length > T_MAX) live.slice(0, live.length - T_MAX).forEach(c => c._h.close());
    return h;
  };
  /* Copy text: clipboard API, then the old select-and-copy way, then show it to copy by hand. */
  BB.copy = async (text, done = "Copied!") => {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); BB.toast("", "ok", { title: done }); return true; }
    } catch (e) { /* fall through */ }
    const ta = BB.el("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    ta.remove();
    if (ok) { BB.toast("", "ok", { title: done }); return true; }
    window.prompt("Copy this:", text);
    return false;
  };
  /* Share a link: the phone's share sheet when there is one, otherwise copy it. */
  BB.share = async (url, title, done = "Link copied") => {
    if (navigator.share && matchMedia("(pointer:coarse)").matches) {
      try { await navigator.share({ title, url }); return; } catch (e) { if (e && e.name === "AbortError") return; }
    }
    return BB.copy(url, done);
  };

  /* Icon-only "Copy link" button for the top-right corner of a card. Flips to a check once copied. */
  const LINK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></svg>';
  const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  BB.copyLinkBtn = (url, title, done) => {
    const b = BB.el("button", "card-link");
    b.type = "button";
    b.title = "Copy link";
    b.setAttribute("aria-label", "Copy link");
    b.innerHTML = LINK_SVG;
    let t = null;
    b.onclick = async () => {
      await BB.share(typeof url === "function" ? url() : url, title, done);
      b.classList.add("done");
      b.innerHTML = CHECK_SVG;
      clearTimeout(t);
      t = setTimeout(() => { b.classList.remove("done"); b.innerHTML = LINK_SVG; }, 1600);
    };
    return b;
  };

  /* Wishlist: the same list as /wishlist in Discord when you're logged in (wl_get / wl_set,
     sql/wishlist.sql; the bot keeps both in step). Logged out it lives in this browser, and
     those stars move into your account the first time you log in. Pages listen for "bb:favs". */
  const FKEY = "bb_watch", WMAX = 20;
  const local = {
    get() { try { return new Set(JSON.parse(localStorage.getItem(FKEY) || "[]")); } catch (e) { return new Set(); } },
    set(f) { try { localStorage.setItem(FKEY, JSON.stringify([...f].slice(-100))); } catch (e) { /* blocked */ } },
  };
  let wish = null;                // Set once the account's wishlist is loaded
  const favsChanged = () => document.dispatchEvent(new CustomEvent("bb:favs"));
  BB.favs = {
    max: WMAX,
    get synced() { return !!wish; },
    all() { return new Set(wish || local.get()); },
    has(name) { return (wish || local.get()).has(name); },
    /* Returns the new state, or null when it couldn't change (wishlist full). */
    toggle(name) {
      if (!wish) {
        const f = local.get(), on = !f.has(name);
        if (on) f.add(name); else f.delete(name);
        local.set(f);
        favsChanged();
        return on;
      }
      const on = !wish.has(name);
      if (on && wish.size >= WMAX) { BB.toast("Your wishlist is full (" + WMAX + " units). Take one off first.", "info", { title: "Wishlist full" }); return null; }
      if (on) wish.add(name); else wish.delete(name);
      favsChanged();
      BB.sb.rpc("wl_set", { p_name: name, p_on: on }).then(({ error }) => {
        if (!error) return;
        if (on) wish.delete(name); else wish.add(name);
        favsChanged();
        BB.toast(/wl:full/.test(error.message) ? "Your wishlist is full." : /wl:profile/.test(error.message) ? "Create your Bloombot account first." : "Couldn't save your wishlist. Try again.", "bad");
      });
      return on;
    },
  };
  async function loadWishlist(s) {
    const u = s && BB.user(s);
    if (!u || !u.id) { if (wish) { wish = null; favsChanged(); } return; }
    let data, error;
    try { ({ data, error } = await BB.sb.rpc("wl_get")); } catch (e) { return; }
    if (error || !data) return;               // not set up yet: keep the browser list
    wish = new Set(data.items || []);
    const moving = [...local.get()].filter(n => !wish.has(n)).slice(0, Math.max(0, WMAX - wish.size));
    for (const n of moving) {
      const r = await BB.sb.rpc("wl_set", { p_name: n, p_on: true });
      if (!r.error) wish.add(n);
    }
    if (moving.length) local.set(new Set());
    favsChanged();
  }

  /* An item's picture: the bot's emoji, then the value list's picture, then the flower. */
  /* Address of a unit's own page: "Grim Gardener" -> "units/grim-gardener". scripts/build-dist.mjs uses the same rule. */
  BB.unitSlug = name => String(name || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  BB.unitUrl = name => "units/" + BB.unitSlug(name);
  BB.itemImg = (item, cls) => {
    const img = BB.el("img", cls);
    img.alt = "";
    img.loading = "lazy";
    const srcs = [BB.safeUrl(item.icon_url), BB.safeUrl(item.image_url), "img/flower.png"].filter(Boolean);
    let i = 0;
    img.src = srcs[0];
    img.onerror = () => { if (++i < srcs.length) img.src = srcs[i]; };
    return img;
  };
  /* Step chart of [[date, value], ...] as an SVG string. */
  BB.chart = (points, w, h, opts = {}) => {
    const pts = (points || []).map(p => p && [new Date(p[0]).getTime(), Number(p[1])]).filter(p => p && isFinite(p[0]) && isFinite(p[1]) && p[1] > 0);
    if (!pts.length) return "";
    const now = Date.now();
    pts.push([now, pts[pts.length - 1][1]]);
    const x0 = pts[0][0], x1 = Math.max(now, x0 + 864e5);
    let lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
    if (hi === lo) { hi += hi * 0.1 || 1; lo -= lo * 0.1 || 1; }
    const pad = opts.pad || 2;
    const X = t => pad + (t - x0) / (x1 - x0) * (w - pad * 2);
    const Y = v => pad + (1 - (v - lo) / (hi - lo)) * (h - pad * 2);
    let d = `M${X(pts[0][0]).toFixed(1)},${Y(pts[0][1]).toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) d += `H${X(pts[i][0]).toFixed(1)}V${Y(pts[i][1]).toFixed(1)}`;
    const up = pts[pts.length - 1][1] >= pts[0][1];
    const col = opts.color || (up ? "#33c46a" : "#ef4b4f");
    const area = `${d}V${h}H${X(pts[0][0]).toFixed(1)}Z`;
    let labels = "";
    if (opts.labels) {
      labels = `<text x="${w - 4}" y="12" text-anchor="end">${BB.fmt(hi)}</text><text x="${w - 4}" y="${h - 4}" text-anchor="end">${BB.fmt(lo)}</text>` +
        `<text x="4" y="${h - 4}">${new Date(x0).toLocaleDateString(undefined, { month: "short", year: "2-digit" })}</text>`;
    }
    return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">` +
      `<path d="${area}" fill="${col}" opacity=".14"/><path d="${d}" fill="none" stroke="${col}" stroke-width="${opts.stroke || 2}" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>${labels}</svg>`;
  };

  /* Interactive step chart: hover or drag to read the price on any day. */
  BB.interactiveChart = (box, points) => {
    const pts = (points || []).map(p => p && [new Date(p[0]).getTime(), Number(p[1])]).filter(p => p && isFinite(p[0]) && isFinite(p[1]) && p[1] > 0);
    box.replaceChildren();
    if (!pts.length) { box.append(BB.el("p", "empty", "No price history yet.")); return; }
    /* drawn at the box's own width (600 when it isn't on the page yet), so a phone gets
       readable labels and a full-height chart instead of a shrunken copy */
    const W = Math.round(Math.min(600, Math.max(280, (box.clientWidth || 612) - 12))), H = 220, PL = 8, PR = 52, PT = 14, PB = 26;
    const now = Date.now();
    const x0 = pts[0][0], x1 = Math.max(now, x0 + 864e5);
    let lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
    if (hi === lo) { hi += hi * 0.1 || 1; lo -= lo * 0.1 || 1; }
    const span = hi - lo; hi += span * 0.08; lo = Math.max(0, lo - span * 0.08);
    const X = t => PL + (t - x0) / (x1 - x0) * (W - PL - PR);
    const Y = v => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
    const all = pts.concat([[now, pts[pts.length - 1][1]]]);
    let d = `M${X(all[0][0])},${Y(all[0][1])}`;
    for (let i = 1; i < all.length; i++) d += `H${X(all[i][0]).toFixed(1)}V${Y(all[i][1]).toFixed(1)}`;
    const up = all[all.length - 1][1] >= all[0][1];
    const col = up ? "#33c46a" : "#ef4b4f";
    const day = t => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    let grid = "";
    for (let i = 0; i <= 3; i++) {
      const v = lo + (hi - lo) * i / 3, y = Y(v).toFixed(1);
      grid += `<line x1="${PL}" x2="${W - PR}" y1="${y}" y2="${y}" class="gl"/><text x="${W - PR + 6}" y="${+y + 4}">${BB.fmt(v)}</text>`;
    }
    grid += `<text x="${PL}" y="${H - 6}">${day(x0)}</text><text x="${W - PR}" y="${H - 6}" text-anchor="end">Today</text>`;
    const dots = pts.map(p => `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="3" fill="${col}"/>`).join("");
    const wrap = BB.el("div", "ichart");
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-label="Price chart">${grid}<path d="${d}V${H - PB}H${PL}Z" fill="${col}" opacity=".12"/>` +
      `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>${dots}` +
      `<line class="cross" x1="0" x2="0" y1="${PT}" y2="${H - PB}" visibility="hidden"/><circle class="cdot" r="6" fill="${col}" stroke="#fff" stroke-width="2" visibility="hidden"/></svg>`;
    const tip = BB.el("div", "ctip");
    tip.hidden = true;
    wrap.append(tip);
    box.append(wrap);
    const svg = wrap.querySelector("svg"), cross = svg.querySelector(".cross"), dot = svg.querySelector(".cdot");
    const at = t => { let v = pts[0][1], since = pts[0][0]; for (const p of pts) { if (p[0] <= t) { v = p[1]; since = p[0]; } } return [v, since]; };
    const move = e => {
      const r = svg.getBoundingClientRect();
      const sx = (e.clientX - r.left) / r.width * W;
      const t = Math.min(x1, Math.max(x0, x0 + (sx - PL) / (W - PL - PR) * (x1 - x0)));
      const [v, since] = at(t);
      const cx = X(t), cy = Y(v);
      cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.setAttribute("visibility", "visible");
      dot.setAttribute("cx", cx); dot.setAttribute("cy", cy); dot.setAttribute("visibility", "visible");
      tip.hidden = false;
      tip.replaceChildren(BB.el("strong", null, BB.fmt(v)), BB.el("span", null, day(t)), BB.el("em", null, "since " + day(since)));
      const px = cx / W * r.width;
      tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(4, px - tip.offsetWidth / 2)) + "px";
    };
    const leave = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); };
    svg.addEventListener("pointermove", move);
    svg.addEventListener("pointerdown", move);
    svg.addEventListener("pointerleave", leave);
  };

  /* ── values (cached for 10 minutes) ──────────────────────── */
  const VKEY = "bb-values-v1";
  /* Several scripts on one page ask for the list at once (search, popup, the
     page itself): they share one download, and each still gets its own copy. */
  let vMem = null, vLoading = null;
  /* Staff notes on units (sql/unit-notes.sql): { "Grim Gardener": {note, tone, author_name, updated_at} }.
     Empty until the SQL has run; read once per page. */
  let notesP = null;
  BB.unitNotes = fresh => {
    if (!notesP || fresh) notesP = (async () => {
      try {
        const { data, error } = await BB.sb.from("unit_notes").select("name,note,tone,author_name,updated_at").limit(2000);
        return error ? {} : Object.fromEntries((data || []).map(r => [r.name, r]));
      } catch (e) { return {}; }
    })();
    return notesP;
  };
  BB.NOTE_TONES = {
    info: { label: "Note", icon: "img/news_chat.png" },
    tip: { label: "Tip", icon: "img/lightning.png" },
    warn: { label: "Careful", icon: "img/warning.png" },
    hot: { label: "Hot right now", icon: "img/rise.png" },
  };
  BB.setUnitNote = async (name, note, tone, author) => {
    const { data, error } = await BB.sb.rpc("unit_note_set", { p_name: name, p_note: note, p_tone: tone, p_author: author || null });
    if (error) throw error;
    BB.unitNotes(true);
    return data;
  };
  BB.loadValues = async () => {
    if (vMem && Date.now() - vMem.t < 6e5) return prep(JSON.parse(vMem.s));
    try {
      const raw = localStorage.getItem(VKEY);
      const c = JSON.parse(raw || "null");
      if (c && Date.now() - c.t < 6e5 && c.d.length) {
        vMem = { t: c.t, s: JSON.stringify(c.d) };
        return prep(c.d);
      }
    } catch (e) { /* ignore */ }
    if (!vLoading) {
      vLoading = (async () => {
        const { data, error } = await BB.sb.from("item_values")
          .select("name,category,value,value_text,demand,status,rarity,icon_url,image_url,change_30d,history,updated_at")
          .order("value", { ascending: false }).limit(3000);
        if (error) throw error;
        const s = JSON.stringify(data || []);
        try { localStorage.setItem(VKEY, '{"t":' + Date.now() + ',"d":' + s + "}"); } catch (e) { /* full or blocked */ }
        if ((data || []).length) vMem = { t: Date.now(), s };
        return s;
      })().finally(() => { vLoading = null; });
    }
    return prep(JSON.parse(await vLoading));
  };
  /* Same rule as the bot: a price that sat untouched 60+ days and then jumped
     is the list catching up, not a move this month. */
  function caughtUp(history) {
    const cut = Date.now() - 30 * 864e5;
    const pts = (history || []).map(p => [new Date(p[0]).getTime(), p[1]]);
    let i = -1;
    pts.forEach((p, j) => { if (p[0] <= cut) i = j; });
    return i >= 0 && i + 1 < pts.length && pts[i + 1][0] - pts[i][0] >= 60 * 864e5;
  }
  /* Owner's-choice items have no fixed value; use the first number written ("62k+ (O/C)" -> 62k). */
  function prep(list) {
    for (const it of list) {
      const m = !(it.value > 0) && String(it.value_text || "").match(/(\d+(?:\.\d+)?)\s*([km]?)/i);
      it.est = it.value > 0 ? it.value : m ? BB.parseValue(m[1] + m[2]) || 0 : 0;
      it.oc = !(it.value > 0) && it.est > 0;
      if (it.change_30d != null && caughtUp(it.history)) it.change_30d = null;
    }
    return list;
  }

  /* ── every unit in the game (not just the value list) ────────
     GTDCDN's units.json, proxied through /gtd (vercel.json) so visitors
     only talk to this site. Value-list items are merged in and keep their
     own icons; if the CDN is down this is just the value list. */
  const UKEY = "bb-units-v1";
  const ukey = t => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  let uLoading = null;
  function cdnUnits() {
    if (!uLoading) uLoading = cdnUnitsOnce().finally(() => { uLoading = null; });
    return uLoading.then(d => d.map(x => x.slice()));
  }
  async function cdnUnitsOnce() {
    try {
      const c = JSON.parse(localStorage.getItem(UKEY) || "null");
      if (c && Date.now() - c.t < 864e5 && c.d.length) return c.d;
    } catch (e) { /* ignore */ }
    const r = await fetch("/gtd/units.json");
    if (!r.ok) throw new Error("units " + r.status);
    const raw = await r.json();
    const d = (Array.isArray(raw) ? raw : Object.values(raw || {}))
      .map(u => [String((u && u.Name) || "").trim(), String((u && u.ID) || "")])
      .filter(([n, id]) => n && n.length <= 40 && /^[A-Za-z0-9_]{2,40}$/.test(id));
    try { localStorage.setItem(UKEY, JSON.stringify({ t: Date.now(), d })); } catch (e) { /* full or blocked */ }
    return d;
  }
  /* New units the value list doesn't have yet, with our own pictures in img/units:
     every crate unit in data/crates.json plus its "extras" (exclusives, units still
     waiting for their crate). Value 0, so they never count in a trade's total. */
  let xLoading = null;
  BB.extraUnits = () => {
    if (!xLoading) xLoading = fetch("/data/crates.json").then(r => (r.ok ? r.json() : {})).then(d => {
      const out = new Map();
      const add = (name, img) => {
        name = String(name || "").trim();
        const k = ukey(name);
        if (!k || out.has(k) || !/^img\/units\/[a-z0-9_]+\.webp$/.test(img || "")) return;
        out.set(k, { name, icon_url: location.origin + "/" + img, category: "unit", value: 0, est: 0, extra: true });
      };
      for (const c of (d && d.crates) || []) for (const u of c.units || []) add(u[0], u[4]);
      for (const u of (d && d.extras) || []) add(u[0], u[1]);
      return [...out.values()];
    }).catch(() => { xLoading = null; return []; });
    return xLoading.then(list => list.map(x => ({ ...x })));
  };
  /* A value list with the extra units it is missing added, and our pictures for listed units that have none. */
  BB.withExtras = (vals, extras) => {
    const have = new Map(vals.filter(v => v.name).map(v => [ukey(v.name), v]));
    const out = vals.slice();
    for (const x of extras || []) {
      const it = have.get(ukey(x.name));
      if (!it) out.push(x);
      else if (!BB.safeUrl(it.icon_url) && !BB.safeUrl(it.image_url)) it.image_url = x.icon_url;
    }
    return out;
  };
  BB.loadUnits = async () => {
    const [vals0, cdn, extras] = await Promise.all([
      BB.loadValues().catch(() => []),
      cdnUnits().catch(() => []),
      BB.extraUnits(),
    ]);
    const vals = BB.withExtras(vals0, extras);
    const out = new Map();
    for (const it of vals) if (it.name && it.category !== "gamepass") out.set(ukey(it.name), it);
    for (const [name, id] of cdn) {
      const k = ukey(name);
      if (!k) continue;
      const icon = location.origin + "/gtd/img/" + id + ".png";
      const have = out.get(k);
      if (!have) out.set(k, { name, icon_url: icon, category: "unit", value: 0 });
      else if (!have.icon_url && !have.image_url) have.image_url = icon;
    }
    return [...out.values()];
  };

  /* ── account ─────────────────────────────────────────────── */
  BB.user = s => {
    const u = (s && s.user) || {};
    const m = u.user_metadata || {};
    const ids = u.identities || [];
    const dc = ids.find(i => i.provider === "discord");
    const go = ids.find(i => i.provider === "google");
    const dm = (dc && dc.identity_data) || {}, gm = (go && go.identity_data) || {};
    /* Only a real Discord identity gives a Discord ID: a Google ID must never be used as one. */
    let id = dc ? String(dc.id || dm.provider_id || dm.sub || "") || null : null;
    if (!ids.length && u.app_metadata && u.app_metadata.provider === "discord") id = m.provider_id || null;
    return {
      id,
      hasDiscord: !!id,
      hasGoogle: !!go,
      hasRoblox: !!(u.app_metadata && u.app_metadata.roblox_id),
      robloxSignup: !!(u.app_metadata && u.app_metadata.roblox_signup),
      via: dc ? "Discord" : go ? "Google" : u.app_metadata && u.app_metadata.roblox_signup ? "Roblox" : "Discord",
      name: (dm.custom_claims && dm.custom_claims.global_name) || dm.full_name || dm.name
        || (m.custom_claims && m.custom_claims.global_name) || gm.full_name || gm.name || m.full_name || m.name || "Bloombot user",
      avatar: BB.safeUrl(dm.avatar_url) || BB.safeUrl(gm.avatar_url) || BB.safeUrl(m.avatar_url) || "img/flower.png",
    };
  };
  const here = () => location.origin + location.pathname + location.search;
  BB.loginDiscord = () => BB.sb.auth.signInWithOAuth({
    provider: "discord",
    options: { redirectTo: here(), scopes: "identify" },
  });
  BB.login = () => loginDialog();
  BB.googleReady = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(GOOGLE_CLIENT_ID);
  BB.addGoogle = () => addGoogleDialog();

  /* ── login dialog: Discord or Google ─────────────────────── */
  /* A button that sends you to another site (Discord, Roblox) stays busy while the page unloads.
     Coming back with the browser's Back button restores the page from cache exactly as it was left:
     free those buttons again so a dialog is never stuck with nothing to press. */
  BB.leaving = btn => { if (btn) { btn.disabled = true; btn.classList.add("busy"); btn.dataset.leaving = "1"; } };
  addEventListener("pageshow", e => {
    if (!e.persisted) return;
    document.querySelectorAll("[data-leaving]").forEach(b => { b.disabled = false; b.classList.remove("busy"); delete b.dataset.leaving; });
  });
  function modal(labelId) {
    const back = BB.el("div", "wm-back");
    const box = BB.el("div", "wm panel");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", labelId);
    back.append(box);
    const close = () => { back.remove(); document.removeEventListener("keydown", esc); };
    const esc = e => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc);
    back.addEventListener("mousedown", e => { if (e.target === back) close(); });
    document.body.append(back);
    return { back, box, close };
  }
  const logoImg = () => { const i = BB.el("img", "wm-logo"); i.src = "img/flower.png"; i.alt = ""; return i; };
  const dcSvg = () => (document.querySelector(".add .dc") || { outerHTML: "" }).outerHTML;

  function loginDialog() {
    if (!BB.sb) return;
    if (document.querySelector(".lg-box")) return;
    const { box, close } = modal("lg-h");
    box.classList.add("lg-box");
    const x = BB.el("button", "lg-close");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6 6l12 12M18 6 6 18"/></svg>';
    x.onclick = close;
    const h = BB.el("h2", null, "Log in to Bloombot"); h.id = "lg-h";
    const sub = BB.el("p", "hint", "New here? Logging in creates your account.");
    const perks = BB.el("ul", "lg-perks");
    [["trading", "Trade ads"], ["bullseye", "Strategies"], ["medal_gold", "Your profile"]].forEach(([i, t]) => {
      const li = BB.el("li"); const im = BB.el("img"); im.src = `img/${i}.png`; im.alt = "";
      im.onerror = () => { im.src = "img/swap.png"; };
      li.append(im, BB.el("span", null, t)); perks.append(li);
    });
    const opts = BB.el("div", "lg-opts");
    const dc = BB.el("button", "lg-btn lg-dc");
    dc.type = "button";
    dc.innerHTML = dcSvg();
    dc.append(BB.el("span", null, "Continue with Discord"));
    dc.onclick = () => { BB.leaving(dc); BB.loginDiscord(); };
    opts.append(dc);
    const rb = BB.el("button", "lg-btn lg-rbx");
    rb.type = "button";
    const ri = BB.el("img"); ri.src = "img/rbx_stud.png"; ri.alt = "";
    rb.append(ri, BB.el("span", null, "Continue with Roblox"));
    rb.onclick = () => BB.robloxConnect({ login: true, btn: rb });
    opts.append(rb);
    const st = BB.el("p", "post-status"); st.hidden = true;
    const say = (kind, t) => { st.hidden = !t; st.className = "post-status " + kind; st.textContent = t; };
    if (hasGis) {
      const slot = BB.el("div", "lg-google");
      opts.append(slot);
      googleButton(slot, "login", say, close);
    }
    const note = BB.el("p", "lg-note");
    note.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 0 1 6 0v3H9z"/></svg>';
    note.append(BB.el("span", null, "Bloombot never sees your password."));
    const legal = BB.el("p", "lg-legal");
    legal.append("By continuing you agree to the ");
    const tl = BB.el("a", null, "Terms"); tl.href = "terms.html";
    const pl = BB.el("a", null, "Privacy Policy"); pl.href = "privacy.html";
    legal.append(tl, " and ", pl, ".");
    box.append(x, logoImg(), h, sub, perks, opts, st, note, legal);
    setTimeout(() => dc.focus(), 50);
  }
  BB.loginDialog = loginDialog;

  /* Google uses its own "Sign in with Google" button (Google Identity Services), so Google's
     window shows this website's address, not the Supabase one. Google hands back a signed ID
     token; Supabase checks its signature, our client ID and the nonce before logging in. */
  const hasGis = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(GOOGLE_CLIENT_ID);
  function googleButton(slot, mode, say, done) {
    slot.replaceChildren(BB.el("span", "hint", "Loading Google…"));
    const w = Math.min(400, Math.max(200, Math.floor(slot.getBoundingClientRect().width) || 320));
    const f = document.createElement("iframe");
    f.title = "Sign in with Google";
    f.className = "lg-gframe";
    f.width = String(w);
    f.height = "44";
    f.src = "gsi.html?" + new URLSearchParams({ cid: GOOGLE_CLIENT_ID, mode, w: String(w) });
    f.hidden = true;
    slot.append(f);
    const onMsg = e => {
      if (!slot.isConnected) { window.removeEventListener("message", onMsg); return; }
      if (e.origin !== location.origin || e.source !== f.contentWindow || !e.data || e.data.bbgsi !== 1) return;
      const d = e.data;
      if (d.ready) { f.hidden = false; if (slot.firstChild !== f) slot.firstChild.remove(); return; }
      if (d.error) { slot.replaceChildren(); say("bad", "Google sign-in didn't load. Turn off blockers for this site or use Discord."); return; }
      if (typeof d.credential === "string" && typeof d.nonce === "string") onGoogle(d.credential, d.nonce, mode, say, done);
    };
    window.addEventListener("message", onMsg);
    setTimeout(() => { if (slot.isConnected && f.hidden) { slot.replaceChildren(); say("bad", "Google sign-in didn't load. Turn off blockers for this site or use Discord."); } }, 12000);
  }
  const googleErr = msg => /already|exists|linked/i.test(msg || "")
    ? "That Google account already belongs to another Bloombot login."
    : /nonce|audience|aud|client/i.test(msg || "") ? "Google sign-in isn't set up right yet. Try Discord for now."
    : "Google sign-in failed: " + (msg || "unknown error");
  async function onGoogle(token, raw, mode, say, done) {
    if (!token) return;
    say("wait", mode === "link" ? "Adding Google…" : "Logging you in…");
    if (mode === "login") {
      let error;
      try { ({ error } = await BB.sb.auth.signInWithIdToken({ provider: "google", token, nonce: raw })); }
      catch (e) { error = e; }
      if (error) { say("bad", googleErr(error.message)); return; }
      done();
      return;
    }
    /* link Google to the account that's logged in now */
    try {
      const { data: { session } } = await BB.sb.auth.getSession();
      if (!session) { say("bad", "You're logged out. Log in again and retry."); return; }
      const r = await fetch(C.url + "/auth/v1/token?grant_type=id_token", {
        method: "POST",
        headers: { apikey: C.key, Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "google", id_token: token, nonce: raw, link_identity: true }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say("bad", googleErr(j.msg || j.error_description || j.message || r.status)); return; }
      const { data } = await BB.sb.auth.refreshSession();
      if (!data || !data.session || !BB.user(data.session).hasGoogle) { say("bad", "Google wasn't added. Try again in a minute."); return; }
      BB.session = data.session;
      done();
      document.dispatchEvent(new CustomEvent("bb:accounts"));
      BB.toast("You can now log in with Google too.", "ok", { title: "Google added" });
    } catch (e) { say("bad", googleErr(e && e.message)); }
  }

  /* Remove Google from this account (Discord stays, so you can always log in). */
  BB.unlinkGoogle = async () => {
    try {
      const { data, error } = await BB.sb.auth.getUserIdentities();
      if (error) throw error;
      const ids = (data && data.identities) || [];
      const go = ids.find(i => i.provider === "google");
      if (!go) return true;
      if (!ids.some(i => i.provider === "discord")) throw new Error("Connect Discord first, so you can still log in.");
      const r = await BB.sb.auth.unlinkIdentity(go);
      if (r.error) throw r.error;
      const { data: d } = await BB.sb.auth.refreshSession();
      if (d && d.session) BB.session = d.session;
      document.dispatchEvent(new CustomEvent("bb:accounts"));
      return true;
    } catch (e) {
      BB.toast((e && e.message) || "Try again in a minute.", "bad", { title: "Couldn't remove Google" });
      return false;
    }
  };

  /* Google-only logins: Bloombot accounts are Discord accounts, so connect Discord once. */
  BB.connectDiscord = async () => {
    const { data, error } = await BB.sb.auth.linkIdentity({ provider: "discord", options: { redirectTo: here(), scopes: "identify" } });
    if (error) BB.toast(/manual linking/i.test(error.message) ? "Connecting accounts is switched off right now. Try again later." : error.message, "bad", { title: "Couldn't connect Discord" });
    return data;
  };
  function connectDialog(force) {
    if (document.querySelector(".lg-box")) return;
    const s = BB.session;
    const key = "bb_link_" + (s && s.user && s.user.id);
    if (!force) { try { if (sessionStorage.getItem(key)) return; } catch (e) { /* storage blocked */ } }
    const { box, close } = modal("cd-h");
    box.classList.add("lg-box");
    const h = BB.el("h2", null, "One more step: connect Discord"); h.id = "cd-h";
    const sub = BB.el("p", "hint", "Bloombot lives in Discord, so your trade ads, strategies and levels belong to your Discord account. Connect it once, then " + BB.user(s).via + " logs you straight in.");
    const dc = BB.el("button", "lg-btn lg-dc");
    dc.type = "button";
    dc.innerHTML = dcSvg();
    dc.append(BB.el("span", null, "Connect Discord"));
    dc.onclick = async () => { dc.disabled = true; await BB.connectDiscord(); dc.disabled = false; };
    const later = BB.el("button", "brick dark sm lg-x", "Later"); later.type = "button";
    later.onclick = () => { try { sessionStorage.setItem(key, "1"); } catch (e) { /* ignore */ } close(); };
    box.append(logoImg(), h, sub, BB.el("div", "lg-opts"), BB.el("p", "hint lg-note", BB.user(s).via === "Roblox" ? "Already logged in with Discord before? Log out, log in with Discord, then verify Roblox in profile settings." : "Already logged in with Discord before? Log out, log in with Discord, then add Google from your account menu."), later);
    box.querySelector(".lg-opts").append(dc);
    setTimeout(() => dc.focus(), 50);
  }
  /* Pages call this before anything that needs a Discord ID (posting, profiles). */
  BB.requireDiscord = () => {
    if (!BB.session) { loginDialog(); return false; }
    if (BB.user(BB.session).id) return true;
    connectDialog(true);
    return false;
  };
  function addGoogleDialog() {
    const { box, close } = modal("ag-h");
    box.classList.add("lg-box");
    const h = BB.el("h2", null, "Add Google login"); h.id = "ag-h";
    const st = BB.el("p", "post-status"); st.hidden = true;
    const say = (kind, t) => { st.hidden = !t; st.className = "post-status " + kind; st.textContent = t; };
    const slot = BB.el("div", "lg-google");
    const opts = BB.el("div", "lg-opts"); opts.append(slot);
    const x = BB.el("button", "brick dark sm lg-x", "Cancel"); x.type = "button"; x.onclick = close;
    box.append(logoImg(), h, BB.el("p", "hint", "Log in to this same Bloombot account with Google next time."), opts, st, x);
    googleButton(slot, "link", say, close);
  }

  /* Unread direct messages, shown on the account button. */
  let dmTimer = null;
  let dmFrom = null, dmFromAt = 0, dmToasted = 0;
  async function checkDms() {
    clearTimeout(dmTimer);
    if (!BB.session || !BB.user(BB.session).id) return;
    if (!document.hidden && !/\/messages(\.html)?$/.test(location.pathname)) {
      try {
        const before = BB.dmUnread;
        const { data, error } = await BB.sb.rpc("dm_unread");
        if (!error && BB.setDmUnread) BB.setDmUnread(data || 0);
        /* A live nudge just raised the unread count: say who wrote, with a way to open the chat. */
        if (!error && before != null && (data || 0) > before && dmFrom && Date.now() - dmFromAt < 8000 && Date.now() - dmToasted > 4000) {
          dmToasted = Date.now();
          const from = dmFrom;
          let name = "a trader";
          try {
            const { data: p } = await BB.sb.from("profiles").select("discord_name").eq("discord_id", from).maybeSingle();
            if (p && p.discord_name) name = BB.plain(p.discord_name) || name;
          } catch (e) { /* name is optional */ }
          BB.toast("From " + name, "info", { title: "New message", action: { label: "Open", run: () => { location.href = "messages.html?to=" + encodeURIComponent(from); } } });
        }
      } catch (e) { /* not set up yet */ }
    }
    dmTimer = setTimeout(checkDms, 30000);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && BB.session) checkDms(); });

  /* Giveaway wins (sql/giveaway-wins.sql): the winner gets a "You won" popup the next time
     they open the site, for website and Discord giveaways alike. Shown once per win. */
  let winsAt = 0, winsWait = 0;
  async function checkWins() {
    if (!BB.session || !BB.user(BB.session).id || document.hidden) return;
    if (Date.now() - winsAt < 60000 || document.querySelector(".gww")) return;
    /* another dialog is open (login, welcome...): wait for it, so the two never stack */
    if (document.querySelector(".wm-back") && winsWait < 40) { winsWait++; setTimeout(checkWins, 3000); return; }
    winsWait = 0;
    winsAt = Date.now();
    let list;
    try {
      const { data, error } = await BB.sb.rpc("gw_my_wins");
      if (error) return;  /* not set up yet */
      list = Array.isArray(data) ? data : [];
    } catch (e) { return; }
    if (list.length) showWins(list);
  }
  /* The 4 claim steps from the bot's winner DM, with the same block emojis. */
  BB.CLAIM_INVITE = "https://discord.gg/bloombot-support-1510747115872325684";
  BB.CLAIM_TICKET = "https://discord.com/channels/1510747115872325684/1510765857368838235";
  BB.claimSteps = function () {
    const el = BB.el, ol = el("ol", "claim-steps");
    const link = (t, href) => { const a = el("a", null, t); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a; };
    [["Join the ", link("Bloombot server", BB.CLAIM_INVITE)],
     ["Open a ticket in the ", link("ticket channel", BB.CLAIM_TICKET)],
     ["Show the DM and your claim code"],
     ["Follow the team's instructions"]].forEach((parts, i) => {
      const li = el("li"), ic = el("img"), sp = el("span");
      ic.src = "img/num_" + (i + 1) + ".png"; ic.alt = String(i + 1);
      sp.append(...parts); li.append(ic, sp); ol.append(li);
    });
    return ol;
  };
  BB.claimNote = function (src, text) {
    const p = BB.el("p", "claim-note"), ic = BB.el("img");
    ic.src = src; ic.alt = ""; p.append(ic, BB.el("span", null, text));
    return p;
  };
  function showWins(list) {
    const el = BB.el;
    const { box, close } = modal("gww-h");
    box.classList.add("gww");
    const top = list[0];
    const pic = el("img", "gww-img" + (BB.safeUrl(top.image_url) ? "" : " gift"));
    pic.src = BB.safeUrl(top.image_url) || "img/gift.png";
    pic.alt = "";
    pic.onerror = () => { pic.onerror = null; pic.src = "img/gift.png"; pic.classList.add("gift"); };
    const h = el("h2", null, list.length > 1 ? "You won " + list.length + " giveaways!" : "You won the giveaway!");
    h.id = "gww-h";
    const where = w => (w.source === "discord" ? "Discord giveaway" + (w.where ? " in " + BB.plain(w.where) : "") : "Website giveaway");
    const when = w => { const d = new Date(w.won_at); return isNaN(d) ? "" : " · " + d.toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
    const ul = el("ul", "gww-list");
    for (const w of list.slice(0, 5)) {
      const li = el("li");
      li.append(el("b", null, BB.plain(w.prize) || "A prize"), el("small", null, where(w) + when(w) + (w.entries ? " · beat " + Math.max(0, w.entries - 1).toLocaleString() + " others" : "")));
      ul.append(li);
    }
    /* website giveaways are claimed with the 8-digit code from the bot's DM (bot/prize_claims.py):
       same steps, icons and limits as that DM */
    const web = list.some(w => w.source !== "discord");
    const how = [];
    if (web) {
      how.push(el("p", "gww-h3", "How to claim it"), BB.claimSteps(),
        BB.claimNote("img/clock.png", "Open your ticket within 7 days or the prize is voided. Claims can take up to 72 hours."),
        BB.claimNote("img/verified.png", "Not sure the DM is real? Type !claim in the Bloombot server. We never ask for your password or a payment."));
    } else {
      how.push(el("p", "hint", "Check your Discord DMs from Bloombot: they say how to get your prize. Keep your DMs open so the team can reach you."));
    }
    const dc = el("a", "brick dark sm", web ? "Open a ticket" : "Bloombot Discord");
    dc.href = web ? BB.CLAIM_TICKET : "https://discord.gg/tGuXfcJxwf";
    dc.target = "_blank"; dc.rel = "noopener";
    const ok = el("button", "brick green", "Awesome!");
    ok.type = "button";
    ok.onclick = close;
    const acts = el("div", "post-actions");
    acts.append(dc, ok);
    box.append(pic, h, ul, ...how, acts);
    setTimeout(() => ok.focus(), 50);
    if (BB.confetti) setTimeout(() => BB.confetti(140), 150);
    /* shown: don't show it again, even if the popup is closed with Escape */
    BB.sb.rpc("gw_wins_seen", { p_ids: list.map(w => w.id) }).then(() => {}, () => {});
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && BB.session) checkWins(); });

  /* Live messages: each trader has a private realtime topic only they can join (sql/dm-messages.sql).
     When one of their chats changes, the database sends a nudge with no message text in it, just which
     chat. Pages then fetch through the usual checked functions. BB.dmLive says whether it's connected,
     so the messages page can slow its fallback polling right down. */
  let dmLive = null, dmLiveFor = null, dmNudge = null;
  function dmLiveStart() {
    const id = BB.session && BB.user(BB.session).id;
    if (dmLiveFor === (id || null)) return;
    if (dmLive) { BB.sb.removeChannel(dmLive); dmLive = null; }
    BB.dmLive = false;
    dmLiveFor = id || null;
    if (!id || !BB.sb || !BB.sb.channel) return;
    dmLive = BB.sb.channel("dm:" + id, { config: { private: true } })
      .on("broadcast", { event: "dm" }, msg => {
        const pl = (msg && msg.payload) || {};
        if (BB.isId(pl.with)) { dmFrom = pl.with; dmFromAt = Date.now(); }
        document.dispatchEvent(new CustomEvent("bb:dm", { detail: pl }));
        clearTimeout(dmNudge);
        dmNudge = setTimeout(checkDms, 300);
      })
      .subscribe(status => { BB.dmLive = status === "SUBSCRIBED"; });
  }

  function renderAcct() {
    const box = document.getElementById("acct");
    if (!box) return;
    box.replaceChildren();
    if (!BB.session) {
      const b = BB.el("button", "brick nb dark login-btn");
      b.type = "button";
      b.dataset.login = "";
      b.innerHTML = '<img class="dc" src="img/login.png" alt="">';
      b.append(BB.el("span", null, "Log in"));
      box.append(b);
      return;
    }
    const u = BB.user(BB.session);
    const btn = BB.el("button", "me-btn");
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "menu");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", "Account menu for " + u.name);
    const av = BB.el("img", "me-av");
    av.alt = "";
    av.src = u.avatar;
    av.onerror = () => { av.src = "img/flower.png"; };
    const caret = BB.el("span", "caret");
    caret.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/></svg>';
    btn.append(av, BB.el("span", "me-name", u.name), caret);
    const dot = BB.el("span", "me-dot");
    dot.hidden = true;
    dot.setAttribute("aria-hidden", "true");
    const avWrap = BB.el("span", "me-avw");
    av.replaceWith(avWrap);
    avWrap.append(av, dot);
    const menu = BB.el("div", "me-menu");
    menu.setAttribute("role", "menu");
    menu.id = "me-menu";
    btn.setAttribute("aria-controls", "me-menu");

    /* Header: your banner, avatar, name, Roblox name, and your rank with XP to the next level. */
    const head = BB.el("a", "me-head");
    head.href = "profile.html";
    head.setAttribute("role", "menuitem");
    const ban = BB.el("span", "me-ban pban");
    ban.setAttribute("aria-hidden", "true");
    const paintBan = () => BB.getBanner(u.id).then(k => BB.paintBanner(ban, k, u.id));
    paintBan();
    const hav = BB.el("img", "me-hav");
    hav.alt = "";
    hav.src = u.avatar;
    hav.onerror = () => { hav.src = "img/flower.png"; };
    const who = BB.el("div", "me-who");
    const meta = BB.el("span", "me-meta", "Logged in with " + u.via);
    who.append(BB.el("strong", null, u.name), meta);
    const xp = BB.el("div", "me-xp");
    xp.hidden = true;
    head.append(ban, hav, who, BB.el("span", "me-view", "View profile"), xp);
    /* a new banner shows here straight away */
    BB.onBannerTheme(() => { if (!head.isConnected && head.dataset.live) return false; paintBan(); });
    head.dataset.live = "1";
    let loaded = false;
    const loadMeta = async () => {
      if (!u.id) { meta.replaceChildren(BB.el("span", "me-setup", "Connect Discord to finish")); return; }
      if (loaded || !BB.sb) return;
      loaded = true;
      try {
        const { data: p } = await BB.sb.from("profiles").select("*").eq("discord_id", u.id).maybeSingle();
        meta.replaceChildren();
        if (!p) { meta.append(BB.el("span", "me-setup", "Finish setting up your account")); return; }
        const rb = BB.el("span", "me-rbx", p.roblox_name || "No Roblox linked");
        if (p.roblox_name && p.roblox_verified) {
          rb.classList.add("ok"); rb.title = "Verified Roblox account";
          const v = BB.el("img", "me-ver"); v.src = "img/verified_stud.png"; v.alt = "Verified";
          rb.append(v);
        }
        meta.append(rb);
        await BB.ownersReady();
        const L = p.xp != null ? BB.levelFromXp(p.xp) : null, lvl = (L && L.level) || p.level;
        if (lvl) {
          const r = BB.rankOf(lvl, u.id);
          xp.style.setProperty("--rk", r.color);
          xp.classList.toggle("owner", !!r.owner);
          const top = BB.el("div", "me-xp-top");
          const ri = BB.el("img"); ri.src = r.icon; ri.alt = "";
          ri.onerror = () => { ri.src = "img/shield.png"; };
          top.append(ri, BB.el("strong", null, r.name), BB.el("span", "me-lvl", "Lv " + lvl));
          if (L) top.append(BB.el("em", null, BB.fmt(L.need - L.into) + " XP to Lv " + (lvl + 1)));
          const bar = BB.el("span", "me-xp-bar");
          const fill = BB.el("i");
          fill.style.width = (L ? Math.max(3, Math.min(100, L.into / L.need * 100)) : 0).toFixed(1) + "%";
          bar.append(fill);
          bar.setAttribute("role", "progressbar");
          bar.setAttribute("aria-label", "XP to the next level");
          if (L) { bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", String(L.need)); bar.setAttribute("aria-valuenow", String(L.into)); }
          xp.replaceChildren(top, bar);
          xp.hidden = false;
        }
      } catch (e) { loaded = false; }
    };

    const here = location.pathname.replace(/^.*\//, "") + location.search + location.hash;
    const link = (href, icon, label) => {
      const a = BB.el("a", "me-item");
      a.href = href;
      a.setAttribute("role", "menuitem");
      const i = BB.el("img"); i.src = `img/${icon}.png`; i.alt = "";
      a.append(i, BB.el("span", null, label));
      if (here === href) a.setAttribute("aria-current", "page");
      return a;
    };
    const sep = () => { const s = BB.el("div", "me-sep"); s.setAttribute("role", "separator"); return s; };
    const out = BB.el("button", "me-item out");
    out.type = "button";
    out.setAttribute("role", "menuitem");
    out.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4"/></svg>';
    out.append(BB.el("span", null, "Log out"));
    out.onclick = async () => { out.disabled = true; await BB.sb.auth.signOut(); };
    const act = (icon, label, run) => {
      const b = BB.el("button", "me-item");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      const i = BB.el("img"); i.src = `img/${icon}.png`; i.alt = "";
      b.append(i, BB.el("span", null, label));
      b.onclick = () => { box.classList.remove("open"); run(); };
      return b;
    };
    const dmLink = link("messages.html", "envelope", "Messages");
    const dmBadge = BB.el("span", "me-badge");
    dmBadge.hidden = true;
    dmLink.append(dmBadge);
    BB.setDmUnread = n => {
      n = Math.max(0, n | 0);
      const was = BB.dmUnread || 0;
      BB.dmUnread = n;
      dmBadge.hidden = dot.hidden = !n;
      dmBadge.textContent = n > 99 ? "99+" : String(n);
      dot.textContent = n > 9 ? "9+" : String(n);
      if (n > was) { dot.classList.remove("bump"); void dot.offsetWidth; dot.classList.add("bump"); }
      /* any other spot that shows the count, like the button on your own profile */
      document.querySelectorAll("[data-dm-unread]").forEach(b => { b.hidden = !n; b.textContent = dmBadge.textContent; });
      document.title = (n ? "(" + (n > 99 ? "99+" : n) + ") " : "") + document.title.replace(/^\(\d+\+?\) /, "");
      btn.setAttribute("aria-label", "Account menu for " + u.name + (n ? ", " + n + " unread message" + (n === 1 ? "" : "s") : ""));
    };
    if (u.hasDiscord) { checkDms(); setTimeout(checkWins, 1200); }
    /* the "my stuff" pages share one compact row instead of four menu lines */
    const tiles = BB.el("div", "me-tiles");
    [["levels.html", "medal_gold", "Levels"], ["values.html#watchlist", "wish_star", "Wishlist"],
     ["news.html", "news", "News"], ["alerts.html", "bell", "Alerts"]].forEach(([h, i, l]) => {
      const a = link(h, i, l); a.className = "me-tile" + (i === "news" ? " me-news" : ""); tiles.append(a);
    });
    const extra = [];
    if (!u.hasDiscord) extra.push(act("plus", "Connect Discord", () => connectDialog(true)), sep());
    const settings = link("profile.html#edit", "gear", "Settings");
    settings.title = "Profile, banner, website look and connected accounts";
    const group = (...xs) => { const g = BB.el("div", "me-grp"); g.append(...xs); return g; };
    menu.append(head, ...extra,
      group(dmLink, link("trades.html?mine=1", "trading", "My trade ads"), settings),
      tiles,
      sep(),
      link("dashboard.html", "shield", "Server dashboard"),
      out);
    /* owner-only link; Supabase also checks on every giveaway call */
    BB.ownerCheck().then((data) => {
      if (data !== true) return;
      const adm = link("admin.html", "admin_panel", "Admin panel");
      out.before(adm, sep());
      /* open message reports waiting for review */
      BB.sb.rpc("dm_admin_open_count").then(({ data: n }) => {
        if (!(n > 0)) return;
        adm.href = "admin.html#dms";
        adm.append(BB.el("span", "me-badge", n > 99 ? "99+" : String(n)));
        adm.title = n + " message report" + (n === 1 ? "" : "s") + " to review";
      }, () => {});
    }, () => {});

    const items = () => [...menu.querySelectorAll("[role=menuitem]")];
    const setOpen = (open, focus) => {
      box.classList.toggle("open", open);
      if (open) {
        loadMeta();
        const nav = document.getElementById("links"), bg = document.getElementById("burger");
        if (nav) { nav.classList.remove("open"); if (bg) bg.setAttribute("aria-expanded", "false"); }
        if (focus) setTimeout(() => items()[0].focus(), 30);
      }
    };
    /* Other code closes the menu by removing .open; keep aria-expanded in sync. */
    new MutationObserver(() => btn.setAttribute("aria-expanded", String(box.classList.contains("open")))).observe(box, { attributes: true, attributeFilter: ["class"] });
    btn.onclick = e => { e.stopPropagation(); setOpen(!box.classList.contains("open"), e.detail === 0); };
    /* Start loading the level + Roblox name on hover, so it is there when the menu opens. */
    btn.addEventListener("pointerenter", loadMeta);
    btn.addEventListener("focus", loadMeta);
    btn.onkeydown = e => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true, true); } };
    menu.onkeydown = e => {
      const list = items(), i = list.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        list[(i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length].focus();
      } else if (e.key === "Home" || e.key === "End") { e.preventDefault(); list[e.key === "Home" ? 0 : list.length - 1].focus(); }
      else if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.focus(); }
      else if (e.key === "Tab") setOpen(false);
    };
    menu.addEventListener("click", e => { if (e.target.closest("a")) setOpen(false); });
    box.append(btn, menu);
  }

  function setSession(s) {
    BB.session = s;
    BB.ready = true;
    renderAcct();
    try { dmLiveStart(); } catch (e) { /* live updates are optional */ }
    loadWishlist(s);
    listeners.forEach(fn => { try { fn(s); } catch (e) { console.error(e); } });
    if (s) checkAccount(s);
    /* js/captcha.js: once per login, a browser check (risk-check); an unusual sign-in gets one captcha now */
    if (s && window.BBCaptcha && window.BBCaptcha.checkSession) window.BBCaptcha.checkSession(() => BB.sb, C.key, s);
    if (s) robloxClaim(s);
    if (BB.loginError && !document.getElementById("loginerr")) {
      const t = BB.loginError;
      BB.loginError = null;
      BB.toast(/already|exists/i.test(t) ? "That Discord account already has its own Bloombot login. Log in with Discord instead." : t, "bad", { title: "Login didn't work" });
    }
  }

  /* ── confirm dialog: resolves true when the user agrees ──── */
  BB.confirm = ({ title, text, ok = "Delete", type = null }) => new Promise(done => {
    const el = BB.el;
    const back = el("div", "wm-back");
    const box = el("form", "wm panel cf");
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "cf-h");
    const h = el("h2", null, title); h.id = "cf-h";
    box.append(h, el("p", "hint", text));
    let input = null;
    if (type) {
      const l = el("label", "cf-type");
      l.append(document.createTextNode("Type " + type + " to confirm"));
      input = el("input", "search wm-in"); input.autocomplete = "off"; input.spellcheck = false;
      l.append(input);
      box.append(l);
    }
    const no = el("button", "brick dark sm", "Cancel"); no.type = "button";
    const yes = el("button", "brick red", ok); yes.type = "submit";
    const acts = el("div", "post-actions"); acts.append(no, yes);
    box.append(acts);
    back.append(box);
    document.body.append(back);
    const ready = () => { yes.disabled = !!input && input.value.trim().toUpperCase() !== type; };
    if (input) input.oninput = ready;
    ready();
    const close = v => { back.remove(); document.removeEventListener("keydown", esc); done(v); };
    const esc = e => { if (e.key === "Escape") close(false); };
    document.addEventListener("keydown", esc);
    back.onclick = e => { if (e.target === back) close(false); };
    no.onclick = () => close(false);
    box.onsubmit = e => { e.preventDefault(); if (!yes.disabled) close(true); };
    setTimeout(() => (input || no).focus(), 50);
  });

  /* Delete your own trade ad ("trade_ad") or strategy ("strategy"). Resolves true when deleted. */
  /* Bump your own trade ad: the bot moves it to the bottom of every trade channel. */
  BB.bumpMine = async id => {
    const tt = BB.toast("Moving your ad to the bottom of every trade channel…", "wait", { title: "Bumping trade ad" });
    const bad = msg => { tt.update(msg, "bad", { title: "Couldn't bump it" }); return false; };
    let data, error;
    try { ({ data, error } = await BB.sb.rpc("bump_my_trade_ad", { ad_id: id })); }
    catch (err) { error = { message: (err && err.message) || "network error" }; }
    if (error) return bad(/function|schema/i.test(error.message) ? "Bumping from the website isn't switched on yet." : error.message);
    if (data === "login") return bad("Log in again and retry.");
    if (data === "not_found") return bad("This trade ad is gone.");
    if (data === "busy") return bad("Your last bump is still going. Give it a few seconds.");
    const t0 = Date.now();
    for (;;) {
      await new Promise(r => setTimeout(r, 2000));
      let r = null;
      try { ({ data: r } = await BB.sb.from("delete_requests").select("status,reason").eq("id", Number(data)).single()); } catch (err) { /* retry */ }
      if (r && r.status === "done") { tt.update("It's at the bottom of every trade channel again.", "ok", { title: "Trade ad bumped" }); return true; }
      if (r && r.status === "failed") return bad(r.reason || "Bloombot couldn't bump it.");
      if (Date.now() - t0 > 60000) { tt.update("Bloombot seems busy or offline. It will bump it when it's back.", "info", { title: "Still waiting" }); return false; }
    }
  };

  BB.deleteMine = async (kind, id) => {
    const ad = kind === "trade_ad";
    const sure = await BB.confirm({
      title: ad ? "Delete this trade ad?" : "Delete this strategy?",
      text: ad ? "It comes off the trade board here and in Discord. Copies already posted in server channels stay up."
        : "It is removed from the website and from /home → Strategies in Discord.",
    });
    if (!sure) return false;
    const tt = BB.toast("", "wait", { title: ad ? "Deleting trade ad…" : "Deleting strategy…" });
    let data, error;
    try { ({ data, error } = await BB.sb.rpc(ad ? "delete_my_trade_ad" : "delete_my_strategy", ad ? { ad_id: id } : { sid: id })); }
    catch (err) { error = { message: (err && err.message) || "network error" }; }
    if (error) { tt.update(error.message, "bad", { title: "Couldn't delete it" }); return false; }
    if (data === "login") { tt.update("Log in again and retry.", "bad", { title: "Couldn't delete it" }); return false; }
    if (data === "not_found") { tt.update("", "info", { title: "It's already gone" }); return true; }
    tt.update(ad ? "It's off the board here and in Discord." : "It's off the website and Discord.", "ok", { title: ad ? "Trade ad deleted" : "Strategy deleted" });
    return true;
  };

  BB.deleteAccount = async () => {
    const sure = await BB.confirm({
      title: "Delete your Bloombot account?",
      text: "This removes your Roblox link, private server link, profile, live trade ads, strategies, wishlist and website login, on the website and in Discord. Your levels stay. This can't be undone.",
      ok: "Delete my account",
      type: "DELETE",
    });
    if (!sure) return false;
    const tt = BB.toast("", "wait", { title: "Deleting your account…" });
    let data, error;
    try { ({ data, error } = await BB.sb.rpc("delete_my_account")); }
    catch (err) { error = { message: (err && err.message) || "network error" }; }
    if (error || data !== "ok") { tt.update((error && error.message) || "Log in again and retry.", "bad", { title: "Couldn't delete your account" }); return false; }
    try {
      Object.keys(localStorage).filter(k => /^bb_acct_/.test(k)).forEach(k => localStorage.removeItem(k));
    } catch (e) { /* storage blocked */ }
    try { await BB.sb.auth.signOut({ scope: "local" }); } catch (e) { /* the login is already gone */ }
    tt.update("Sorry to see you go. Your levels are kept.", "ok", { title: "Account deleted" });
    return true;
  };

  /* ── first login: create a Bloombot account ──────────────── */
  let checked = null;
  async function checkAccount(s) {
    const id = BB.user(s).id;
    if (!id) { if (!/profile\.html|roblox-callback/.test(location.pathname)) connectDialog(false); return; }
    if (checked === id) return;
    checked = id;
    if (/profile\.html|roblox-callback/.test(location.pathname)) return;
    let skip = null;
    try { skip = localStorage.getItem("bb_acct_" + id); } catch (e) { /* storage blocked */ }
    if (skip) return;
    try {
      const [{ data: p }, { data: pend }] = await Promise.all([
        BB.sb.from("profiles").select("discord_id").eq("discord_id", id).maybeSingle(),
        BB.sb.from("profile_updates").select("id,status").order("id", { ascending: false }).limit(1),
      ]);
      if (p || (pend && pend.length && pend[0].status !== "rejected")) { remember(id, "has"); return; }
    } catch (e) { return; }
    welcome(id);
  }
  function remember(id, v) { try { localStorage.setItem("bb_acct_" + id, v); } catch (e) { /* ignore */ } }

  function welcome(id) {
    const el = BB.el;
    const back = el("div", "wm-back");
    const box = el("div", "wm panel");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "wm-h");
    const logo = el("img", "wm-logo"); logo.src = "img/flower.png"; logo.alt = "";
    const h = el("h2", null, "Welcome to Bloombot!"); h.id = "wm-h";
    const sub = el("p", "hint", "Verify your Roblox account to create your Bloombot account: log in with Roblox, or put a code in your Roblox About. Then you can post trade ads, share strategies and get a profile. It's the same account you use in Discord.");
    const later = el("button", "brick dark sm", "Later"); later.type = "button";
    const go = el("button", "brick green", "Log in with Roblox"); go.type = "button";
    const rv = el("button", "brick blue", "Use a code in my About"); rv.type = "button";
    const acts = el("div", "post-actions"); acts.append(later, rv, go);
    box.append(logo, h, sub, acts);
    back.append(box);
    document.body.append(back);
    setTimeout(() => go.focus(), 50);
    const close = () => { back.remove(); document.removeEventListener("keydown", esc); };
    const esc = e => { if (e.key === "Escape") { remember(id, "later"); close(); } };
    document.addEventListener("keydown", esc);
    later.onclick = () => { remember(id, "later"); close(); };
    back.addEventListener("mousedown", e => { if (e.target === back) { remember(id, "later"); close(); } });
    go.onclick = () => BB.robloxConnect({ btn: go, onBlocked: close });
    rv.onclick = () => { close(); BB.verifyRoblox({ code: true }); };
  }

  /* ── Verify Roblox: a code in your Roblox About text proves the account is yours ──
     rpc roblox_verify_start gives the code, rpc roblox_verify_check hands it to the bot,
     which reads the public profile and sets the row to verified/failed. */
  /* Any page: a link to #verify opens the verify dialog once you're logged in. */
  const verifyOpts = h => h === "#verify" ? {} : h === "#verify-code" ? { code: true } : null;
  let verifyHash = verifyOpts(location.hash);
  BB.onAuth(sess => {
    if (!verifyHash || !sess) return;
    const o = verifyHash;
    verifyHash = null;
    history.replaceState(null, "", location.pathname + location.search);
    BB.verifyRoblox(o);
  });
  addEventListener("hashchange", () => {
    const o = verifyOpts(location.hash);
    if (!o) return;
    history.replaceState(null, "", location.pathname + location.search);
    BB.verifyRoblox(o);
  });

  BB.verifiedBadge = () => {
    const i = BB.el("img", "vbadge");
    i.src = "img/verified_stud.png";
    i.alt = "Verified";
    i.title = "Verified Roblox account";
    return i;
  };
  BB.robloxTag = p => {
    const t = BB.el("span", "p-tag ok" + (p.roblox_verified ? " vf" : ""));
    if (p.roblox_verified) t.append(BB.verifiedBadge());
    t.append(p.roblox_verified ? "Roblox verified" : "Roblox linked");
    t.title = p.roblox_verified ? "Proved they own this Roblox account" : "Not verified yet";
    return t;
  };
  BB.verifyRoblox = (opts = {}) => {
    if (!BB.requireDiscord()) return;
    const open = document.querySelector(".rvd");
    if (open) open.parentNode.remove();   // never stack two verify dialogs
    const el = BB.el, me = BB.user(BB.session).id;
    const back = el("div", "wm-back");
    const box = el("form", "wm panel rvd");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "rv-h");
    const logo = el("img", "wm-logo"); logo.src = "img/shield.png"; logo.alt = "";
    const h = el("h2", null, "Verify your Roblox account"); h.id = "rv-h";
    const sub = el("p", "hint", "Pick how to prove the account is yours. You get a verified tag, and it creates your Bloombot account if you don't have one yet. To switch accounts, verify the other one.");
    const oa = el("button", "brick green rv-oauth", "Log in with Roblox"); oa.type = "button";
    oa.onclick = () => BB.robloxConnect({ btn: oa, onBlocked: () => close() });
    const alt = el("button", "brick blue rv-oauth", "Put a code in my Roblox About"); alt.type = "button";
    const lab = el("label", null, "Roblox username");
    const u = el("input", "search wm-in"); u.maxLength = 20; u.autocomplete = "off"; u.spellcheck = false;
    u.autocapitalize = "off"; u.placeholder = "CoolGardener123"; u.value = opts.name || "";
    lab.append(u);
    const step2 = el("div", "rv-step"); step2.hidden = true;
    const st = el("p", "post-status"); st.hidden = true; st.setAttribute("role", "status");
    const say = (kind, t) => { st.hidden = !t; st.className = "post-status " + kind; st.textContent = t || ""; };
    const cancel = el("button", "brick dark sm", "Cancel"); cancel.type = "button";
    const go = el("button", "brick green", "Get my code"); go.type = "submit";
    const acts = el("div", "post-actions"); acts.append(cancel, go);
    const pick = el("div", "rv-pick"); pick.append(oa, alt);
    box.append(logo, h, sub, pick, lab, step2, acts, st);
    back.append(box);
    document.body.append(back);
    const codeMode = () => {
      pick.hidden = true; lab.hidden = false; go.hidden = false;
      sub.textContent = "Prove the account is yours with a code in your Roblox About.";
      setTimeout(() => u.focus(), 50);
    };
    alt.onclick = codeMode;
    if (opts.code) codeMode();
    else { lab.hidden = true; go.hidden = true; setTimeout(() => oa.focus(), 50); }
    let vid = null, code = "", busy = false, done = false;
    const close = () => { back.remove(); document.removeEventListener("keydown", esc); };
    const esc = e => { if (e.key === "Escape" && !busy) close(); };
    document.addEventListener("keydown", esc);
    cancel.onclick = close;
    back.onclick = e => { if (e.target === back && !busy) close(); };

    function showCode(name) {
      lab.hidden = true;
      sub.textContent = "Do this for " + name + ". You can remove the code once you're verified.";
      const codeBox = el("div", "rv-code");
      const txt = el("code", null, code);
      const cp = el("button", "brick blue sm", "Copy"); cp.type = "button";
      cp.onclick = () => BB.copy(code, "Code copied");
      codeBox.append(txt, cp);
      const ol = el("ol", "rv-list");
      const li = (...kids) => { const x = el("li"); x.append(...kids); ol.append(x); };
      li(document.createTextNode("Copy the code above."));
      const open = el("a", null, "your Roblox profile"); open.href = "https://www.roblox.com/users/profile"; open.target = "_blank"; open.rel = "noopener";
      li(document.createTextNode("Open "), open, document.createTextNode(" and press the pencil next to About."));
      li(document.createTextNode("Paste the code anywhere in About and press Save."));
      li(document.createTextNode("Come back and press Check."));
      const other = el("button", "rv-other", "Use a different username"); other.type = "button";
      other.onclick = () => { if (busy) return; vid = null; step2.hidden = true; lab.hidden = false; go.textContent = "Get my code"; say("", ""); u.focus(); };
      step2.replaceChildren(codeBox, ol, other);
      step2.hidden = false;
      go.textContent = "Check";
    }

    async function start() {
      const name = u.value.trim();
      if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) { say("bad", "Your Roblox username needs 3 to 20 letters, numbers or underscores."); u.focus(); return; }
      busy = true; go.disabled = true; say("wait", "Getting your code…");
      const { data, error } = await BB.sb.rpc("roblox_verify_start", { p_username: name }).then(r => r, e => ({ error: e }));
      busy = false; go.disabled = false;
      if (error) { say("bad", /function|schema/i.test(error.message || "") ? "Roblox verify isn't switched on yet. Try again later." : "Couldn't get a code: " + (error.message || "network error")); return; }
      if (!data || data.error) { say("bad", (data && data.error) || "Couldn't get a code."); return; }
      vid = data.id; code = data.code;
      say("", "");
      showCode(name);
    }

    async function check() {
      busy = true; go.disabled = true; go.classList.add("busy");
      say("wait", "Bloombot is reading your Roblox profile…");
      const stop = (kind, t) => { busy = false; go.disabled = false; go.classList.remove("busy"); say(kind, t); };
      const { data: r0, error } = await BB.sb.rpc("roblox_verify_check", { vid }).then(r => r, e => ({ error: e }));
      if (error) return stop("bad", "Couldn't check: " + (error.message || "network error"));
      if (r0 !== "ok" && r0 !== "verified") return stop("bad", r0 || "Couldn't check.");
      const t0 = Date.now();
      const poll = async () => {
        if (!back.isConnected) return;
        let r = null;
        try { ({ data: r } = await BB.sb.from("roblox_verifications").select("status,reason").eq("id", vid).single()); } catch (e) { /* retry */ }
        if (r && r.status === "verified") {
          done = true; busy = false; go.classList.remove("busy");
          try { localStorage.setItem("bb_acct_" + me, "has"); } catch (e) { /* ignore */ }
          say("ok", "Verified! Your Roblox account is linked to Bloombot.");
          go.textContent = "Done"; go.disabled = false; cancel.hidden = true;
          step2.querySelectorAll(".rv-other").forEach(x => x.remove());
          BB.toast("Your Roblox account is verified.", "ok", { title: "Roblox verified" });
          document.dispatchEvent(new CustomEvent("bb:roblox-verified"));
          if (opts.done) opts.done();
          return;
        }
        if (r && r.status === "failed") return stop("bad", r.reason || "Bloombot couldn't find the code.");
        if (Date.now() - t0 > 45000) return stop("wait", "Bloombot is busy or offline. Press Check again in a minute.");
        setTimeout(poll, 1500);
      };
      setTimeout(poll, 1200);
    }

    box.onsubmit = e => {
      e.preventDefault();
      if (busy) return;
      if (done) { close(); return; }
      if (vid) check(); else start();
    };
  };

  /* ── Connect Roblox (OAuth 2.0 + PKCE) ──────────────────────
     Roblox sends the player back to roblox-callback.html with a one-time code.
     The roblox-oauth edge function swaps it (with the client secret, which never
     reaches the browser), reads the verified Roblox id + username and queues it
     for the bot, which links it the same way as a verified About code. */
  const RBX = { client: "5599238111365011302", redirect: "https://bloombot-gtd.vercel.app/roblox-callback.html", key: "bb_rbx_oauth" };
  const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const rand = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
  BB.robloxConnect = async (opts = {}) => {
    const mode = opts.login ? "login" : "link", btn = opts.btn;
    const fail = text => {
      if (btn) { btn.disabled = false; btn.classList.remove("busy"); delete btn.dataset.leaving; }
      BB.toast(text, "bad", { title: "Couldn't connect Roblox" });
      return false;
    };
    if (mode === "link" && !BB.requireDiscord()) { if (opts.onBlocked) opts.onBlocked(); return false; }
    BB.leaving(btn);
    try {
      if (!window.crypto || !crypto.subtle || !crypto.getRandomValues) throw new Error("no-crypto");
      const state = rand(24), verifier = rand(48);
      const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
      const back = /roblox-callback/.test(location.pathname) ? "profile.html" : location.pathname.replace(/^\//, "") + location.search;
      try { sessionStorage.setItem(RBX.key, JSON.stringify({ state, verifier, back, mode, t: Date.now() })); }
      catch (e) { return fail("Your browser blocked site storage. Allow it and try again, or use a code in your Roblox About."); }
      const q = new URLSearchParams({
        client_id: RBX.client, redirect_uri: RBX.redirect, scope: "openid profile", response_type: "code",
        state, code_challenge: challenge, code_challenge_method: "S256",
      });
      location.href = "https://apis.roblox.com/oauth/v1/authorize?" + q;
      return true;
    } catch (e) {
      return fail("This browser can't log in with Roblox. Open the site in Chrome or Safari, or use a code in your Roblox About.");
    }
  };

  /* A login made with "Continue with Roblox" that has now connected Discord: link the Roblox
     account it was made with (the server reads it from the login, not from the browser). */
  async function robloxClaim(s) {
    const u = BB.user(s);
    if (!u.id || !u.robloxSignup || /roblox-callback/.test(location.pathname)) return;
    const key = "bb_rbx_claim_" + s.user.id;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch (e) { return; }
    try {
      const r = await fetch(C.url + "/functions/v1/roblox-oauth", {
        method: "POST",
        headers: { apikey: C.key, Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "claim" }),
      });
      const j = await r.json().catch(() => ({}));
      if (j.id) BB.toast("Bloombot is linking " + (j.username || "your Roblox account") + " to your account.", "ok", { title: "Roblox linked" });
    } catch (e) { /* tries again next visit */ }
  }

  /* roblox-callback.html: finish the connection. */
  function robloxCallback() {
    const box = document.getElementById("rcb");
    if (!box) return;
    const q = new URLSearchParams(location.search);
    const code = q.get("code"), state = q.get("state"), err = q.get("error");
    history.replaceState(null, "", location.pathname);   // the code is single-use; keep it out of history
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(RBX.key) || "null"); sessionStorage.removeItem(RBX.key); } catch (e) { /* storage blocked */ }
    const $ = id => document.getElementById(id);
    const back = (saved && typeof saved.back === "string" && /^[\w\-.?=&%][\w\-./?=&%]*$/.test(saved.back) && saved.back) || "profile.html";   // same-site page only
    $("rcb-back").href = back || "./";
    const show = (kind, title, text, retry) => {
      box.className = "panel rcb " + kind;
      $("rcb-h").textContent = title;
      $("rcb-t").textContent = text;
      $("rcb-retry").hidden = !retry;
      $("rcb-back").hidden = kind === "wait";
      if (codeLink) codeLink.hidden = !(kind === "bad" && saved && saved.mode !== "login");
    };
    $("rcb-retry").onclick = () => BB.robloxConnect({ login: !!(saved && saved.mode === "login") && !BB.session, btn: $("rcb-retry") });
    const codeLink = $("rcb-code");
    if (codeLink) codeLink.hidden = true;
    if (err) return show("bad", "Roblox wasn't connected", err === "access_denied" ? "You cancelled on Roblox. Nothing was changed." : "Roblox didn't finish the connection. Please try again.", true);
    if (!code || !saved || !state || state !== saved.state || Date.now() - saved.t > 15 * 60 * 1000)
      return show("bad", "That link ran out", "Start again from the Connect Roblox button.", true);
    let started = false;
    if (saved.mode === "login") {
      (async () => {
        show("wait", "Logging in with Roblox…", "Checking your Roblox account with Roblox.");
        let j = {};
        try {
          const r = await fetch(C.url + "/functions/v1/roblox-oauth", {
            method: "POST",
            headers: { apikey: C.key, "Content-Type": "application/json" },
            body: JSON.stringify({ mode: "login", code, verifier: saved.verifier }),
          });
          j = await r.json().catch(() => ({}));
          if (!r.ok && !j.error) j.error = r.status === 404 ? "Roblox login isn't switched on yet. Try again later." : "Something went wrong. Please try again.";
        } catch (e) { j = { error: "Network error. Check your connection and try again." }; }
        if (j.error || !j.token_hash) return show("bad", "You weren't logged in", j.error || "Something went wrong. Please try again.", true);
        const { error } = await BB.sb.auth.verifyOtp({ token_hash: j.token_hash, type: "magiclink" }).then(r => r, e => ({ error: e }));
        if (error) return show("bad", "You weren't logged in", "Couldn't finish logging in. Please try again.", true);
        show("ok", j.created ? "Welcome to Bloombot!" : "Logged in!", j.created
          ? "You're logged in with " + j.username + ". Connect Discord next to get your Bloombot account."
          : "You're logged in with " + j.username + ".", false);
        setTimeout(() => { location.href = back; }, j.created ? 2500 : 1200);
      })();
      return;
    }
    BB.onAuth(async sess => {
      if (started) return;
      if (!sess) return show("bad", "Log in first", "Log in to Bloombot, then connect Roblox again.", false);
      if (!BB.user(sess).id) return show("bad", "Connect Discord first", "Your Bloombot account is your Discord account. Connect Discord, then connect Roblox.", false);
      started = true;
      show("wait", "Connecting Roblox…", "Checking your Roblox account with Roblox.");
      let j = {};
      try {
        const { data: { session } } = await BB.sb.auth.getSession();
        const r = await fetch(C.url + "/functions/v1/roblox-oauth", {
          method: "POST",
          headers: { apikey: C.key, Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
          body: JSON.stringify({ code, verifier: saved.verifier }),
        });
        j = await r.json().catch(() => ({}));
        if (!r.ok && !j.error) j.error = r.status === 404 ? "Roblox login isn't switched on yet. Try again later." : "Something went wrong. Please try again.";
      } catch (e) { j = { error: "Network error. Check your connection and try again." }; }
      if (j.error || !j.id) return show("bad", "Roblox wasn't connected", j.error || "Something went wrong. Please try again.", true);
      $("rcb-t").textContent = "Bloombot is linking " + (j.username || "your account") + "…";
      const t0 = Date.now();
      const poll = async () => {
        let r = null;
        try { ({ data: r } = await BB.sb.from("roblox_verifications").select("status,reason,roblox_username").eq("id", j.id).single()); } catch (e) { /* retry */ }
        if (r && r.status === "verified") {
          try { localStorage.setItem("bb_acct_" + BB.user(sess).id, "has"); } catch (e) { /* ignore */ }
          show("ok", "Roblox connected!", (r.roblox_username || j.username) + " is now your verified Roblox account on Bloombot and in Discord.", false);
          BB.toast("Your Roblox account is verified.", "ok", { title: "Roblox verified" });
          document.dispatchEvent(new CustomEvent("bb:roblox-verified"));
          return;
        }
        if (r && r.status === "failed") return show("bad", "Roblox wasn't connected", r.reason || "Bloombot couldn't link it.", true);
        if (Date.now() - t0 > 60000) return show("wait", "Almost done", "Bloombot is busy or offline. It will link your account as soon as it's back.") || ($("rcb-back").hidden = false);
        setTimeout(poll, 1500);
      };
      setTimeout(poll, 800);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", robloxCallback);
  else robloxCallback();

  document.addEventListener("click", e => {
    if (e.target.closest("[data-login]")) { e.preventDefault(); BB.login(); return; }
    const acct = document.getElementById("acct");
    if (acct && !acct.contains(e.target)) acct.classList.remove("open");
    const links = document.getElementById("links");
    if (links && !e.target.closest("#burger") && !links.contains(e.target)) {
      links.classList.remove("open");
      const b = document.getElementById("burger");
      if (b) b.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      const acct = document.getElementById("acct");
      if (acct) acct.classList.remove("open");
    }
  });

  /* ── levels + ranks (same numbers as bot/leveling.py) ── */
  const EMO = id => "https://cdn.discordapp.com/emojis/" + id + ".png?size=96&quality=lossless";
  BB.RANKS = [
    { level: 1, name: "Seedling", color: "#8b95a1", icon: EMO("1548052374604484689") },
    { level: 5, name: "Sprout", color: "#c7834a", icon: EMO("1548052510328234064") },
    { level: 10, name: "Bloom", color: "#d0c8c6", icon: EMO("1548052388810850334") },
    { level: 20, name: "Blossom", color: "#6fb2ff", icon: EMO("1548052382448099408") },
    { level: 35, name: "Grove", color: "#e63c37", icon: "img/rank_grove.png" },
    { level: 50, name: "Ancient Tree", color: "#ffc447", icon: EMO("1548052475964039189") },
  ];
  BB.xpForNext = lv => 3 * lv * lv + 30 * lv + 60;  /* must match xp_for_next in the bot (bot/leveling.py) */
  /* total XP -> { level, into, need, total } */
  BB.levelFromXp = xp => {
    let level = 1, rest = Math.max(0, Math.floor(Number(xp) || 0));
    while (rest >= BB.xpForNext(level) && level < 1000) { rest -= BB.xpForNext(level); level++; }
    return { level, into: rest, need: BB.xpForNext(level), total: Math.max(0, Math.floor(Number(xp) || 0)) };
  };
  BB.xpAtLevel = lv => { let t = 0; for (let i = 1; i < lv; i++) t += BB.xpForNext(i); return t; };
  BB.rankFor = lv => BB.RANKS.reduce((r, x) => (lv >= x.level ? x : r), BB.RANKS[0]);
  /* The site owner (Marcel) shows an "Owner" rank instead of the level rank, everywhere a rank is shown.
     Only a label: every owner-only action is checked by Supabase (is_site_owner). */
  /* Who the owners are comes from Supabase (site_owner_ids in sql/owner-banner.sql), so everyone
     sees the rank; your own is_site_owner() is added too, so it works for you before that SQL runs.
     The list is remembered for the next visit so the rank shows straight away. */
  BB.OWNER_IDS = new Set();
  try { (JSON.parse(localStorage.getItem("bb_owners") || "[]") || []).forEach(x => BB.OWNER_IDS.add(String(x))); } catch (e) { /* none yet */ }
  BB.isOwnerId = id => !!id && BB.OWNER_IDS.has(String(id));
  let ownersP = null, ownersFor = null;
  BB.ownersReady = () => {
    const u = BB.session && BB.user(BB.session), k = (u && u.id) || "";
    if (ownersP && ownersFor === k) return ownersP;
    ownersFor = k;
    ownersP = (async () => {
      if (!BB.sb) return BB.OWNER_IDS;
      let ids = null;
      try {
        const { data, error } = await BB.sb.rpc("site_owner_ids");
        if (!error && Array.isArray(data)) ids = new Set(data.map(String));
      } catch (e) { /* not set up yet */ }
      if (!ids) ids = new Set(BB.OWNER_IDS);
      if (k) {
        try {
          const data = await BB.ownerCheck();
          if (data === true) ids.add(String(k)); else if (data === false) ids.delete(String(k));
        } catch (e) { /* keep what we have */ }
      }
      BB.OWNER_IDS = ids;
      try { localStorage.setItem("bb_owners", JSON.stringify([...ids])); } catch (e) { /* this page only */ }
      return ids;
    })();
    return ownersP;
  };
  BB.OWNER_RANK = { level: 0, name: "Owner", color: "#b98bff", icon: "img/crown.png", owner: true };
  BB.rankOf = (lv, id) => (BB.isOwnerId(id) ? BB.OWNER_RANK : BB.rankFor(lv || 1));
  BB.rankTag = (lv, id) => {
    const r = BB.rankOf(lv, id);
    const t = BB.el("a", "p-tag rank-tag");
    t.href = "levels.html";
    t.dataset.page = "";
    t.style.setProperty("--rk", r.color);
    if (r.owner) t.classList.add("owner");
    else if (r.level >= 50) t.classList.add("ancient");
    const i = BB.el("img"); i.alt = ""; i.src = r.icon;
    i.onerror = () => { if (i.src.indexOf("img/shield.png") < 0) i.src = "img/shield.png"; };
    t.append(i, BB.el("span", null, r.name));
    t.title = r.owner ? "Owner of Bloombot" + (lv ? " · Level " + lv : "") : r.name + " rank · Level " + (lv || 1);
    return t;
  };

  /* Staff ranks (Mod, Support, ...). A bot admin sets them in /admin; the bot fills
     profiles.staff_rank. Keys match bot/staff_ranks.py and sql/staff-ranks.sql. */
  BB.STAFF_RANKS = {
    mod: { name: "Mod", color: "#4d94ff" },
    trial_mod: { name: "Trial Mod", color: "#9bdc06" },
    lead_support: { name: "Lead Support", color: "#c27bff" },
    support: { name: "Support", color: "#3fd0ff" },
    strat_maker: { name: "Strat Maker", color: "#e6c400" },
    contributor: { name: "Contributor", color: "#ff8a1a" },
  };
  BB.staffTag = p => {
    const r = p && BB.STAFF_RANKS[p.staff_rank];
    if (!r) return null;
    const t = BB.el("span", "p-tag staff-tag");
    t.style.setProperty("--st", r.color);
    const i = BB.el("img"); i.alt = ""; i.src = "img/staff_" + p.staff_rank + ".png";
    /* sized on the image itself too: the file is 96px, and a browser still holding an
       older stylesheet (without .staff-tag img) showed it at full size */
    i.width = i.height = 16;
    i.style.cssText = "width:16px;height:16px;flex:none;object-fit:contain";
    t.append(i, BB.el("span", null, r.name));
    t.title = r.name + " · Bloombot staff";
    return t;
  };

  /* Boosting the official Bloombot Discord server (the bot fills profiles.booster_since). */
  BB.boosterTag = p => {
    if (!p || !p.booster_since) return null;
    const t = BB.el("a", "p-tag boost-tag");
    t.href = "https://discord.gg/tGuXfcJxwf"; t.target = "_blank"; t.rel = "noopener";
    const i = BB.el("img"); i.alt = ""; i.src = "img/gem.png";
    t.append(i, BB.el("span", null, "Server Booster"));
    const d = new Date(p.booster_since);
    t.title = "Boosting the Bloombot server" + (isNaN(d) ? "" : " since " + d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }));
    return t;
  };

  /* ── profile banners (Profile settings → Banner; table profile_banners) ── */
  BB.BANNERS = [
    ["auto", "Surprise me"], ["green", "Grass"], ["blue", "Sky"], ["purple", "Mythic"],
    ["red", "Brick"], ["orange", "Sunset"], ["yellow", "Gold"], ["ocean", "Ocean"], ["candy", "Candy"],
    ["night", "Night"], ["rainbow", "Rainbow"],
    ["aurora", "Aurora", 5], ["lava", "Lava", 10], ["galaxy", "Galaxy", 20], ["royal", "Royal", 35], ["ancient", "Ancient", 50],
  ];
  /* event banners: [colour, name, doors needed]. Unlocked on the advent page and
     saved by adv_set_banner (sql/advent.sql), which checks the doors again. */
  BB.EVENT_BANNERS = [["xmas", "Advent", 12], ["xmasgold", "Golden Advent", 24]];
  /* only for the site owner; saved by owner_set_banner (sql/owner-banner.sql), which checks is_site_owner */
  BB.OWNER_BANNERS = [["cosmic", "Cosmic"]];
  /* banner colour -> level it unlocks at (checked again by set_my_banner) */
  BB.bannerLevel = color => ((BB.BANNERS.find(b => b[0] === color) || [])[2] || 0);
  const AUTO = ["blue", "green", "purple", "orange", "ocean", "candy"];
  /* key = colour, optionally + "-weld" (default texture is studs) */
  BB.bannerParts = key => {
    const m = String(key || "auto").match(/^(.*?)(?:-(studs|weld))?$/);
    return { color: BB.BANNERS.concat(BB.EVENT_BANNERS, BB.OWNER_BANNERS).some(b => b[0] === m[1]) ? m[1] : "auto", tex: m[2] || "studs" };
  };
  BB.bannerKey = (color, tex) => tex === "weld" ? color + "-weld" : color;
  BB.paintBanner = (node, key, id) => {
    const parts = BB.bannerParts(key);
    node.dataset.tex = parts.tex;
    let k = parts.color;
    if (k === "auto") k = AUTO[[...String(id || "0")].reduce((a, c) => a + c.charCodeAt(0), 0) % AUTO.length];
    node.dataset.banner = k;
    /* Cosmic moves on its own layers (nebula, galaxy, three star sets, a shooting star), each turned,
       slid or faded by the GPU, so the banner itself is never repainted while it animates */
    if (node instanceof Element) {
      const fx = node.querySelector(":scope > .cos-fx");
      if (k === "cosmic" && !fx) {
        const box = BB.el("span", "cos-fx");
        box.setAttribute("aria-hidden", "true");
        const sh = BB.el("i", "shoot");
        sh.append(BB.el("b"));
        box.append(BB.el("i", "neb"), BB.el("i", "gal"), BB.el("i", "s1"), BB.el("i", "s2"), BB.el("i", "s3"), sh);
        node.prepend(box);
      } else if (k !== "cosmic" && fx) fx.remove();
    }
    return k;
  };
  const bannerCache = {};
  /* strict: null instead of "auto" when the banner couldn't be read (so callers can keep what they show) */
  BB.getBanner = async (id, strict) => {
    const fail = strict ? null : "auto";
    if (!id || !BB.sb || !BB.session) return fail;
    if (bannerCache[id]) return bannerCache[id];
    try {
      const { data, error } = await BB.sb.from("profile_banners").select("banner").eq("discord_id", id).maybeSingle();
      if (error) return fail;
      return (bannerCache[id] = (data && data.banner) || "auto");
    } catch (e) { return fail; }
  };
  BB.setBanner = async key => {
    const c = BB.bannerParts(key).color;
    const fn = BB.OWNER_BANNERS.some(b => b[0] === c) ? "owner_set_banner" : BB.EVENT_BANNERS.some(b => b[0] === c) ? "adv_set_banner" : "set_my_banner";
    const { error } = await BB.sb.rpc(fn, { b: key });
    if (!error) { bannerCache[BB.user(BB.session).id] = key; BB.applyBannerTheme().then(btTell); }
    return error;
  };
  /* ── Match my banner: the whole site in the colours of your profile banner ── */
  BB.bannerThemeOn = () => { try { return localStorage.getItem("bb_bantheme") === "1"; } catch (e) { return false; } };
  BB.applyBannerTheme = async () => {
    const root = document.documentElement, u = BB.session && BB.user(BB.session);
    if (!BB.bannerThemeOn() || !u || !u.id) { delete root.dataset.bt; return; }
    const key = await BB.getBanner(u.id, true);
    /* couldn't read it (still logging in, network blip): keep the colours from last time
       instead of flashing "Surprise me", and try again in a moment */
    if (key == null) { clearTimeout(BB._btRetry); BB._btRetry = setTimeout(BB.applyBannerTheme, 1500); return; }
    const k = BB.paintBanner({ dataset: {} }, key, u.id);
    if (!BB.bannerThemeOn()) return;
    root.dataset.bt = k;
    try { localStorage.setItem("bb_bantheme_k", k); } catch (e) { /* this page only */ }
  };
  /* The phone's browser bar takes a dark (or light) tint of the banner too */
  const tintBar = () => {
    const root = document.documentElement, m = document.querySelector('meta[name="theme-color"]');
    if (!m) return;
    const light = root.getAttribute("data-theme") === "light", base = light ? "#eef3f8" : "#13151b";
    const a = root.dataset.bt ? getComputedStyle(root).getPropertyValue("--bta").trim() : "";
    if (!/^#[0-9a-f]{6}$/i.test(a)) { m.setAttribute("content", base); return; }
    const hex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)), x = hex(base), y = hex(a), k = light ? 0.18 : 0.28;
    m.setAttribute("content", "#" + x.map((v, i) => Math.round(v * (1 - k) + y[i] * k).toString(16).padStart(2, "0")).join(""));
  };
  /* The theme's particles in each hero (style.css .bt-fx): added while a banner theme is on */
  const fxSync = () => {
    const on = !!document.documentElement.dataset.bt;
    document.querySelectorAll(".hero").forEach(h => {
      let fx = h.querySelector(":scope > .bt-fx");
      if (on && !fx) {
        fx = BB.el("div", "bt-fx");
        fx.setAttribute("aria-hidden", "true");
        const sh = BB.el("i", "shoot");
        sh.append(BB.el("b"));
        fx.append(BB.el("i", "a"), BB.el("i", "b"), BB.el("i", "c"), sh);
        h.prepend(fx);
      } else if (!on && fx) fx.remove();
    });
  };
  try {
    new MutationObserver(() => { tintBar(); fxSync(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-bt", "data-theme"] });
    tintBar();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fxSync); else fxSync();
  } catch (e) { /* old browser: the bar keeps the site colour */ }
  /* Switches and swatches that show the setting (account menu, profile); a watcher returns false to stop */
  const btWatch = new Set();
  BB.onBannerTheme = fn => { btWatch.add(fn); };
  const btTell = () => btWatch.forEach(fn => { try { if (fn() === false) btWatch.delete(fn); } catch (e) { btWatch.delete(fn); } });
  /* Cross-fade the whole page into the new colours (gradients can't be transitioned in CSS) */
  const btSwap = async fn => {
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return fn();
    try { await document.startViewTransition(fn).updateCallbackDone; } catch (e) { /* skipped: the change still happened */ }
  };
  BB.setBannerTheme = async on => {
    try { localStorage.setItem("bb_bantheme", on ? "1" : "0"); } catch (e) { /* this page only */ }
    const u = BB.session && BB.user(BB.session);
    if (on && u) await BB.getBanner(u.id);       /* fetch first, so the fade doesn't wait on the network */
    await btSwap(() => { if (!on) delete document.documentElement.dataset.bt; return BB.applyBannerTheme(); });
    btTell();
  };
  /* Live preview while picking a banner (the profile page), before it is saved */
  BB.previewBannerTheme = key => {
    const u = BB.session && BB.user(BB.session), root = document.documentElement;
    if (!BB.bannerThemeOn() || !u) return;
    const k = BB.paintBanner({ dataset: {} }, key, u.id);
    if (root.dataset.bt !== k) btSwap(() => { root.dataset.bt = k; });
  };
  BB.onAuth(() => { BB.applyBannerTheme(); });

  /* ── "Message on Bloombot" card for a trader's profile (page and popup) ──
     Starts with a plain Message button, then asks dm_can_message whether a
     chat is possible and says so in one line, so nobody types into a dead end. */
  const DM_STATE = {
    ok: ["Open chat", "You've talked before. Pick up where you left off.", true],
    new: ["Message", "Private chat on Bloombot. Pictures unlock once they reply.", true],
    wait_reply: ["Open chat", "You've sent 3 messages. You can send more once they reply.", true],
    you_blocked: ["Open chat", "You blocked them. Open the chat to unblock.", true],
    closed: ["Message", "Not taking new messages right now.", false],
    verified_only: ["Get verified", "Only takes new chats from verified Roblox accounts.", true, "profile.html#edit"],
    no_user: ["Message", "They haven't set up Bloombot yet, so they can't get messages.", false],
    banned: ["Message", "You can't send messages right now.", false],
    profile: ["Set up account", "Create your Bloombot account to message traders.", true, "profile.html#edit"],
    discord: ["Connect Discord", "Messages use your Discord login.", true, null],
  };
  BB.dmCard = (id, name, opts = {}) => {
    const el = BB.el;
    const box = el("div", "pdm" + (opts.compact ? " sm" : ""));
    const ic = el("span", "pdm-ic");
    const ii = el("img"); ii.src = "img/envelope.png"; ii.alt = "";
    ic.append(ii);
    const t = el("div", "pdm-t");
    const nm = BB.plain(name || "") || "this trader";
    const hint = el("span", "pdm-h", DM_STATE.new[1]);
    t.append(el("strong", null, "Message " + nm), hint);
    const go = el("a", "brick green sm pdm-go");
    const label = el("span", null, "Message");
    go.append(label);
    go.href = "messages.html?to=" + encodeURIComponent(id);
    if (opts.onGo) go.addEventListener("click", opts.onGo);
    box.append(ic, t, go);
    const set = key => {
      const [btn, text, can, href] = DM_STATE[key] || DM_STATE.new;
      label.textContent = btn;
      hint.textContent = text;
      box.dataset.state = key;
      box.classList.toggle("off", !can);
      if (!can) { go.removeAttribute("href"); go.setAttribute("aria-disabled", "true"); go.tabIndex = -1; }
      if (href) go.href = href;
      if (href === null) {
        go.removeAttribute("href");
        go.setAttribute("role", "button");
        go.tabIndex = 0;
        go.onclick = e => { e.preventDefault(); BB.requireDiscord(); };
        go.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); BB.requireDiscord(); } };
      }
    };
    const u = BB.session && BB.user(BB.session);
    if (!u || !u.id) { set("discord"); return box; }
    BB.sb.rpc("dm_can_message", { p_other: id }).then(({ data, error }) => {
      if (!error) { set(data); return; }
      const code = (String(error.message || "").match(/dm:([a-z_]+)/) || [])[1];
      if (code === "profile" || code === "banned") set(code);
    }).catch(() => {});
    return box;
  };

  /* Stat tiles shared by the profile popup and the profile page: [value, label, colour, icon, id?] */
  /* plain: one quiet strip with coloured numbers (the profile popup) instead of welds */
  const STAT_INK = { "g-yellow": "#f5c83c", "g-blue": "#4cc6f5", "g-purple": "#c08bff", "g-green": "#5be08b", "g-orange": "#ffa94d" };
  BB.statRow = (list, opts = {}) => {
    const row = BB.el("div", "upop-stats" + (opts.plain ? " plain" : ""));
    list.forEach(([v, l, g, ic, id]) => {
      const s = BB.el("div", opts.plain ? "ust" : "weld " + g);
      if (opts.plain) s.style.setProperty("--c", STAT_INK[g] || "var(--text)");
      const i = BB.el("img"); i.alt = ""; i.src = "img/" + ic + ".png";
      const t = BB.el("span", "st-t");
      const n = BB.el("strong", null, String(v));
      const lb = BB.el("span", null, l);
      if (id) { n.id = id; lb.id = id + "-l"; }
      t.append(n, lb);
      s.append(i, t);
      row.append(s);
    });
    return row;
  };
  /* Account pill (Discord / Roblox / private server). pic: a Roblox avatar shown instead of the icon. */
  BB.accPill = (kind, label, val, href, pic) => {
    const a = BB.el(href ? "a" : "span", "acc " + kind);
    const icons = { discord: "discord_stud_white", roblox: "rbx_stud", google: "google_stud" };
    if (icons[kind]) {
      const aic = BB.el("img", "acc-ic");
      aic.alt = "";
      aic.src = "img/" + icons[kind] + ".png";
      const safe = pic && BB.safeUrl(pic);
      if (safe) {
        aic.className = "acc-ic acc-pic";
        aic.src = safe;
        aic.onerror = () => { aic.onerror = null; aic.className = "acc-ic"; aic.src = "img/" + icons[kind] + ".png"; };
      }
      a.append(aic);
    }
    if (href) { a.href = href; a.target = "_blank"; a.rel = "noopener nofollow"; }
    const t = BB.el("span", "acc-t");
    t.append(BB.el("em", null, label), BB.el("strong", null, val));
    a.append(t);
    if (href) a.append(BB.el("span", "acc-go", "↗"));
    return a;
  };

  /* ── profile popup: opens a player's profile on top of the current page ── */
  let popOpen = null;
  BB.openProfile = async (id, hint = {}) => {
    id = String(id || "");
    if (!BB.isId(id)) return;
    const el = BB.el;
    if (popOpen) popOpen(true);
    const opener = document.activeElement;
    const back = el("div", "wm-back upop-back");
    const box = el("div", "upop");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", (hint.name || "Player") + "'s profile");
    box.tabIndex = -1;
    const banner = el("div", "upop-ban pban");
    BB.paintBanner(banner, bannerCache[id] || "auto", id);
    const x = el("button", "upop-x");
    x.type = "button";
    x.setAttribute("aria-label", "Close profile");
    x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M7 7l10 10M17 7 7 17"/></svg>';
    const body = el("div", "upop-body");
    const foot = el("div", "upop-foot");
    box.append(banner, x, body);
    back.append(box);
    document.body.append(back);
    document.documentElement.classList.add("upop-lock");
    const img = (src, cls) => {
      const i = el("img", cls);
      i.alt = "";
      i.src = BB.safeUrl(src) || "img/flower.png";
      i.onerror = () => { if (i.src.indexOf("img/flower.png") < 0) i.src = "img/flower.png"; };
      return i;
    };
    const close = quick => {
      if (!back.isConnected) return;
      popOpen = null;
      document.removeEventListener("keydown", key);
      /* Keep the page locked when the profile was opened over another window (an open trade ad). */
      if (!document.querySelector(".wm-back:not(.upop-back)")) document.documentElement.classList.remove("upop-lock");
      if (quick) back.remove();
      else { back.classList.add("out"); setTimeout(() => back.remove(), 180); }
      if (opener && opener.focus && !quick) opener.focus({ preventScroll: true });
    };
    popOpen = close;
    const key = e => {
      if (e.key === "Escape" && [...document.querySelectorAll(".wm-back")].pop() === back) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
      if (e.key === "Tab") {
        const f = [...box.querySelectorAll("a[href],button:not([disabled])")];
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener("keydown", key);
    back.addEventListener("click", e => { if (e.target === back) close(); });
    x.onclick = () => close();
    setTimeout(() => x.focus({ preventScroll: true }), 30);

    /* header: avatar on the banner edge, name beside it, tags underneath */
    const top = el("div", "upop-top");
    const avs = el("div", "upop-avs");
    avs.append(img(hint.avatar, "upop-av"));
    const name = el("h2", "upop-name", hint.name || "Loading…");
    top.append(avs, name);
    const tags = el("div", "p-tags");
    body.append(top, tags, el("div", "upop-sk"));

    if (!BB.session) {
      body.querySelector(".upop-sk").remove();
      const p = el("p", "hint upop-note", "Log in with Discord to see player profiles.");
      const b = el("button", "brick discord sm", "Log in with Discord");
      b.type = "button";
      b.onclick = () => BB.login();
      const acts = el("div", "upop-acts"); acts.append(b);
      body.append(p, acts);
      return;
    }
    const isMe = BB.user(BB.session).id === id;
    let p = null, ads = [], strs = [];
    try {
      BB.getBanner(id).then(k => BB.paintBanner(banner, k, id));
      const [a, b, c] = await Promise.all([
        BB.sb.from("profiles").select("*").eq("discord_id", id).maybeSingle(),
        BB.sb.from("trade_ads").select("id,content,created_at,expires_at").eq("discord_id", id).order("created_at", { ascending: false }).limit(10),
        BB.sb.from("strategies").select("id,title,category").eq("author_id", id).order("id", { ascending: false }).limit(10),
      ]);
      p = a.data; ads = (b.data || []).filter(r => !r.expires_at || new Date(r.expires_at) > Date.now()); strs = c.data || [];
    } catch (err) { /* show what we have */ }
    if (!back.isConnected) return;
    body.querySelector(".upop-sk").remove();
    if (isMe && !p) p = { discord_name: BB.user(BB.session).name, discord_avatar: BB.user(BB.session).avatar };
    const nm = (p && p.discord_name) || hint.name || "Unknown player";
    name.textContent = nm;
    box.setAttribute("aria-label", nm + "'s profile");
    if (p && p.discord_avatar) avs.firstChild.src = BB.safeUrl(p.discord_avatar) || avs.firstChild.src;
    if (p && p.registered_at) tags.append(el("span", "p-tag", "Joined " + new Date(p.registered_at).toLocaleDateString(undefined, { month: "short", year: "numeric" })));
    await BB.ownersReady();
    const owner = !!(p && BB.isOwnerId(p.discord_id));
    if (p && (p.level || owner)) tags.append(BB.rankTag(p.level, p.discord_id));
    const staffTag = BB.staffTag(p);
    if (staffTag) tags.append(staffTag);
    if (p && p.roblox_name) tags.append(BB.robloxTag(p));
    const boostTag = BB.boosterTag(p);
    if (boostTag) tags.append(boostTag);
    if (isMe) tags.append(el("span", "p-tag you", "You"));
    if (owner) name.classList.add("owner-name");
    else if (p && p.level >= 50) name.classList.add("ancient-name");
    if (p && p.roblox_name && p.roblox_verified) name.append(BB.verifiedBadge());
    if (p && (p.level >= 20 || owner)) box.classList.add("rk-ring");
    box.classList.toggle("rk-owner", owner);
    if (p && (p.level || owner)) box.style.setProperty("--rk", BB.rankOf(p.level, p.discord_id).color);

    if (!p || (!p.roblox_name && !isMe)) body.append(el("p", "hint upop-note", "This player hasn't linked a Roblox account to Bloombot yet."));
    body.append(BB.statRow([
      [p && p.level ? p.level : "–", "Level", "g-yellow", "medal_gold"],
      [ads.length, ads.length === 1 ? "Trade ad" : "Trade ads", "g-blue", "swap"],
      [strs.length, strs.length === 1 ? "Strategy" : "Strategies", "g-purple", "bullseye"],
    ], { plain: true }));
    if (p && p.description) {
      const d = el("div", "upop-sec p-about");
      d.append(el("h3", "upop-h", "About me"), BB.md(p.description, { cls: "p-desc" }));
      body.append(d);
    }

    /* How to reach them: a Bloombot chat first, their accounts after. */
    if (!isMe && p) body.append(BB.dmCard(id, nm, { compact: true, onGo: () => close(true) }));
    const accs = el("div", "upop-accs");
    if (!isMe) accs.append(BB.accPill("discord", "Discord", "Open profile", "https://discord.com/users/" + id));
    accs.append(p && p.roblox_name ? BB.accPill("roblox", "Roblox", p.roblox_name, BB.safeUrl(p.roblox_url), p.roblox_avatar) : BB.accPill("roblox", "Roblox", "Not linked", null));
    body.append(accs);

    if (ads.length) {
      const s = el("div", "upop-sec");
      const h = el("div", "upop-sh");
      const all = el("a", null, "All ads →"); all.href = isMe ? "trades.html?mine=1" : "trades.html";
      h.append(el("h3", "upop-h", "Live trade ads"), all);
      s.append(h);
      ads.slice(0, 3).forEach(a => {
        const c = el("div", "upop-ad");
        c.append(BB.md(a.content, { cls: "tc-text" }), el("span", "upop-ago", BB.ago(a.created_at)));
        s.append(c);
      });
      body.append(s);
    }
    if (strs.length) {
      const s = el("div", "upop-sec");
      s.append(el("h3", "upop-h", "Strategies"));
      const l = el("div", "upop-strs");
      strs.slice(0, 4).forEach(st => {
        const a = el("a", "upop-str");
        a.href = "strategies.html#s-" + st.id;
        const t = el("strong"); BB.mdInline(t, st.title);
        a.append(t, el("span", null, (st.category || "").replace("-", " ")));
        a.onclick = () => close(true);
        l.append(a);
      });
      s.append(l);
      body.append(s);
    }

    /* footer stays in view while the popup scrolls: this is the short version, the full page has everything */
    const link = location.origin + location.pathname.replace(/[^/]*$/, "profile.html") + "?id=" + encodeURIComponent(id);
    const cp = BB.copyLinkBtn(link, "Bloombot profile");
    cp.classList.add("upop-cp");
    foot.append(cp);
    if (isMe) {
      const e = el("a", "brick dark sm", "Edit"); e.href = "profile.html#edit";
      foot.append(e);
    }
    /* the chat button above is the main action; the full profile is the quieter one then */
    const full = el("a", "brick " + (isMe || !p ? "green" : "dark") + " sm upop-full", "Open full profile"); full.href = "profile.html?id=" + encodeURIComponent(id); full.dataset.page = "";
    foot.append(full);
    box.append(foot);
  };

  /* Any link to a profile opens the popup instead (Ctrl/middle click still opens the page). */
  document.addEventListener("click", e => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href^="profile.html"]');
    if (!a || a.hasAttribute("data-page") || !BB.sb) return;
    const u = new URL(a.href, location.href);
    if (u.hash === "#edit") return;
    const id = u.searchParams.get("id") || (BB.session && BB.user(BB.session).id);
    if (!BB.isId(id)) return;
    e.preventDefault();
    const acct = document.getElementById("acct");
    if (acct) acct.classList.remove("open");
    const av = a.querySelector("img");
    const nm = a.dataset.name || (a.querySelector("strong, span:not(.me-view):not(.me-meta)") || {}).textContent;
    e.stopPropagation();
    const qs = a.closest(".qs-wrap");
    if (qs) qs.dispatchEvent(new MouseEvent("mousedown", { bubbles: false }));
    BB.openProfile(id, { name: nm && nm.trim(), avatar: av && av.src });
  }, true);

  function init() {
    const burger = document.getElementById("burger");
    if (burger) burger.onclick = () => {
      const open = document.getElementById("links").classList.toggle("open");
      const acct = document.getElementById("acct");
      if (open && acct) acct.classList.remove("open");
      burger.setAttribute("aria-expanded", String(open));
    };
    if (!window.supabase || !C.url) { setSession(null); return; }
    /* js/captcha.js: a risky action Supabase stops with "captcha:required" gets a check, then goes through */
    BB.sb = window.supabase.createClient(C.url, C.key, window.BBCaptcha ? { global: { fetch: window.BBCaptcha.wrapFetch(() => BB.sb, C.key) } } : undefined);
    BB.sb.auth.onAuthStateChange((event, s) => {
      if (event === "TOKEN_REFRESHED" && BB.ready) { BB.session = s; return; }
      setTimeout(() => setSession(s), 0);
    });
    const p = new URLSearchParams(location.hash.slice(1) + "&" + location.search.slice(1));
    /* Only our own wording: the link's text could say anything. */
    const err = /roblox-callback/.test(location.pathname) ? "" : p.get("error_description") || "";
    if (err) BB.loginError = /already|exists|linked/i.test(err) ? "That Discord account already has its own Bloombot login. Log in with Discord instead." : "Login didn't finish. Please try again.";
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

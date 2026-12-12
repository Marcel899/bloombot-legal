/* Trade offers ("Make an offer"): a small calculator dialog that sends a structured
   offer as a Bloombot message, and the offer card shown in chats with Accept /
   Counter / Decline. Saved through dm_offer_send / dm_offer_respond (sql/offers.sql).
   Used on trades.html (button on each ad) and messages.html (cards, counters). */
(() => {
  const { el } = BB;
  const FAIR = 0.05;              // same as the trade calculator
  const MAX = 15;
  const ERR = {
    "dm:login": "Log in to make offers.",
    "dm:banned": "You can't send messages right now.",
    "dm:profile": "Create your Bloombot account first.",
    "dm:no_user": "This trader isn't on Bloombot yet.",
    "dm:you_blocked": "You blocked this trader. Unblock them first.",
    "dm:closed": "This trader isn't taking new messages.",
    "dm:verified_only": "This trader only takes new chats from verified Roblox accounts.",
    "dm:wait_reply": "Wait for a reply before sending more.",
    "dm:slow": "Slow down a little.",
    "dm:new_limit": "You started a lot of new chats today. Try again tomorrow.",
    "dm:duplicate": "You just sent that offer.",
    "dm:bad_offer": "One of those units isn't on the value list.",
    "dm:offer_gone": "That offer was already answered.",
    "dm:not_found": "That offer is gone.",
    "dm:bad_word": "That breaks the chat rules.",
  };
  const codeOf = e => (String((e && e.message) || e || "").match(/dm:[a-z_]+/) || [])[0];
  BB.offerError = e => ERR[codeOf(e)] || "Something went wrong. Try again.";

  let vals = null, byName = new Map(), byIcon = new Map(), nameRe = null;
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  async function load() {
    if (vals) return vals;
    const [list, extras] = await Promise.all([BB.loadValues(), BB.extraUnits()]);
    if (vals) return vals;
    const got = list.filter(v => v.name && v.category !== "gamepasses");
    got.forEach(v => {
      byName.set(v.name.toLowerCase(), v);
      const id = (String(v.icon_url || "").match(/emojis\/(\d{15,22})/) || [])[1];
      if (id) byIcon.set(id, v);
    });
    /* Units not on the value list yet still show in ads (not offered: they have no value). */
    for (const x of extras) if (!byName.has(x.name.toLowerCase())) byName.set(x.name.toLowerCase(), x);
    const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(esc);
    nameRe = new RegExp("(?<![a-z0-9])(?:(bulk)\\s+)?(?:(\\d{1,3})\\s*x\\s*)?(" + names.join("|") + ")s?(?:\\s*x\\s*(\\d{1,3}))?(?![a-z0-9])", "gi");
    vals = got;
    return vals;
  }
  /* The units mentioned in a piece of text (unit emojis or names), with amounts. */
  function units(text) {
    const got = new Map();
    const add = (it, q, b) => { const r = got.get(it.name) || { item: it, qty: 0 }; r.qty = Math.min(999, r.qty + Math.max(1, parseInt(q) || 1)); if (b) r.bulk = true; got.set(it.name, r); };
    const rest = String(text || "").replace(/(?:(bulk)\s+)?(?:(\d{1,3})\s*x\s*)?<a?:(\w{2,32}):(\d{15,22})>(?:\s*x\s*(\d{1,3}))?/gi, (m, b, q1, nm, id, q2) => {
      /* Hand-added bot icons are named like "local_frostfang_root_v2". */
      const it = byIcon.get(id) || byName.get(nm.replace(/^local_/i, "").replace(/_v\d+$/i, "").replace(/_/g, " ").toLowerCase());
      if (it) add(it, q1 || q2, b);
      return " ";
    });
    if (nameRe) rest.replace(nameRe, (m, b, q1, nm, q2) => { const it = byName.get(nm.toLowerCase()); if (it) add(it, q1 || q2, b); return " "; });
    return [...got.values()];
  }
  /* A trade ad's two sides: what the poster has (you'd get) and what they want (you'd give).
     "Trading X for Y", "X for offers", "Trading X LF Y NLF Z" (NLF units come back as `nlf`). */
  BB.adSides = async content => { await load(); return sidesOf(content); };
  /* Same, without waiting: null until the value list is in (BB.offerLoad()). */
  BB.adSidesNow = content => vals ? sidesOf(content) : null;
  /* "NLF: tesla" / "not looking for tesla" up to the next LF or line end: units they won't take. */
  const NLF_RE = /\b(?:NLF|not\s+looking\s+for)\b:?([^\n]*?)(?=\b(?:LF|looking\s+for)\b|\n|$)/gi;
  function sidesOf(content) {
    const raw = String(content || "").replace(/\*\*|__/g, "");
    let nlfText = "";
    const t = raw.replace(NLF_RE, (m, g) => { nlfText += " " + g; return " "; });
    const s = sides(t);
    s.nlf = nlfText.trim() ? units(nlfText) : [];
    return s;
  }
  function sides(t) {
    const lf = t.search(/\b(?:LF|looking for)\b/i);
    if (lf >= 0) {
      const after = t.slice(lf).replace(/^\S+(?:\s+for)?/i, "");
      return { have: units(t.slice(0, lf)), want: units(after), haveText: t.slice(0, lf), wantText: after, lf: true };
    }
    const m = t.match(/^(.*?)\s+for\s+(.*)$/is);
    if (m) {
      const have = units(m[1]), want = units(m[2]);
      /* "Trading silver burrow for push, terrawood, grapes": a "Trading …" ad whose first part
         names no unit we know is listing what they trade away, so those units are theirs. */
      if (!have.length && want.length && /^\s*(?:i'?m\s+)?(?:trading|selling|offering|ft)\b/i.test(m[1]))
        return { have: units(t), want: [], haveText: t, wantText: "" };
      return { have, want, haveText: m[1], wantText: m[2] };
    }
    return { have: units(t), want: [], haveText: t, wantText: "" };
  }

  const total = side => side.reduce((n, r) => n + (r.item.est > 0 ? r.item.est * r.qty : 0), 0);
  /* Verdict for whoever is reading: giving g, getting r. */
  function verdict(g, r) {
    if (!(g > 0) || !(r > 0)) return null;
    const share = (r - g) / g, pct = Math.round(Math.abs(share) * 100);
    const kind = Math.abs(share) <= FAIR ? "fair" : share > 0 ? "win" : "lose";
    return { kind, pct, text: kind === "fair" ? "Fair trade" : kind === "win" ? "Win for you · +" + pct + "%" : "Loss for you · −" + pct + "%" };
  }
  const toRows = list => (list || []).map(x => ({ item: byName.get(String(x.name).toLowerCase()) || { name: x.name, est: 0 }, qty: x.qty || 1 }));

  /* ── the dialog ── */
  BB.offerDialog = async ({ to, name, give = [], get = [], replyTo = null, ad = null, onSent } = {}) => {
    if (!BB.session) { BB.login(); return; }
    if (!BB.user(BB.session).id) { BB.requireDiscord(); return; }
    try { await load(); } catch (e) { BB.toast("Couldn't load values. Try again in a minute.", "bad"); return; }
    const who = BB.plain(name || "") || "this trader";
    const sides = { give: give.map(r => ({ ...r })), get: get.map(r => ({ ...r })) };
    /* Game-style panel like the trade ad view: header with Go Back + Send Offer!, You Give / You Get tiles. */
    const back = el("div", "wm-back tv-back");
    const box = el("form", "ofg");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "of-h");
    const opener = document.activeElement;
    const close = () => { back.remove(); document.documentElement.classList.remove("upop-lock"); document.removeEventListener("keydown", esc2); if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true }); };
    const esc2 = e => { if (e.key === "Escape" && !box.querySelector(".sugs:not([hidden])")) close(); };
    document.addEventListener("keydown", esc2);
    back.onclick = e => { if (e.target === back) close(); };

    const head = el("div", "tv-head");
    const h = el("h2", null, (replyTo ? "Counter Offer to " : "Offer to ") + who); h.id = "of-h";
    const acts = el("div", "tv-acts");
    const goBack = el("button", "gbtn gb-navy", "Go Back"); goBack.type = "button"; goBack.onclick = close;
    const send = el("button", "gbtn gb-purple of-send", replyTo ? "Send Counter!" : "Send Offer!");
    send.type = "submit";
    acts.append(goBack, send);
    head.append(h, acts);

    const RC = { secret: "#3b3f4a", leaderboard: "#dc3232", exclusive: "#e07a10", godly: "#f5c83c", mythic: "#a94fff", legendary: "#f0a020", epic: "#8a3ff0", rare: "#14aeea", uncommon: "#28a828", common: "#6b7280", lowrarityvaluable: "#1f9d8a", item: "#5b6b8a" };
    const rc = it => RC[String((it && it.rarity) || "").toLowerCase().replace(/\W/g, "")] || "#5b6b8a";
    const cols = el("div", "tv-sides of-cols");
    const vbox = el("div", "of-verdict");
    const draw = {};
    const sideBox = (key, title) => {
      const col = el("section", "tv-side of-side " + key);
      const top = el("div", "of-st");
      const sum = el("span", "of-sum");
      top.append(el("h3", null, title), sum);
      const list = el("div", "of-tiles");
      const pick = el("div", "of-find");
      pick.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15ZM16 16l5 5"/></svg>';
      const inp = el("input", "of-q");
      inp.type = "search"; inp.placeholder = key === "give" ? "Add a unit you give…" : "Add a unit you want…"; inp.autocomplete = "off";
      inp.setAttribute("aria-label", title + ": add a unit");
      const sug = el("div", "sugs"); sug.hidden = true;
      pick.append(inp, sug);
      col.append(top, list, pick);
      let opts = [], idx = 0;
      const drawSug = () => {
        sug.replaceChildren(...opts.map((it, i) => {
          const o = el("button", "sug" + (i === idx ? " on" : "")); o.type = "button";
          o.append(BB.itemImg(it, "sug-img"), el("span", null, it.name), el("em", null, it.est > 0 ? BB.fmt(it.est) : (it.value_text || "N/A")));
          o.onmousedown = e => { e.preventDefault(); choose(it); };
          return o;
        }));
        sug.hidden = !opts.length;
        BB.fitSugs(sug);
      };
      const choose = it => {
        const have = sides[key].find(r => r.item.name === it.name);
        if (have) have.qty = Math.min(999, have.qty + 1);
        else if (sides[key].length >= MAX) { BB.toast("Up to " + MAX + " different units per side.", "info"); return; }
        else sides[key].push({ item: it, qty: 1 });
        inp.value = ""; opts = []; drawSug(); update(); inp.focus();
      };
      inp.oninput = () => {
        const s = inp.value.trim().toLowerCase();
        opts = s ? vals.filter(v => v.name.toLowerCase().includes(s)).sort((a, b) => (b.name.toLowerCase().startsWith(s) - a.name.toLowerCase().startsWith(s)) || b.est - a.est).slice(0, 7) : [];
        idx = 0; drawSug();
      };
      inp.onkeydown = e => {
        if (e.key === "ArrowDown") { idx = Math.min(idx + 1, opts.length - 1); drawSug(); e.preventDefault(); }
        else if (e.key === "ArrowUp") { idx = Math.max(idx - 1, 0); drawSug(); e.preventDefault(); }
        else if (e.key === "Enter") { if (opts[idx]) choose(opts[idx]); e.preventDefault(); }
        else if (e.key === "Escape" && opts.length) { opts = []; drawSug(); e.stopPropagation(); }
      };
      inp.onblur = () => setTimeout(() => { opts = []; drawSug(); }, 120);
      draw[key] = () => {
        list.replaceChildren(...sides[key].map((r, i) => {
          const c = el("div", "ocard");
          c.style.setProperty("--rc", rc(r.item));
          c.title = r.item.name + (r.item.est > 0 ? " · " + BB.fmt(r.item.est) + " each" : "");
          const x = el("button", "ocard-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Remove " + r.item.name);
          x.onclick = () => { sides[key].splice(i, 1); update(); };
          const pic = el("div", "ocard-pic");
          pic.append(BB.itemImg(r.item, null));
          if (r.qty > 1) pic.append(el("b", null, "x" + r.qty));
          const q = el("div", "ocard-q");
          const mi = el("button", null, "−"); mi.type = "button"; mi.setAttribute("aria-label", "One less " + r.item.name);
          const pl = el("button", null, "+"); pl.type = "button"; pl.setAttribute("aria-label", "One more " + r.item.name);
          mi.onclick = () => { if (r.qty > 1) r.qty--; else sides[key].splice(i, 1); update(); };
          pl.onclick = () => { r.qty = Math.min(999, r.qty + 1); update(); };
          q.append(mi, el("span", null, String(r.qty)), pl);
          c.append(x, pic, el("span", "ocard-n", r.item.name), q);
          return c;
        }));
        if (!sides[key].length) list.append(el("p", "of-empty", (key === "give" ? "Add what you'll give" : "Add what you want from " + who) + ", or leave it empty to decide in DMs"));
        sum.textContent = sides[key].length ? "≈ " + BB.fmt(total(sides[key])) : "";
      };
      return col;
    };
    cols.append(sideBox("give", "You Give"), sideBox("get", "You Get"));
    const update = () => {
      draw.give(); draw.get();
      const v = verdict(total(sides.give), total(sides.get));
      vbox.className = "of-verdict" + (v ? " " + v.kind : "");
      vbox.replaceChildren();
      if (v) {
        const i = el("img"); i.src = "img/" + v.kind + ".png"; i.alt = "";
        vbox.append(i, el("strong", null, v.text), el("span", null, BB.fmt(total(sides.give)) + " for " + BB.fmt(total(sides.get))));
      } else vbox.append(el("span", null, !sides.give.length && !sides.get.length
        ? "Empty offer: you'll work out the trade together in DMs."
        : "Add units to both sides to see if it's fair, or leave one empty to decide in DMs."));
      /* Either side may stay empty: "we'll decide in DMs" (sql/empty-offers.sql). */
      send.disabled = false;
    };
    box.onsubmit = async e => {
      e.preventDefault();
      if (send.disabled) return;
      send.disabled = true;
      const pack = side => sides[side].map(r => ({ name: r.item.name, qty: r.qty }));
      const { data, error } = await BB.sb.rpc("dm_offer_send", { p_to: to, p_give: pack("give"), p_get: pack("get"), p_reply_to: replyTo, p_ad: ad });
      if (error || (data && data.error)) {
        send.disabled = false;
        BB.toast(error ? BB.offerError(error) : ERR["dm:" + data.error] || "That breaks the chat rules.", "bad", { title: "Offer not sent" });
        return;
      }
      close();
      if (onSent) onSent(data);
      else BB.toast("Sent to " + who + ".", "ok", { title: "Offer sent", action: { label: "Open chat", run: () => { location.href = "messages.html?to=" + encodeURIComponent(to); } } });
    };
    const foot = el("div", "of-foot");
    foot.append(vbox, el("p", "of-note2", "Sent to " + who + " as a Bloombot message. They can accept, counter or decline."));
    box.append(head, cols, foot);
    back.append(box);
    document.body.append(back);
    document.documentElement.classList.add("upop-lock");
    update();
    setTimeout(() => box.querySelector(sides.give.length ? ".get .of-q" : ".give .of-q").focus({ preventScroll: true }), 60);
  };

  /* ── the card in a chat ── */
  const STATUS = { open: "Waiting", accepted: "Accepted", declined: "Declined", countered: "Countered", withdrawn: "Withdrawn" };
  BB.offerCard = (m, { name, onChange, onCounter } = {}) => {
    const o = m.offer || {};
    const card = el("div", "of-card st-" + (o.status || "open"));
    const box = el("div");
    card.append(box);
    const render = () => {
      const mineGive = toRows(m.from_me ? o.give : o.get), mineGet = toRows(m.from_me ? o.get : o.give);
      const head = el("div", "of-ch");
      const ic = el("img"); ic.src = "img/swap.png"; ic.alt = "";
      head.append(ic, el("strong", null, o.reply_to ? "Counter offer" : "Trade offer"), el("span", "of-pill " + o.status, STATUS[o.status] || o.status));
      const side = (title, rows) => {
        const s = el("div", "of-cs");
        s.append(el("em", null, title));
        const l = el("div", "of-cl");
        if (!rows.length) l.append(el("span", "of-cu of-open", "Open: decide in DMs"));
        rows.forEach(r => {
          const u = el("span", "of-cu");
          u.title = r.item.name + (r.qty > 1 ? " ×" + r.qty : "");
          u.append(BB.itemImg(r.item, null), el("span", null, (r.qty > 1 ? r.qty + "× " : "") + r.item.name));
          l.append(u);
        });
        s.append(l, el("b", null, rows.length ? BB.fmt(total(rows)) : ""));
        return s;
      };
      const body = el("div", "of-cb");
      body.append(side("You give", mineGive), side("You get", mineGet));
      const v = verdict(total(mineGive), total(mineGet));
      const parts = [head, body];
      if (v) { const vv = el("div", "of-cv " + v.kind); vv.textContent = v.text; parts.push(vv); }
      if (o.status === "open") {
        const acts = el("div", "of-ca");
        const act = async (action, label) => {
          acts.querySelectorAll("button").forEach(b => { b.disabled = true; });
          const { data, error } = await BB.sb.rpc("dm_offer_respond", { p_id: m.id, p_action: action });
          if (error) { BB.toast(BB.offerError(error), "bad"); acts.querySelectorAll("button").forEach(b => { b.disabled = false; }); return; }
          o.status = data.status;
          card.className = "of-card st-" + o.status;
          render();
          BB.toast(label, "ok");
          if (onChange) onChange(m);
        };
        if (!m.from_me) {
          const a = el("button", "brick green sm", "Accept"); a.type = "button"; a.onclick = () => act("accept", "Offer accepted. Meet in game to trade.");
          const c = el("button", "brick blue sm", "Counter"); c.type = "button";
          c.onclick = () => onCounter ? onCounter(m, mineGive, mineGet) : null;
          const d = el("button", "brick dark sm", "Decline"); d.type = "button"; d.onclick = () => act("decline", "Offer declined.");
          acts.append(a, c, d);
        } else {
          acts.append(el("span", "of-wait", "Waiting for " + (BB.plain(name || "") || "them") + " to answer"));
          const w = el("button", "of-link", "Withdraw"); w.type = "button"; w.onclick = () => act("withdraw", "Offer withdrawn.");
          acts.append(w);
        }
        parts.push(acts);
      } else if (o.status === "accepted") {
        parts.push(el("p", "of-note", "Trade it in game. Never go first with someone you don't trust."));
      }
      box.replaceChildren(...parts);
    };
    if (vals) render();
    else { box.append(el("p", "of-note", "Loading offer…")); load().then(render).catch(() => {}); }
    return card;
  };
  BB.offerLoad = load;
})();

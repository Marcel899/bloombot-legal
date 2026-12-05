/* Server dashboard: owners and people with Administrator or Manage Server change Bloombot's /config settings. */
(() => {
  const $ = id => document.getElementById(id);
  const { el } = BB;
  const SLOTS = [
    ["mod_log", "Moderation Log", "Reports, moderation actions and system alerts.", "shield", true, true],
    ["trade_ads", "Trade Ads", "Where global trade ads are posted.", "trading", false, true],
    ["trade_ad_submit", "Global Trade Ad Channel", "Messages here become trade ads and go out to every server.", "envelope", false, false],
    ["team_finds", "Team Finder", "Where global team listings are posted.", "bullseye", false, true],
    ["value_updates", "Value Updates", "Where item value changes are announced.", "chart_up", false, true],
    ["ai_support", "AI Support", "Members ask about GTD here and Bloombot answers. No ping needed.", "news_chat", false, false],
  ];
  const FEATURES = [
    ["trade_ads", "Trade Ads", "Show global trade ads in this server."],
    ["team_finds", "Team Finder", "Show global team listings."],
    ["reports", "User Reports", "Let members report users with /report."],
    ["value_updates", "Value Updates", "Announce value changes."],
  ];
  let guilds = [], cur = null, busy = false, started = false, me = null;

  function icon(g, cls) {
    if (g.icon) { const i = el("img", cls); i.alt = ""; i.src = BB.safeUrl(g.icon) || "img/flower.png"; i.onerror = () => { i.src = "img/flower.png"; }; return i; }
    return el("span", cls + " letter", (g.name || "?").trim().charAt(0).toUpperCase());
  }

  let filter = "";
  const sub = g => g.setup_complete ? (g.member_count || 0).toLocaleString() + " members" : "Needs /setup";
  const isOpen = () => !$("dpop").hidden;
  function openPop(focus) {
    if (isOpen()) return;
    $("dpop").hidden = false;
    $("dcur").setAttribute("aria-expanded", "true");
    $("dcur").closest(".dbar").classList.add("open");
    if (focus !== false) {
      const q = $("dgq");
      if (matchMedia("(pointer:fine)").matches) q.focus({ preventScroll: true });
      else { const on = $("dglist").querySelector(".dg.on") || $("dglist").querySelector(".dg"); if (on) on.focus({ preventScroll: true }); }
    }
  }
  function closePop(back) {
    if (!isOpen()) return;
    $("dpop").hidden = true;
    $("dcur").setAttribute("aria-expanded", "false");
    $("dcur").closest(".dbar").classList.remove("open");
    if (back) $("dcur").focus();
  }
  function choose(g) {
    closePop(false);
    $("dgq").value = ""; filter = "";
    if (location.hash !== "#g=" + g.guild_id) location.hash = "g=" + g.guild_id; else pick();
  }
  function current() {
    const ic = $("dcur-ic");
    ic.replaceChildren(cur ? icon(cur, "dg-ic") : Object.assign(el("img", "dg-ic"), { src: "img/shield.png", alt: "" }));
    $("dcur-n").textContent = cur ? cur.name : "Pick a server";
    const s = $("dcur-s");
    s.textContent = cur ? sub(cur) : guilds.length + " servers you can manage";
    s.className = cur && !cur.setup_complete ? "warn" : "";
    $("dcount").textContent = guilds.length > 1 ? guilds.length : "";
    $("dcur").disabled = guilds.length < 2 && !!cur;
    $("dcur").closest(".dbar").classList.toggle("solo", guilds.length < 2 && !!cur);
  }
  function list() {
    const box = $("dglist");
    const q = $("dgq");
    q.closest(".dpop-q").hidden = guilds.length < 5;
    const shown = guilds.filter(g => !filter || g.name.toLowerCase().includes(filter));
    $("dnone").hidden = !!shown.length;
    box.replaceChildren(...shown.map(g => {
      const on = !!cur && cur.guild_id === g.guild_id;
      const b = el("button", "dg" + (on ? " on" : ""));
      b.type = "button";
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(on));
      const t = el("span", "dg-t");
      t.append(el("strong", null, g.name), el("em", g.setup_complete ? null : "warn", sub(g)));
      b.append(icon(g, "dg-ic"), t, el("span", "dg-ok", on ? "✓" : ""));
      b.onclick = () => choose(g);
      return b;
    }));
    current();
  }
  $("dcur").onclick = () => { if (isOpen()) closePop(); else openPop(); };
  $("dgq").oninput = () => { filter = $("dgq").value.trim().toLowerCase(); list(); };
  $("dgq").onkeydown = e => {
    const first = $("dglist").querySelector(".dg");
    if (e.key === "ArrowDown" && first) { e.preventDefault(); first.focus(); }
    else if (e.key === "Enter" && first) { e.preventDefault(); first.click(); }
  };
  $("dpop").addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); closePop(true); return; }
    if (!e.target.classList.contains("dg")) return;
    const all = [...$("dglist").querySelectorAll(".dg")], i = all.indexOf(e.target);
    const cols = Math.max(1, Math.round($("dglist").clientWidth / (e.target.offsetWidth || 1)));
    let n = -1;
    if (e.key === "ArrowDown") n = Math.min(all.length - 1, i + cols);
    else if (e.key === "ArrowUp") n = i - cols < 0 ? -2 : i - cols;
    else if (e.key === "ArrowRight") n = Math.min(all.length - 1, i + 1);
    else if (e.key === "ArrowLeft") n = Math.max(0, i - 1);
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = all.length - 1;
    else return;
    e.preventDefault();
    if (n === -2) { const q = $("dgq"); if (!q.closest(".dpop-q").hidden) q.focus(); return; }
    all[n].focus();
  });
  document.addEventListener("pointerdown", e => { if (isOpen() && !e.target.closest(".dbar")) closePop(); });

  function status(text, kind) {
    const s = $("dstatus");
    s.hidden = !text;
    s.className = "post-status " + (kind || "wait");
    s.textContent = text || "";
  }

  async function send(action, slot, value, ctrl) {
    if (busy) { BB.toast("Wait for the last change to finish.", "info", { title: "One at a time" }); return; }
    busy = true;
    const row = ctrl && ctrl.closest(".dr");
    if (row) row.classList.add("saving");
    document.querySelectorAll("#dpanel select, #dpanel button.sw, #dpanel .dclear, #dpanel .dfix-i").forEach(x => { x.disabled = true; });
    status("Saving…", "wait");
    const tt = BB.toast("Bloombot is applying it to your server…", "wait", { title: "Saving change" });
    let data, error;
    try { ({ data, error } = await BB.sb.from("dash_updates").insert({ guild_id: cur.guild_id, action, slot, value }).select("id").single()); }
    catch (err) { error = { message: (err && err.message) || "network error" }; }
    const TT = { ok: "Saved", bad: "Change not saved", wait: "Still waiting" };
    const done = (msg, kind) => { busy = false; status(msg, kind); tt.update(msg, kind === "wait" ? "info" : kind, { title: TT[kind] }); reload(); };
    if (error) { done(/row-level|violates/i.test(error.message) ? "Not allowed. You may have lost admin in this server, or you made too many changes. Wait a few minutes." : "Couldn't save: " + error.message, "bad"); return; }
    const t0 = Date.now();
    const poll = async () => {
      let r = null;
      try { ({ data: r } = await BB.sb.from("dash_updates").select("status,reason").eq("id", data.id).single()); } catch (err) { /* retry */ }
      if (r && r.status === "posted") { done(r.reason || "Saved!", /failed/.test(r.reason || "") ? "bad" : "ok"); return; }
      if (r && r.status === "rejected") { done(r.reason || "Bloombot refused that change.", "bad"); return; }
      if (Date.now() - t0 > 60000) { done("Bloombot hasn't picked it up yet. If the bot is offline it will apply it when it's back.", "wait"); return; }
      setTimeout(poll, 1500);
    };
    setTimeout(poll, 1000);
  }

  function channelSelect(g, value, webhook) {
    const s = el("select", "search dsel");
    const none = el("option", null, "Not set");
    none.value = "";
    s.append(none);
    const groups = new Map();
    for (const c of g.channels || []) {
      const k = c.category || "No category";
      if (!groups.has(k)) groups.set(k, el("optgroup"));
      groups.get(k).label = k;
      const o = el("option", null, "#" + c.name + (!c.can_send ? "  (no access)" : webhook && !c.can_webhook ? "  (no webhooks)" : ""));
      o.value = c.id;
      groups.get(k).append(o);
    }
    s.append(...groups.values());
    s.value = value || "";
    return s;
  }

  const FEAT_ICON = { trade_ads: "trading", team_finds: "bullseye", reports: "report", value_updates: "chart_up" };
  const img = (src, cls) => { const i = el("img", cls); i.src = "img/" + src + ".png"; i.alt = ""; return i; };
  const ago = t => BB.ago(t) || "just now";

  /* Everything that stops a setting from working, with the row that fixes it. */
  function problems(cfg) {
    const out = [], chans = cfg.channels || {}, feats = cfg.features || {};
    const byId = new Map((cur.channels || []).map(c => [c.id, c]));
    if (!cur.setup_complete) out.push(["Run /setup in Discord", "Bloombot needs its first setup before most settings work. You can still pick channels here.", null]);
    const bp = cfg.bot_perms;
    if (bp && !bp.administrator) {
      const miss = [["manage_webhooks", "Manage Webhooks"], ["send_messages", "Send Messages"], ["embed_links", "Embed Links"]].filter(([k]) => !bp[k]).map(x => x[1]);
      if (miss.length) out.push(["Bloombot is missing permissions", "Give its role " + miss.join(", ") + " in Server Settings → Roles.", null]);
    }
    for (const [slot, label, , , required, webhook] of SLOTS) {
      const v = chans[slot] || {}, c = v.id && byId.get(v.id);
      if (v.missing) out.push([label + ": channel deleted", "The saved channel no longer exists. Pick a new one.", slot]);
      else if (required && !v.id) out.push([label + " isn't set", "Pick a channel for it.", slot]);
      else if (c && !c.can_send) out.push([label + ": can't post in #" + c.name, "Let Bloombot view and send messages there, or pick another channel.", slot]);
      else if (v.id && webhook && !v.webhook_ok) out.push([label + ": webhook missing", "Give Bloombot Manage Webhooks in that channel, then pick it again.", slot]);
    }
    for (const [key, label] of FEATURES) {
      const slot = SLOTS.find(x => x[0] === key);
      if (slot && feats[key] !== false && !(chans[key] && chans[key].id)) out.push([label + " is on but has no channel", "Pick a " + slot[1] + " channel, or turn the feature off.", key]);
    }
    return out;
  }

  function goTo(slot) {
    const row = slot && $("dpanel").querySelector('[data-slot="' + slot + '"]');
    if (!row) return;
    row.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth", block: "center" });
    row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
    const c = row.querySelector("select,button"); if (c) setTimeout(() => c.focus({ preventScroll: true }), 350);
  }

  function panel() {
    const p = $("dpanel");
    p.replaceChildren();
    if (!cur) { p.hidden = true; return; }
    p.hidden = false;
    const cfg = cur.config || {}, chans = cfg.channels || {}, feats = cfg.features || {};

    const top = el("div", "dtop");
    const sync = el("p", "dsync");
    sync.append(el("i", "dsync-dot"), el("span", null, "Synced " + ago(cur.updated_at) + " · changes apply in a few seconds"));
    const open = el("a", "brick dark sm dopen", "Open in Discord");
    open.href = "https://discord.com/channels/" + cur.guild_id; open.target = "_blank"; open.rel = "noopener";
    top.append(sync, open);
    p.append(top);

    const setCount = SLOTS.filter(([k]) => chans[k] && chans[k].id && !chans[k].missing).length;
    const onCount = FEATURES.filter(([k]) => feats[k] !== false).length;
    const role = cfg.role && cfg.role.id ? (cfg.role.name ? "@" + cfg.role.name : "Set") : "Off";
    const stats = el("div", "dstats");
    const tile = (ic, value, label, state) => {
      const t = el("div", "dst " + state);
      const tx = el("div");
      tx.append(el("b", null, value), el("span", null, label));
      t.append(img(ic), tx);
      return t;
    };
    stats.append(
      tile("shield", cur.setup_complete ? "Done" : "Needed", "Setup", cur.setup_complete ? "good" : "warn"),
      tile("envelope", setCount + "/" + SLOTS.length, "Channels set", setCount === SLOTS.length ? "good" : setCount ? "mid" : "warn"),
      tile("gem", onCount + "/" + FEATURES.length, "Features on", "mid"),
      tile("bell", role, "Value ping", cfg.role && cfg.role.id ? "good" : "mid"));
    p.append(stats);

    const issues = problems(cfg);
    const fix = el("section", "dfix" + (issues.length ? "" : " ok"));
    if (!issues.length) {
      fix.append(el("span", "dfix-ok", "✓"), el("strong", null, "Everything looks good. Bloombot can post everywhere you picked."));
    } else {
      const h = el("h3");
      h.append(img("report"), el("span", null, issues.length === 1 ? "1 thing to fix" : issues.length + " things to fix"));
      const ul = el("div", "dfix-list");
      for (const [title, how, slot] of issues) {
        const it = el(slot ? "button" : "div", "dfix-i");
        if (slot) { it.type = "button"; it.onclick = () => goTo(slot); }
        const tx = el("span", "dfix-t");
        tx.append(el("strong", null, title), el("span", null, how));
        it.append(el("i", "dfix-dot"), tx);
        if (slot) it.append(el("span", "dfix-go", "Fix"));
        ul.append(it);
      }
      fix.append(h, ul);
    }
    p.append(fix);

    const card = (title, ic, sub) => {
      const s = el("section", "dcard");
      const h = el("div", "dcard-h");
      const ht = el("div");
      ht.append(el("h3", null, title));
      if (sub) ht.append(el("p", null, sub));
      h.append(img(ic, "dcard-ic"), ht);
      s.append(h);
      return s;
    };
    const rowOf = (key, ic, label, desc, state, stateText, bad) => {
      const r = el("div", "dr");
      if (key) r.dataset.slot = key;
      const t = el("div", "dr-t");
      const nm = el("strong");
      nm.append(el("span", null, label));
      if (stateText) nm.append(el("em", "dr-st " + state, stateText));
      t.append(nm, el("span", null, desc));
      if (bad) t.append(el("span", "dr-bad", bad));
      const c = el("div", "dr-c");
      r.append(img(ic, "dr-ic"), t, c);
      return [r, c];
    };

    const cs = card("Channels", "envelope", "Where Bloombot posts. Required ones are marked.");
    const byId = new Map((cur.channels || []).map(c => [c.id, c]));
    for (const [slot, label, desc, ic, required, webhook] of SLOTS) {
      const v = chans[slot] || {}, ch = v.id && byId.get(v.id);
      const bad = v.missing ? "The saved channel was deleted. Pick a new one."
        : ch && !ch.can_send ? "Bloombot can't post there. Check its permissions in that channel."
        : v.id && webhook && !v.webhook_ok ? "Webhook missing. Give Bloombot Manage Webhooks there and pick it again." : "";
      const state = bad ? "bad" : v.id ? "good" : required ? "bad" : "off";
      const [row, ctl] = rowOf(slot, ic, label, desc, state, bad ? "Fix" : v.id ? "Set" : required ? "Required" : "Not set", bad);
      const s = channelSelect(cur, v.missing ? "" : v.id, webhook);
      s.setAttribute("aria-label", label + " channel");
      s.onchange = () => { if (s.value) send("channel", slot, s.value, s); else if (!required) send("clear_channel", slot, null, s); else { s.value = v.id || ""; BB.toast("Pick another channel instead of clearing it.", "info", { title: label + " is required" }); } };
      ctl.append(s);
      if (!required && v.id) {
        const x = el("button", "dclear");
        x.type = "button";
        x.title = "Clear " + label;
        x.setAttribute("aria-label", "Clear " + label);
        x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M7 7l10 10M17 7 7 17"/></svg>';
        x.onclick = () => send("clear_channel", slot, null, x);
        ctl.append(x);
      } else ctl.append(el("span", "dclear-sp"));   /* keeps every channel picker in one column */
      cs.append(row);
    }
    p.append(cs);

    const cols = el("div", "dcols2");
    const fs = card("Features", "gem", "Turn parts of Bloombot on or off in this server.");
    for (const [key, label, desc] of FEATURES) {
      const on = feats[key] !== false;
      const [r, fc] = rowOf("f-" + key, FEAT_ICON[key] || "gem", label, desc, on ? "good" : "off", on ? "On" : "Off");
      const sw = el("button", "sw" + (on ? " on" : ""));
      sw.type = "button";
      sw.setAttribute("role", "switch");
      sw.setAttribute("aria-checked", String(on));
      sw.setAttribute("aria-label", label);
      sw.append(el("i"));
      sw.onclick = () => { sw.classList.toggle("on"); send("feature", key, on ? "off" : "on", sw); };
      fc.append(sw);
      fs.append(r);
    }
    const rs = card("Value update ping", "bell", "Who gets pinged when values change.");
    const [rrow, rc] = rowOf("role", "bell", "Role to ping", "Leave it on No ping to post without a ping.", cfg.role && cfg.role.id ? "good" : "off", cfg.role && cfg.role.id ? "Set" : "Off");
    const rsel = el("select", "search dsel");
    rsel.setAttribute("aria-label", "Value update role");
    const no = el("option", null, "No ping"); no.value = ""; rsel.append(no);
    for (const r of cur.roles || []) { const o = el("option", null, "@" + r.name); o.value = r.id; rsel.append(o); }
    rsel.value = (cfg.role && cfg.role.id) || "";
    rsel.onchange = () => send(rsel.value ? "role" : "clear_role", null, rsel.value || null, rsel);
    rc.append(rsel);
    rs.append(rrow);
    const hs = card("Recent changes", "clock", "Changes made on this page. They're also in your Moderation Log.");
    const hl = el("div", "dhist"); hl.append(el("p", "hint", "Loading…"));
    hs.append(hl);
    const right = el("div", "dcol2");
    right.append(rs, hs);
    cols.append(fs, right);
    p.append(cols);
    const st = el("p", "post-status", "");
    st.id = "dstatus"; st.hidden = true;
    p.append(st);
    history(cur.guild_id, hl);
  }

  const ACT_ICON = { channel: "envelope", clear_channel: "envelope", feature: "gem", role: "bell", clear_role: "bell" };
  async function history(gid, box) {
    let data = null;
    try { ({ data } = await BB.sb.from("dash_updates").select("*").eq("guild_id", gid).order("id", { ascending: false }).limit(8)); } catch (e) { /* offline */ }
    if (!cur || cur.guild_id !== gid) return;
    box.replaceChildren();
    if (!data || !data.length) { box.append(el("p", "hint dh-none", "No changes from the website yet.")); return; }
    for (const r of data) {
      const row = el("div", "dh " + (r.status || ""));
      const ic = el("span", "dh-ic2");
      ic.append(img(ACT_ICON[r.action] || "gear"), el("i", "dh-i", r.status === "posted" ? "✓" : r.status === "rejected" ? "✕" : "…"));
      const t = el("div");
      t.append(el("strong", null, r.reason || (r.status === "pending" || r.status === "processing" ? "Waiting for Bloombot…" : r.action)),
        el("span", null, (r.discord_id === me ? "You" : r.actor_name || "An admin") + " · " + ago(r.created_at)));
      row.append(ic, t);
      box.append(row);
    }
  }

  function pick() {
    const m = /g=(\d+)/.exec(location.hash);
    cur = (m && guilds.find(g => g.guild_id === m[1])) || (guilds.length === 1 ? guilds[0] : null);
    list();
    const keep = $("dstatus") && !$("dstatus").hidden ? [$("dstatus").textContent, $("dstatus").className.split(" ").pop()] : null;
    panel();
    if (keep) status(keep[0], keep[1]);
    $("dpick").hidden = !!cur || !guilds.length;
    if (!cur && guilds.length) openPop(false);
  }

  async function reload() {
    let data = null, error = null;
    try { ({ data, error } = await BB.sb.from("dash_guilds").select("*").order("name")); }
    catch (err) { error = err; }
    $("dloading").hidden = true;
    if (error) { $("dempty").hidden = false; $("dempty-t").textContent = "Couldn't load your servers. Refresh to try again."; return; }
    guilds = data || [];
    $("dempty").hidden = !!guilds.length;
    $("dmain").hidden = !guilds.length;
    pick();
  }

  BB.onAuth(session => {
    if (!session) { $("dloading").hidden = true; $("dlogin").hidden = false; $("dmain").hidden = true; $("dempty").hidden = true; return; }
    $("dlogin").hidden = true;
    me = BB.user(session).id;
    if (started) return;
    started = true;
    reload();
  });
  addEventListener("hashchange", pick);
})();

/* End-to-end encryption for website messages (sql/dm-e2ee.sql, sql/dm-account-key.sql).

   Each trader has a P-256 key pair. Two traders share an AES-256-GCM key per chat,
   derived with ECDH + HKDF from their keys. A message body is stored as
   "e1:<iv>.<ciphertext>" (base64).

   The private key is saved in the trader's account, locked (AES-GCM) with an account
   key from the server. The account key changes every 12 hours and is only given to a
   login less than 12 hours old, so after that you log in again. Nothing is kept on the
   device: each page load opens the key again. When the account key changes, the private
   key is re-locked with the new one, so the chat keys and old messages stay the same.

   Older PIN backups ({v:1}) can still be opened once; they're then moved to the account.

   The content filter (links, login secrets, blocked words) runs here, before
   encrypting, because the server can no longer read encrypted messages. Messages
   that aren't encrypted (the other trader has no key yet, or older messages) are
   filtered by the server as before. */
(() => {
  const BB = window.BB || (window.BB = {});
  const S = window.crypto && window.crypto.subtle;
  const te = new TextEncoder(), td = new TextDecoder();
  const EC = { name: "ECDH", namedCurve: "P-256" };
  const PREFIX = "e1:";
  const PIN_ROUNDS = 600000;

  const b64 = buf => {
    const a = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const rpc = async (fn, args) => { const { data, error } = await BB.sb.rpc(fn, args || {}); if (error) throw error; return data; };
  const missing = e => /function|schema cache|does not exist|PGRST202/i.test(String((e && (e.message || e.code)) || e));
  const relogin = e => /dm:relogin/.test(String((e && e.message) || e));

  let me = null, priv = null, pub = null, curJwk = null;      // my keys
  let state = "off";                            // off | ok | relogin
  let vault = null;                             // dm_vault_open(): { ver, keys, until, pub, backup }
  let timer = 0;
  const peers = new Map();                      // other id -> public CryptoKey | null
  const chats = new Map();                      // other id -> AES key | null
  const oldStore = id => "bb_dmkey_v1_" + id;   // where keys used to live on the device
  const listeners = new Set();

  const same = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
  const parse = v => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch (e) { return null; } };
  const loadOld = () => { try { return JSON.parse(localStorage.getItem(oldStore(me)) || "null"); } catch (e) { return null; } };
  const dropOld = () => { try { localStorage.removeItem(oldStore(me)); } catch (e) { /* storage blocked */ } };
  function setState(s) {
    state = s;
    if (s !== "ok") { priv = null; chats.clear(); }
    listeners.forEach(f => { try { f(s); } catch (e) { /* listener failed */ } });
    return s;
  }
  async function use(k) {
    priv = await S.importKey("jwk", k.priv, EC, false, ["deriveBits"]);
    pub = k.pub; curJwk = k.priv;
    chats.clear(); olds.clear();
  }
  async function fresh() {
    const kp = await S.generateKey(EC, true, ["deriveBits"]);
    const k = { priv: await S.exportKey("jwk", kp.privateKey), pub: await S.exportKey("jwk", kp.publicKey) };
    delete k.pub.key_ops; delete k.priv.key_ops;
    return k;
  }

  /* account key lock ({v:2, kv:<account key version>}). Inside is the key ring:
     { p: current private key, o: older private keys, pinb: an old PIN backup } (or just a key, from before). */
  let ring = { o: [] };
  const acctKey = ver => S.importKey("raw", unb64(vault.keys[String(ver)]), "AES-GCM", false, ["encrypt", "decrypt"]);
  async function wrap(k) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = { p: k.priv, o: ring.o || [] };
    if (ring.pinb) body.pinb = ring.pinb;
    const ct = await S.encrypt({ name: "AES-GCM", iv, additionalData: te.encode("bb-dm:" + me) }, await acctKey(vault.ver), te.encode(JSON.stringify(body)));
    return JSON.stringify({ v: 2, kv: vault.ver, i: b64(iv), c: b64(ct) });
  }
  async function unwrap(b) {
    const pt = await S.decrypt({ name: "AES-GCM", iv: unb64(b.i), additionalData: te.encode("bb-dm:" + me) }, await acctKey(b.kv), unb64(b.c));
    const x = JSON.parse(td.decode(pt));
    ring = x && x.p ? { o: x.o || [], pinb: x.pinb } : { o: [] };
    return x && x.p ? x.p : x;
  }
  async function save(k) {
    const backup = await wrap(k);
    await rpc("dm_set_key", { p_pub: JSON.stringify(k.pub), p_backup: backup });
    vault.pub = k.pub; vault.backup = backup;
    dropOld();
  }
  /* Keep a key that isn't the current one, so messages it locked stay readable. */
  const keep = jwk => {
    if (!jwk || !jwk.d) return false;
    if (priv && pubOf(jwk).x === pub.x) return false;
    if ((ring.o || []).some(o => o.x === jwk.x && o.y === jwk.y)) return false;
    ring.o = (ring.o || []).concat([jwk]).slice(-20);
    return true;
  };
  const pubOf = jwk => ({ kty: "EC", crv: jwk.crv, x: jwk.x, y: jwk.y });

  /* old PIN backups ({v:1}) */
  async function pinKey(pin, salt) {
    const base = await S.importKey("raw", te.encode(String(pin)), "PBKDF2", false, ["deriveKey"]);
    return S.deriveKey({ name: "PBKDF2", salt, iterations: PIN_ROUNDS, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  }
  async function pinUnlock(b, pin) {
    const pt = await S.decrypt({ name: "AES-GCM", iv: unb64(b.i) }, await pinKey(pin, unb64(b.s)), unb64(b.c));
    return JSON.parse(td.decode(pt));
  }

  /* Locks the key again when this login is 12 hours old. */
  function expireAt(until) {
    clearTimeout(timer);
    const ms = Date.parse(until) - Date.now();
    if (!(ms > 0)) return;
    timer = setTimeout(() => { if (state === "ok") setState("relogin"); }, Math.min(ms, 2147483000));
  }

  /* Get my key ready. Returns ok, relogin (this login is over 12 hours old) or off.
     A key that only lived on another device (or behind an old PIN) never blocks you: you get a
     fresh key right away, and the old messages unlock once that device opens Messages again. */
  async function init(id) {
    me = id;
    clearTimeout(timer);
    ring = { o: [] };
    if (!S || !me) return setState("off");
    try { vault = await rpc("dm_vault_open"); }
    catch (e) {
      if (relogin(e)) return setState("relogin");
      if (missing(e)) return legacy();        /* dm-account-key.sql not run yet */
      return setState("off");
    }
    const sp = parse(vault.pub), b = parse(vault.backup);
    const old = loadOld();
    if (b && b.v === 2 && vault.keys && vault.keys[String(b.kv)]) {
      const k = { priv: await unwrap(b), pub: sp };
      await use(k);
      /* this device still has a key from before: add it to the ring */
      const added = old && keep(old.priv);
      if (added || b.kv !== vault.ver) await save(k);   /* or the account key changed: lock it with the new one */
      else dropOld();
    } else if (old && sp && same(old.pub, sp)) {
      await use(old);
      await save(old);                         /* this device has the key: move it to the account */
    } else {
      /* first time, or the key is only on another device / behind an old PIN: a fresh key */
      if (b && b.v === 1) ring.pinb = vault.backup;
      if (old) keep(old.priv);
      const k = await fresh();
      await use(k);
      await save(k);
      peers.clear();
    }
    expireAt(vault.until);
    return setState("ok");
  }
  /* Before dm-account-key.sql: keys on the device only, as before. */
  async function legacy() {
    let server;
    try { server = await rpc("dm_my_key"); } catch (e) { return setState("off"); }
    const old = loadOld(), sp = server && parse(server.pub);
    if (sp) {
      if (old && same(old.pub, sp)) { await use(old); return setState("ok"); }
      return setState("off");
    }
    const k = old || await fresh();
    await rpc("dm_set_key", { p_pub: JSON.stringify(k.pub), p_backup: null });
    try { localStorage.setItem(oldStore(me), JSON.stringify(k)); } catch (e) { /* this tab only */ }
    await use(k);
    return setState("ok");
  }
  /* Optional: an old PIN backup unlocks the messages its key locked. */
  const hasPinBackup = () => !!ring.pinb;
  async function restorePin(pin) {
    const p = await pinUnlock(parse(ring.pinb), pin);    /* throws on a wrong PIN */
    keep(p);
    delete ring.pinb;
    await save({ priv: curJwk, pub });
    chats.clear(); olds.clear();
  }
  const until = () => (vault && vault.until) || null;
  const onState = f => { listeners.add(f); return () => listeners.delete(f); };

  /* other id -> { cur: public key | null, old: [public keys they used before] } */
  async function peerKey(id, refresh) {
    if (!refresh && peers.has(id)) return peers.get(id).cur;
    let k = null, old = [];
    try {
      const rows = await rpc("dm_pub_keys", { p_ids: [id] });
      const r = (rows || []).find(x => x.id === id);
      if (r && r.pub) k = await S.importKey("jwk", parse(r.pub), EC, false, []);
      for (const o of (r && r.old) || []) { try { old.push(await S.importKey("jwk", parse(o), EC, false, [])); } catch (e) { /* skip */ } }
    } catch (e) { k = null; }
    chats.delete(id); olds.delete(id);
    peers.set(id, { cur: k, old });
    return k;
  }
  async function derive(mine, theirs, id) {
    const bits = await S.deriveBits({ name: "ECDH", public: theirs }, mine, 256);
    const base = await S.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
    const salt = te.encode([me, id].sort().join(":"));
    return S.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: te.encode("bloombot-dm-v1") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function chatKey(id) {
    if (state !== "ok" || !priv) return null;
    if (chats.has(id)) return chats.get(id);
    const theirs = await peerKey(id);
    const k = theirs ? await derive(priv, theirs, id) : null;
    chats.set(id, k);
    return k;
  }
  /* Keys for older messages: every pair of my keys and theirs, past and present. */
  const olds = new Map();
  async function oldKeys(id) {
    if (olds.has(id)) return olds.get(id);
    await peerKey(id);
    const p = peers.get(id) || { cur: null, old: [] };
    const theirs = [p.cur].concat(p.old).filter(Boolean);
    const mine = [priv];
    for (const j of ring.o || []) { try { mine.push(await S.importKey("jwk", j, EC, false, ["deriveBits"])); } catch (e) { /* skip */ } }
    const out = [];
    for (const m of mine) for (const t of theirs) { try { out.push(await derive(m, t, id)); } catch (e) { /* skip */ } }
    olds.set(id, out);
    return out;
  }
  /* Is this chat encrypted? (both traders have keys) */
  async function on(id) { return !!(await chatKey(id)); }

  async function seal(id, text) {
    const k = await chatKey(id);
    if (!k || !text) return null;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await S.encrypt({ name: "AES-GCM", iv }, k, te.encode(text));
    return PREFIX + b64(iv) + "." + b64(ct);
  }
  const isSealed = b => typeof b === "string" && b.startsWith(PREFIX);
  async function open(id, body) {
    const k = await chatKey(id);
    if (state !== "ok") return null;
    let iv, ct;
    try { [iv, ct] = body.slice(PREFIX.length).split(".").map(unb64); } catch (e) { return null; }
    const tryKey = async key => { try { return td.decode(await S.decrypt({ name: "AES-GCM", iv }, key, ct)); } catch (e) { return null; } };
    if (k) { const t = await tryKey(k); if (t != null) return t; }
    for (const key of await oldKeys(id)) { if (key === k) continue; const t = await tryKey(key); if (t != null) return t; }
    return null;
  }
  /* Decrypt messages in place: body becomes the text; unreadable ones are marked. */
  async function openRows(rows, id) {
    for (const m of rows || []) {
      if (!isSealed(m.body)) continue;
      const t = await open(id, m.body);
      m.e2e = true;
      if (t == null) { m.body = ""; m.locked = true; }
      else if (!m.from_me && await broken(t)) { m.hidden_text = t; m.body = HIDDEN; m.filtered = true; }
      else m.body = t;
    }
    return rows;
  }
  async function openPreview(c) {
    if (!c || !isSealed(c.last_body)) return;
    const t = await open(c.other, c.last_body);
    c.last_body = t == null ? "🔒 Encrypted message" : (!c.last_from_me && await broken(t)) ? HIDDEN : t;
  }
  /* The server can't read encrypted messages, so a changed browser could send
     anything. The reader's browser checks them again and hides what breaks the
     rules (the Report button still sends the real text to a moderator). */
  const HIDDEN = "🚫 Hidden: this message broke the chat rules.";
  async function broken(t) {
    try { return await badText(t) || !!(BB.dmLink && BB.dmLink(t)); } catch (e) { return false; }
  }

  /* ── content filter, before encrypting ── */
  /* Rules and look-alike tables come from data/dm-filter.json (exported from the bot). */
  let rules = null, norm = null;
  function variants(t) {
    t = String(t || "");
    let base = t.replace(norm.inv, "").normalize("NFKD")
      .replace(/[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g, "").toLowerCase();
    base = base.replace(/ß/g, "ss");
    for (const [k, v] of norm.multi) base = base.split(k).join(v);
    const map = m => s => Array.from(s, ch => m.has(ch) ? m.get(ch) : ch).join("");
    base = map(norm.single)(base);
    const res = [base], add = v => { if (!res.includes(v)) res.push(v); };
    add(map(norm.punct)(base));
    add(Array.from(base).filter(ch => !norm.markup.has(ch)).join(""));
    if (Array.from(t).filter(ch => norm.upside.has(ch)).length >= 2) add(Array.from(base).reverse().join(""));
    for (const x of res.slice()) add(x.replace(/(.)\1{2,}/gu, "$1"));
    return res;
  }
  async function loadRules() {
    if (rules) return rules;
    const r = await fetch("data/dm-filter.json");
    if (!r.ok) throw new Error("filter " + r.status);
    const list = await r.json();
    const n = (list.find(x => x[0] === "norm") || [])[1];
    if (!n) throw new Error("filter norm");
    const hex = c => "\\u{" + c.toString(16) + "}";
    norm = {
      inv: new RegExp("[" + n.invisible.map(([a, b]) => a === b ? hex(a) : hex(a) + "-" + hex(b)).join("") + "]", "gu"),
      single: new Map(Object.entries(n.single)), multi: Object.entries(n.multi),
      punct: new Map(Object.entries(n.punct)), markup: new Set(Array.from(n.markup)), upside: new Set(Array.from(n.upside)),
    };
    const re = p => new RegExp(p.replace(/\[\^\[:alnum:\]\]/g, "[^0-9a-z\\u00aa-\\uffff]"));
    rules = list.filter(x => x[0] !== "norm").map(([kind, p]) => ({ kind, re: kind === "mask" ? new RegExp(re(p).source, "g") : re(p) }));
    return rules;
  }
  /* Same answer as dm_bad_text on the server. */
  async function badText(t) {
    if (!String(t || "").trim()) return false;
    const rs = await loadRules();
    const r = variants(t), c = [];
    for (const v of r) { const y = v.replace(/(.)\1+/gu, "$1"); if (!r.includes(y) && !c.includes(y)) c.push(y); }
    const mask = rs.find(x => x.kind === "mask");
    const m = r.map(v => mask ? v.replace(mask.re, " ") : v);
    const pool = { text: r, collapsed: c, legacy: m };
    return rs.some(x => (pool[x.kind] || []).some(h => x.re.test(h)));
  }

  BB.dmCrypto = {
    init, restorePin, hasPinBackup, until, onState, on, seal, isSealed, openRows, openPreview, badText, peerKey,
    get state() { return state; },
  };
})();

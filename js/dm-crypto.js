/* End-to-end encryption for website messages (sql/dm-e2ee.sql).

   Each trader has a P-256 key pair. The private key never leaves the browser except
   inside a backup locked with the trader's PIN (PBKDF2 → AES-GCM), so the server
   can't read it. Two traders share an AES-256-GCM key per chat, derived with ECDH +
   HKDF from their keys. A message body is stored as "e1:<iv>.<ciphertext>" (base64).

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

  let me = null, priv = null, pub = null;      // my keys
  let state = "off";                            // off | ok | locked | nokey
  let server = null;                            // { pub, backup } from the server
  const peers = new Map();                      // other id -> public CryptoKey | null
  const chats = new Map();                      // other id -> AES key | null
  const store = id => "bb_dmkey_v1_" + id;

  const same = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
  const loadLocal = () => { try { return JSON.parse(localStorage.getItem(store(me)) || "null"); } catch (e) { return null; } };
  const saveLocal = k => { try { localStorage.setItem(store(me), JSON.stringify(k)); } catch (e) { /* private mode: this tab only */ } };
  async function useLocal(k) {
    priv = await S.importKey("jwk", k.priv, EC, false, ["deriveBits"]);
    pub = k.pub;
    chats.clear();
  }
  async function fresh() {
    const kp = await S.generateKey(EC, true, ["deriveBits"]);
    const k = { priv: await S.exportKey("jwk", kp.privateKey), pub: await S.exportKey("jwk", kp.publicKey) };
    delete k.pub.key_ops; delete k.priv.key_ops;
    return k;
  }
  async function pinKey(pin, salt) {
    const base = await S.importKey("raw", te.encode(String(pin)), "PBKDF2", false, ["deriveKey"]);
    return S.deriveKey({ name: "PBKDF2", salt, iterations: PIN_ROUNDS, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function lock(k, pin) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await S.encrypt({ name: "AES-GCM", iv }, await pinKey(pin, salt), te.encode(JSON.stringify(k.priv)));
    return JSON.stringify({ v: 1, s: b64(salt), i: b64(iv), c: b64(ct) });
  }
  async function unlock(backup, pin) {
    const b = JSON.parse(backup);
    const pt = await S.decrypt({ name: "AES-GCM", iv: unb64(b.i) }, await pinKey(pin, unb64(b.s)), unb64(b.c));
    return JSON.parse(td.decode(pt));
  }

  /* Get my key ready. Returns the state: ok, locked (backup needs the PIN), nokey (a key
     exists on the server but there's no backup), or off (not available). */
  async function init(id) {
    me = id;
    if (!S || !me) return (state = "off");
    try { server = await rpc("dm_my_key"); }
    catch (e) { return (state = "off"); }          /* dm-e2ee.sql not run yet */
    const local = loadLocal();
    if (server && server.pub) {
      const sp = typeof server.pub === "string" ? JSON.parse(server.pub) : server.pub;
      if (local && same(local.pub, sp)) { await useLocal(local); return (state = "ok"); }
      return (state = server.backup ? "locked" : "nokey");
    }
    /* first time: make a key and publish its public half */
    const k = local || await fresh();
    await rpc("dm_set_key", { p_pub: JSON.stringify(k.pub), p_backup: null });
    saveLocal(k);
    await useLocal(k);
    server = { pub: k.pub, backup: null };
    return (state = "ok");
  }
  async function restore(pin) {
    const p = await unlock(server.backup, pin);    /* throws on a wrong PIN */
    const sp = typeof server.pub === "string" ? JSON.parse(server.pub) : server.pub;
    const k = { priv: p, pub: sp };
    saveLocal(k);
    await useLocal(k);
    state = "ok";
  }
  /* A new key: old encrypted messages can't be read with it. */
  async function reset(pin) {
    const k = await fresh();
    await rpc("dm_set_key", { p_pub: JSON.stringify(k.pub), p_backup: pin ? await lock(k, pin) : null });
    saveLocal(k);
    await useLocal(k);
    server = { pub: k.pub, backup: pin ? true : null };
    peers.clear();
    state = "ok";
  }
  async function setPin(pin) {
    const k = loadLocal();
    if (!k) throw new Error("no key");
    await rpc("dm_set_key", { p_pub: JSON.stringify(k.pub), p_backup: await lock(k, pin) });
    server = { pub: k.pub, backup: true };
  }
  const hasBackup = () => !!(server && server.backup);

  async function peerKey(id, refresh) {
    if (!refresh && peers.has(id)) return peers.get(id);
    let k = null;
    try {
      const rows = await rpc("dm_pub_keys", { p_ids: [id] });
      const r = (rows || []).find(x => x.id === id);
      if (r && r.pub) k = await S.importKey("jwk", typeof r.pub === "string" ? JSON.parse(r.pub) : r.pub, EC, false, []);
    } catch (e) { k = null; }
    if (peers.get(id) !== k) chats.delete(id);
    peers.set(id, k);
    return k;
  }
  async function chatKey(id) {
    if (state !== "ok" || !priv) return null;
    if (chats.has(id)) return chats.get(id);
    const theirs = await peerKey(id);
    if (!theirs) { chats.set(id, null); return null; }
    const bits = await S.deriveBits({ name: "ECDH", public: theirs }, priv, 256);
    const base = await S.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
    const salt = te.encode([me, id].sort().join(":"));
    const k = await S.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: te.encode("bloombot-dm-v1") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    chats.set(id, k);
    return k;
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
    if (!k) return null;
    try {
      const [iv, ct] = body.slice(PREFIX.length).split(".");
      return td.decode(await S.decrypt({ name: "AES-GCM", iv: unb64(iv) }, k, unb64(ct)));
    } catch (e) { return null; }
  }
  /* Decrypt messages in place: body becomes the text; unreadable ones are marked. */
  async function openRows(rows, id) {
    for (const m of rows || []) {
      if (!isSealed(m.body)) continue;
      const t = await open(id, m.body);
      m.e2e = true;
      if (t == null) { m.body = ""; m.locked = true; } else m.body = t;
    }
    return rows;
  }
  async function openPreview(c) {
    if (!c || !isSealed(c.last_body)) return;
    const t = await open(c.other, c.last_body);
    c.last_body = t == null ? "🔒 Encrypted message" : t;
  }

  /* ── content filter, before encrypting ── */
  let rules = null;
  const tr = (s, a, b) => { let o = ""; for (const ch of s) { const i = a.indexOf(ch); o += i < 0 ? ch : (b[i] || ""); } return o; };
  function variants(t) {
    let base = String(t || "").replace(/[​-‏⁠﻿­]/g, "").normalize("NFKD")
      .replace(/[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]/g, "").toLowerCase();
    base = base.replace(/ß/g, "ss").replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/þ/g, "th");
    base = tr(base, "013456789øðαεικορτυχавекмнорстух", "oieasgtbgodaeikoptuxabekmhopctyx");
    const res = [base];
    const v = tr(base, "@$!|¡£€+([{<*", "asiiiletccccx");
    if (!res.includes(v)) res.push(v);
    for (const x of res.slice()) { const y = x.replace(/(.)\1{2,}/g, "$1"); if (!res.includes(y)) res.push(y); }
    return res;
  }
  async function loadRules() {
    if (rules) return rules;
    const r = await fetch("data/dm-filter.json");
    if (!r.ok) throw new Error("filter " + r.status);
    const list = await r.json();
    rules = list.map(([kind, p]) => ({ kind, re: new RegExp(p.replace(/\[\^\[:alnum:\]\]/g, "[^0-9a-z\\u00aa-\\uffff]")) }));
    return rules;
  }
  /* Same answer as dm_bad_text on the server. */
  async function badText(t) {
    if (!String(t || "").trim()) return false;
    const rs = await loadRules();
    const r = variants(t), c = [];
    for (const v of r) { const y = v.replace(/(.)\1+/g, "$1"); if (!r.includes(y) && !c.includes(y)) c.push(y); }
    return rs.some(x => (x.kind === "text" ? r : c).some(h => x.re.test(h)));
  }

  BB.dmCrypto = {
    init, restore, reset, setPin, hasBackup, on, seal, isSealed, openRows, openPreview, badText, peerKey,
    get state() { return state; },
  };
})();

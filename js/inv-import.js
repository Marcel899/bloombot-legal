/* "Import" on the collection page: brings your saved collection in line with your inventory.
   Reads inventory screenshots or a screen recording with BB.invScan (js/inv-scan.js) on this
   device, puts the pages together, compares them with what you saved and shows the changes to
   check: new units, changed amounts and units that are gone (only ticked when it's sure).
   The collection page saves them: BB.invImport.open({ values, owned(), have(name), apply(list, step), v }). */
(() => {
  const { el } = BB;
  const SURE = 0.6;       // name confidence below this: ask to check it
  const QSURE = 0.6;      // amount confidence below this: ask to check it
  const SMALL = 90;       // tiles smaller than this (pixels): amounts are harder to read
  const MAX_SIDE = 4096;
  const svg = d => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + "</svg>";
  const I_X = svg('<path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M7 7l10 10M17 7 7 17"/>');
  const I_PIC = svg('<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" d="M4 5h16v14H4z"/><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" d="m4 16 5-5 4 4 2.5-2.5L20 17"/><circle cx="15.5" cy="9" r="1.6" fill="currentColor"/>');
  const I_LOCK = svg('<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>');

  /* the value-list entry for a name the reader found (the game and the list spell a few differently) */
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9+]/g, "");
  /* one unit, several names: the game's label, GTDCDN's name and the value list's can differ
     (a unit renamed after release, a test build). Any one of a group finds the others. */
  const NAME_ALIASES = [
    ["Luminabell", "Luminalily"],
    ["Soulshard", "Soulshard Stem"],
    ["Coffinroot", "Coffin Plant"],
    ["Vitalily", "Vitality"],
    ["Headless Harvester", "Headless"],
  ];
  const ALIAS = new Map();
  for (const g of NAME_ALIASES) for (const n of g) ALIAS.set(norm(n), g);
  function matcher(values) {
    const by = new Map();
    for (const v of values) if (!by.has(norm(v.name))) by.set(norm(v.name), v);
    const one = n => {
      for (const t of [n, n.replace(/^Gold /, "Golden "), n.replace(/ Gift$/i, ""), n + " Gift", n.replace(/Chili/, "Chilly")]) {
        const v = by.get(norm(t));
        if (v) return v;
      }
      return null;
    };
    return n => {
      const v = one(n);
      if (v) return v;
      /* "Gold Luminalily" -> "Gold Luminabell" too */
      const m = /^((?:Gold|Golden|Silver|Bronze|Glass) )?(.*)$/.exec(n), pre = m[1] || "";
      for (const a of ALIAS.get(norm(m[2])) || []) {
        const w = one(pre + a);
        if (w) return w;
      }
      return null;
    };
  }

  /* a picture (or video frame) of w x h -> canvas + pixels at W x H.
     Copied a strip at a time so the loading animation keeps moving. */
  const breath = () => new Promise(r => setTimeout(r, 0));
  async function pixels(src, w, h, W, H, once) {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d", { willReadFrequently: true });
    const data = new ImageData(W, H), same = W === w && H === h && !once;
    const strip = Math.max(16, Math.floor(300000 / W));
    if (!same) { x.drawImage(src, 0, 0, W, H); await breath(); }
    for (let y = 0; y < H; y += strip) {
      const sh = Math.min(strip, H - y);
      if (same) x.drawImage(src, 0, y, W, sh, 0, y, W, sh);
      data.data.set(x.getImageData(0, y, W, sh).data, y * W * 4);
      await breath();
    }
    return { c, data };
  }
  const fit = (w, h) => { const f = Math.min(1, MAX_SIDE / Math.max(w, h)); return [Math.max(1, Math.round(w * f)), Math.max(1, Math.round(h * f))]; };
  /* picture file -> pixels (decoded off the main thread where the browser can) */
  async function picture(file) {
    if (window.createImageBitmap) {
      let bm = null;
      try { bm = await createImageBitmap(file); } catch (e) { /* older browsers: below */ }
      if (bm) {
        try { return await pixels(bm, bm.width, bm.height, ...fit(bm.width, bm.height)); }
        finally { if (bm.close) bm.close(); }
      }
    }
    const url = URL.createObjectURL(file);
    try {
      const im = new Image();
      im.src = url;
      await im.decode();
      return await pixels(im, im.naturalWidth, im.naturalHeight, ...fit(im.naturalWidth, im.naturalHeight));
    } finally { URL.revokeObjectURL(url); }
  }
  function crop(src, t) {
    const c = document.createElement("canvas");
    c.width = c.height = 96;
    const x = c.getContext("2d");
    const sx = Math.max(0, t.x), sy = Math.max(0, t.y);
    const sw = Math.min(src.width, t.x + t.w) - sx, sh = Math.min(src.height, t.y + t.h) - sy;
    if (sw > 0 && sh > 0) x.drawImage(src, sx, sy, sw, sh, (sx - t.x) / t.w * 96, (sy - t.y) / t.h * 96, sw / t.w * 96, sh / t.h * 96);
    return c;
  }

  /* Screen recording -> the moments the picture holds still on a new part of the inventory.
     tick(share done, preview canvas) reports progress. */
  const isVideo = f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name || "");
  async function videoFrames(file, tick) {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    const wait = (ev, ms) => new Promise((ok, bad) => {
      const done = e => { clearTimeout(t); v.removeEventListener(ev, yes); v.removeEventListener("error", no); e ? bad(e) : ok(); };
      const yes = () => done(), no = () => done(new Error("video"));
      const t = setTimeout(() => done(new Error("video")), ms);
      v.addEventListener(ev, yes);
      v.addEventListener("error", no);
    });
    const seek = async t => { v.currentTime = t; await wait("seeked", 10000); };
    try {
      v.src = url;
      await wait("loadedmetadata", 20000);
      /* phones only decode after a play() */
      try { await v.play(); v.pause(); } catch (e) { /* fine on desktop */ }
      const dur = v.duration, W = v.videoWidth, H = v.videoHeight;
      if (!(dur > 0) || !isFinite(dur) || !W || !H) throw new Error("video");
      /* a small grey copy of each sampled moment: enough to see how far the list scrolled */
      const sw = 160, sh = Math.max(16, Math.round(160 * H / W));
      const sc = document.createElement("canvas");
      sc.width = sw; sc.height = sh;
      const sx = sc.getContext("2d", { willReadFrequently: true });
      const pv = document.createElement("canvas");
      pv.width = 480; pv.height = Math.round(480 * H / W);
      const px = pv.getContext("2d", { willReadFrequently: true });   // the video frame is copied once, then shrunk from here
      const grey = () => {
        sx.drawImage(pv, 0, 0, sw, sh);
        const d = sx.getImageData(0, 0, sw, sh).data, g = new Float32Array(sw * sh);
        for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
        return g;
      };
      const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
      /* How far the list moved from a to b, in rows of the small copy (+ = scrolled down), or
         null when b doesn't look like a scrolled a. Only the pixels that changed take part, so
         the still parts of the screen (buttons, the game behind) don't pull it to 0. */
      const shiftOf = (a, b) => {
        const ch = new Uint8Array(sw * sh);
        let n = 0;
        for (let i = 0; i < ch.length; i++) if (Math.abs(a[i] - b[i]) > 14) { ch[i] = 1; n++; }
        if (n < ch.length * 0.004) return { s: 0, n };
        const R = Math.round(sh * 0.7);
        let best = Infinity, bs = 0, at0 = 0;
        for (let s = -R; s <= R; s++) {
          let e = 0, k = 0;
          for (let y = Math.max(0, -s); y < sh && y + s < sh; y++) {
            const ro = y * sw, ra = (y + s) * sw;
            for (let x = 0; x < sw; x++) if (ch[ro + x]) { e += Math.abs(a[ra + x] - b[ro + x]); k++; }
          }
          if (k < n * 0.25) continue;
          e /= k;
          if (s === 0) at0 = e;
          if (e < best) { best = e; bs = s; }
        }
        /* a clear match only: much better than not moving at all */
        return best < 30 && best < at0 * 0.55 ? { s: bs, n, ch } : { s: null, n, ch };
      };
      /* 1. small copies along the whole video (more when the list moved too far between two) */
      const every = Math.max(0.2, dur / 240), S = [];
      const sample = async t => { await seek(t); px.drawImage(v, 0, 0, pv.width, pv.height); return { t, g: grey() }; };
      /* Playing the video through (fast, muted) decodes each frame once; seeking to each moment
         decodes from the last key frame every time, which recordings with few key frames make
         slow. Seeking is the fallback (no frame callbacks, or playback stalls). */
      const played = await new Promise(ok => {
        if (!v.requestVideoFrameCallback) return ok(false);
        let next = 0, done = false, guard = 0;
        const stop = res => { if (done) return; done = true; clearTimeout(guard); v.removeEventListener("ended", end); v.pause(); v.playbackRate = 1; ok(res); };
        const end = () => stop(true);
        const arm = () => { clearTimeout(guard); guard = setTimeout(() => stop(false), 3000); };
        const onFrame = (now, md) => {
          if (done) return;
          arm();
          const t = md.mediaTime;
          if (t >= next) {
            px.drawImage(v, 0, 0, pv.width, pv.height);
            S.push({ t, g: grey() });
            next = t + every * 0.5;   // twice as often: cheap here, and fewer gaps to seek into later
            tick(Math.min(1, t / dur) * 0.7, pv, t, dur);
          }
          v.requestVideoFrameCallback(onFrame);
        };
        v.addEventListener("ended", end);
        seek(0).then(() => {
          v.playbackRate = 3;
          v.requestVideoFrameCallback(onFrame);
          arm();
          return v.play();
        }).catch(() => stop(false));
      });
      /* the rest by seeking (all of it when playing didn't work) */
      const from = S.length ? S[S.length - 1].t + every : Math.min(0.05, dur / 2);
      if (!played || from < dur - every) {
        for (let t = from; t < dur; t += every) {
          S.push(await sample(t));
          tick(Math.min(1, t / dur) * 0.7, pv, t, dur);
        }
      }
      if (!S.length) throw new Error("video");
      for (let i = 1; i < S.length; i++) { S[i].mv = shiftOf(S[i - 1].g, S[i].g); S[i].mv.from = S[i - 1].t; }
      /* the scrolling part of the screen: rows that keep changing */
      const rowHits = new Float32Array(sh);
      let moving = 0;
      for (let i = 1; i < S.length; i++) {
        const m = S[i].mv;
        if (!m.ch || !m.s) continue;
        moving++;
        for (let y = 0; y < sh; y++) { let k = 0; for (let x = 0; x < sw; x++) k += m.ch[y * sw + x]; if (k > sw * 0.15) rowHits[y]++; }
      }
      let band = 0;
      for (let y = 0; y < sh; y++) if (rowHits[y] >= Math.max(1, moving * 0.25)) band++;
      if (band < sh * 0.15) band = sh * 0.5;
      /* the most the list may move between two chosen moments: every row of tiles is then
         wholly on the screen in at least one of them */
      const GAP = band * 0.5;
      /* too far between two samples (a fast flick): look in between too */
      let extra = 0;
      for (let pass = 0; pass < 2 && extra < 160; pass++) {
        const add = [];
        for (let i = 1; i < S.length; i++) {
          const m = S[i].mv;
          if (m.s != null && Math.abs(m.s) <= GAP * 0.8) continue;
          if (m.s == null && m.n < band * sw * 0.3) continue;   // a small change that didn't match (slowing down): not a jump
          const t0 = S[i - 1].t, t1 = S[i].t, k = m.s == null ? 3 : Math.min(4, Math.ceil(Math.abs(m.s) / (GAP * 0.6)));
          for (let j = 1; j < k && extra < 160; j++) { add.push(t0 + (t1 - t0) * j / k); extra++; }
        }
        if (!add.length) break;
        for (const t of add) S.push(await sample(t));
        S.sort((a, b) => a.t - b.t);
        for (let i = 1; i < S.length; i++) if (S[i].mv && S[i - 1].t !== S[i].mv.from) S[i].mv = null;
        for (let i = 1; i < S.length; i++) if (!S[i].mv) { S[i].mv = shiftOf(S[i - 1].g, S[i].g); S[i].mv.from = S[i - 1].t; }
        tick(0.7 + 0.2 * (pass + 1) / 2, pv, dur, dur);
      }
      /* a change that didn't match a scroll: a big one is a jump (a whole screen); a middling one
         in the middle of scrolling (blur) moved about as far as its neighbours did */
      const unmatched = i => {
        const n = S[i].mv.n;
        if (n >= band * sw * 0.3) return band;
        if (n < band * sw * 0.08) return 0;
        let near = 0;
        for (const j of [i - 1, i + 1, i - 2, i + 2]) { const m = S[j] && S[j].mv; if (m && m.s != null) near = Math.max(near, Math.abs(m.s)); }
        return near || GAP * 0.5;
      };
      for (let i = 0; i < S.length; i++) {
        const a = S[i - 1], b = S[i + 1];
        S[i].m = Math.max(a ? diff(a.g, S[i].g) : 0, b ? diff(S[i].g, b.g) : 0);
        /* how far the list has moved since the start (a jump that can't be measured counts as a
           whole screen, so moments on both sides of it are read) */
        const mv = S[i].mv;
        S[i].c = i ? S[i - 1].c + (mv.s == null ? unmatched(i) : Math.abs(mv.s)) : 0;
      }
      /* 2. the moments to read: walking through the video, whenever the list would move more
         than GAP past the last chosen moment, the stillest moment before that is chosen */
      const picks = [];
      const pickIn = (lo, hi) => { let b = lo; for (let j = lo; j <= hi; j++) if (S[j].m < S[b].m) b = j; picks.push(S[b]); return b; };
      let first = 0;
      while (first + 1 < S.length && S[first + 1].c <= GAP * 0.5) first++;
      let last = pickIn(0, first);
      for (let i = last + 1; i < S.length; i++) {
        if (S[i].c - S[last].c <= GAP) continue;
        /* the stillest of the moments in the second half of the way */
        let lo = last + 1;
        while (lo < i - 1 && S[lo].c - S[last].c < GAP * 0.5) lo++;
        last = i - 1 >= lo ? pickIn(lo, i - 1) : pickIn(i, i);
        i = last;
      }
      if (last < S.length - 1 && S[S.length - 1].c - S[last].c > GAP * 0.1) pickIn(last + 1, S.length - 1);
      /* still moments that show the list somewhere new are always worth a read too */
      const ms = S.map(x => x.m).sort((a, b) => a - b);
      const still = Math.max(2.5, ms[Math.floor(ms.length * 0.2)] * 1.6);
      for (let i = 0; i < S.length; i++) {
        if (S[i].m > still || (S[i - 1] && S[i - 1].m < S[i].m) || (S[i + 1] && S[i + 1].m < S[i].m)) continue;
        if (!picks.some(p => Math.abs(p.c - S[i].c) < GAP * 0.35)) picks.push(S[i]);
      }
      picks.sort((a, b) => a.t - b.t);
      const keep = [];
      for (const x of picks) if (!keep.length || keep[keep.length - 1] !== x) keep.push(x);
      const MAXN = 120;
      const use = keep.length > MAXN ? keep.filter((x, i) => i % Math.ceil(keep.length / MAXN) === 0) : keep;
      tick(1, pv, dur, dur, use.length);
      /* 3. each moment at full size, one at a time (a phone can't hold them all) */
      return {
        count: use.length,
        times: use.map(x => +x.t.toFixed(2)),
        frame: async i => {
          await seek(use[i].t);
          return pixels(v, W, H, ...fit(W, H), true);   // one draw: a video frame is costly to convert
        },
        close: () => { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); },
      };
    } catch (e) {
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      throw e;
    }
  }

  /* All pictures -> one row per unit.
     In one picture every tile counts (an equipped copy has its own tile).
     Pages can overlap and a video shows the same page more than once, so the same tile can be
     seen several times: each unit (equipped or not) takes the amount its clearest sightings agree on. */
  function merge(shots, match) {
    const best = new Map();
    for (const s of shots) {
      const here = new Map();
      for (const t of s.tiles) {
        const k = t.name + (t.equipped ? "\u0001e" : "");
        const h = here.get(k) || { qty: 0, tiles: [], conf: 1, badge: true, full: true, small: false };
        h.qty += t.qty;
        h.tiles.push(t);
        h.conf = Math.min(h.conf, t.qtyConf);
        h.badge = h.badge && t.badge;
        h.full = h.full && (t.full || t.qtySeen);
        h.small = h.small || (t.small && !t.badge);
        here.set(k, h);
      }
      for (const [k, h] of here) {
        const twice = h.tiles.length > 1 && !k.endsWith("\u0001e");
        const b = best.get(k) || { obs: [], tiles: [], twice: false };
        b.obs.push(h);
        b.tiles.push(...h.tiles);
        b.twice = b.twice || twice;
        best.set(k, b);
      }
    }
    const by = new Map();
    for (const [k, b] of best) {
      /* a vote: a read badge counts more than none, a whole tile more than a cut one */
      const votes = new Map();
      for (const o of b.obs) votes.set(o.qty, (votes.get(o.qty) || 0) + (o.badge ? 1 : 0.3) * (o.full ? 1 : 0.5) * Math.max(0.05, o.conf));
      let qty = [...votes].sort((x, y) => y[1] - x[1] || y[0] - x[0])[0][0];
      /* small badges lose a digit more often than they gain one (x45 read as x5): a read badge
         with the winner's digits and more wins when it isn't far behind (and is checked below) */
      const within = (a, b) => { const x = String(a), y = String(b); if (y.length <= x.length) return false; let i = 0; for (const ch of y) if (ch === x[i]) i++; return i === x.length; };
      const longer = [...votes].filter(([q]) => within(qty, q) && b.obs.some(o => o.qty === q && o.badge)).sort((x, y) => y[1] - x[1])[0];
      if (longer && longer[1] >= votes.get(qty) * 0.3) qty = longer[0];
      /* sure of the amount when a clear sighting (whole tile, badge read or clearly none) backs
         it and no clear sighting says otherwise; a video sees each tile many times, and a blurry
         look that disagrees shouldn't ask you to check */
      let clear = b.obs.filter(o => o.full && o.conf >= QSURE && !o.small);
      /* small tiles (a 720p video) where no badge was found: two whole sightings that agree count */
      if (!clear.length) {
        const none = b.obs.filter(o => o.full && o.conf >= 0.8 && o.small);
        if (none.length >= 2 && none.every(o => o.qty === none[0].qty)) clear = none;
      }
      const unsure = !clear.some(o => o.qty === qty) || clear.some(o => o.qty !== qty);
      const name = k.split("\u0001")[0];
      const r = by.get(name) || { name, qty: 0, tiles: [], twice: false, unsure: false };
      r.qty += qty;
      r.tiles.push(...b.tiles);
      r.twice = r.twice || b.twice;
      r.unsure = r.unsure || unsure;
      by.set(name, r);
    }
    const out = [];
    out.cut = 0;
    for (const r of by.values()) {
      /* a tile cut off a little at the top still shows its whole name label */
      const full = r.tiles.filter(t => t.full || t.whole);
      const top = (full.length ? full : r.tiles).slice().sort((a, b) => b.conf - a.conf)[0];
      const conf = top.conf;
      /* only part of the tile is on the screen and the reader isn't sure: leave it out */
      if (!full.length && conf < 0.9) { out.cut++; continue; }
      const item = match(r.name);
      const flags = [];
      if (conf < SURE || r.twice) flags.push("name");
      if (r.unsure) flags.push("qty");
      if (!full.length) flags.push("cut");
      const alts = [];
      for (const c of top.cands || []) {
        const v = match(c.name);
        if (v && (!item || v.name !== item.name) && !alts.includes(v.name)) alts.push(v.name);
        if (alts.length >= 3) break;
      }
      out.push({
        found: r.name, item, name: item ? item.name : r.name, qty: Math.max(1, Math.min(9999, r.qty)),
        flags, alts, thumb: top.thumb, on: !!item,
      });
    }
    return out;
  }


  /* Units you saved that no screenshot shows. One is surely gone when two tiles that sit next to
     each other in a screenshot, both read for sure and in A-Z order, are the names just before
     and after it: it would have to be between them. The game sorts by rarity first (each rarity
     has its own frame colour), so the two tiles must share a colour, and the unit must have their
     rarity. Anything less sure is left alone. */
  const key = n => String(n).toLowerCase();
  function goneCheck(shots, gameNames, kindOf, foundGame, distrust, rarOf, rarOfGame) {
    rarOf = rarOf || (() => null); rarOfGame = rarOfGame || (() => null);
    return name => {
      const names = gameNames.get(name) || [];
      if (!names.length) return { sure: false, why: "unread" };
      if (kindOf(name) === "g") return { sure: false, why: "gift" };
      const rar = rarOf(name);
      if (!rar) return { sure: false, why: "unseen" };
      for (const s of shots) {
        if (!s.sorted) continue;
        const q = s.seq;
        const ok = t => t && t.sure && !distrust.has(t.name);
        const same = (x, y) => x.sec === y.sec;
        for (let i = 0; i + 1 < q.length; i++) {
          const a = q[i], b = q[i + 1];
          if (!ok(a) || !ok(b) || b.gold) continue;
          if (rarOfGame(b.name) !== rar) continue;
          const p = q[i - 1], n = q[i + 2];
          if (a.gold) {
            /* the first unit after the gifts: every unit of its rarity before it in A-Z would show here */
            if (names.some(g => key(g) < key(b.name)) && (!ok(n) || n.gold || !same(b, n) || key(b.name) <= key(n.name))) return { sure: true, why: "start", b: b.name };
            continue;
          }
          if (!same(a, b) || rarOfGame(a.name) !== rar) continue;
          if (!(key(a.name) < key(b.name))) continue;
          /* the neighbours must be in order too, so a misread tile can't fake a gap */
          if (ok(p) && !p.gold && same(p, a) && key(p.name) > key(a.name)) continue;
          if (ok(n) && !n.gold && same(n, b) && key(n.name) < key(b.name)) continue;
          if (names.some(g => key(a.name) < key(g) && key(g) < key(b.name))) return { sure: true, why: "between", a: a.name, b: b.name };
        }
      }
      return { sure: false, why: foundGame.size ? "unseen" : "none" };
    };
  }

  let open = false;
  function show(opts) {
    if (open) return;
    open = true;
    const match = matcher(opts.values);
    const REFS_URL = "data/inv-refs.json?v=" + (opts.v || "");
    /* start loading the reader right away, so it's ready by the time a file is picked */
    let ready = null;
    const getReady = () => {
      if (!ready) ready = BB.invScan.prepare({ refs: REFS_URL }).then(() => BB.invScan.loadRefs(REFS_URL)).catch(e => { ready = null; throw e; });
      return ready;
    };
    getReady().catch(() => {});
    const shots = [];            // [{ tiles, seq, sorted, small }]
    const seen = new Set();      // same file twice: read once
    const notes = [];
    let rows = [], gone = [], mode = "set", busy = false;
    const edits = new Map();     // what you changed, by the name the reader found: { item, qty, on }
    const goneEdits = new Map(); // name -> remove it or not, as you ticked it
    const edit = (r, k, v) => { const e = edits.get(r.found) || {}; e[k] = v; edits.set(r.found, e); };

    const back = el("div", "wm-back ci-back");
    const box = el("div", "panel ci-box");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "ci-h");
    const opener = document.activeElement;

    const head = el("div", "ci-head");
    const hic = el("span", "ci-hic");
    hic.innerHTML = I_PIC;
    const ht = el("div");
    const h = el("h2", null, "Import from the game");
    h.id = "ci-h";
    const sub = el("p", null, "Bloombot reads your inventory and brings your collection up to date.");
    ht.append(h, sub);
    const x = el("button", "dms-x");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.innerHTML = I_X;
    head.append(hic, ht, x);
    /* where you are: add -> read -> check and save */
    const steps = el("ol", "ci-steps");
    const stepLis = ["Add pictures", "Read", "Check and save"].map((t, i) => {
      const li = el("li");
      li.append(el("i", null, String(i + 1)), el("span", null, t));
      return li;
    });
    steps.append(...stepLis);

    /* step 1: pick pictures or a recording */
    const file = el("input");
    file.type = "file";
    file.accept = "image/*,video/*";
    file.multiple = true;
    file.hidden = true;
    const drop = el("button", "ci-drop");
    drop.type = "button";
    const dIc = el("span", "ci-dic");
    dIc.innerHTML = I_PIC;
    const coarse = matchMedia("(pointer:coarse)").matches;
    drop.append(dIc, el("strong", null, coarse ? "Choose screenshots or a video" : "Drop screenshots or a screen recording"),
      el("span", null, coarse ? "From your photos" : "or click to choose · Ctrl+V pastes a screenshot"));
    const how = el("ol", "ci-how");
    for (const t of ["Open your inventory in the game.", "Take a screenshot of each page, or record your screen while you scroll slowly through it.", "Add them here. Bloombot shows what changed before anything is saved."]) how.append(el("li", null, t));
    const priv = el("p", "ci-priv");
    const lk = el("span");
    lk.innerHTML = I_LOCK;
    priv.append(lk, "Read on your device. Nothing is uploaded.");
    const pick = el("div", "ci-pick");
    pick.append(drop, file, how, priv);

    /* step 2: reading */
    const run = el("div", "ci-run");
    run.hidden = true;
    const pv = el("div", "ci-pv");
    const pvi = el("div", "ci-pvi");
    pv.append(pvi);
    const step = el("strong", "ci-step");
    step.setAttribute("aria-live", "polite");
    const bar = el("div", "ci-bar");
    const fill = el("i");
    bar.append(fill);
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-label", "Progress");
    const so = el("span", "ci-so");
    run.append(pv, step, bar, so);

    /* step 3: check and save */
    const rev = el("div", "ci-rev");
    rev.hidden = true;
    const sum = el("div", "ci-sum");
    const imp = el("div", "ci-imp");
    imp.setAttribute("aria-live", "polite");
    const note = el("div", "ci-note");
    const list = el("div", "ci-list");
    const modeBox = el("div", "ci-mode");
    modeBox.setAttribute("role", "radiogroup");
    modeBox.setAttribute("aria-label", "How to save");
    const MODES = {
      set: ["Match my inventory", "Amounts become what's in the pictures. Ticked units that are gone get removed."],
      add: ["Add on top", "Adds these amounts to what you already have. Nothing is removed."],
    };
    const modeBtns = Object.entries(MODES).map(([k, [t, d]]) => {
      const b = el("button", "ci-mb");
      b.type = "button";
      b.dataset.k = k;
      b.setAttribute("role", "radio");
      b.append(el("strong", null, t), el("span", null, d));
      b.onclick = () => { if (mode !== k) { mode = k; draw(); } };
      return b;
    });
    modeBox.append(...modeBtns);
    const modeHint = el("p", "ci-mh");
    const foot = el("div", "ci-foot");
    const more = el("button", "brick dark sm", "Add more");
    more.type = "button";
    const save = el("button", "brick green ci-save", "Save");
    save.type = "button";
    foot.append(more, save);
    rev.append(sum, imp, modeBox, modeHint, note, list);

    box.append(head, steps, pick, run, rev, foot);
    foot.hidden = true;
    back.append(box);
    document.body.append(back);
    document.documentElement.classList.add("ci-lock");

    const close = () => {
      if (busy === "save") return;
      busy = false;
      open = false;
      back.remove();
      document.documentElement.classList.remove("ci-lock");
      document.removeEventListener("keydown", esc, true);
      document.removeEventListener("paste", paste);
      if (opener && opener.focus) opener.focus({ preventScroll: true });
    };
    const esc = e => {
      if (e.key !== "Escape" || (e.target.closest && e.target.closest(".ci-ren"))) return;
      e.stopPropagation();
      close();
    };
    const usable = f => /^image\//.test(f.type) || isVideo(f);
    const paste = e => {
      const fs = [...((e.clipboardData && e.clipboardData.files) || [])].filter(usable);
      if (fs.length && !busy) { e.preventDefault(); read(fs); }
    };
    document.addEventListener("keydown", esc, true);
    document.addEventListener("paste", paste);
    back.onclick = e => { if (e.target === back && !busy) close(); };
    x.onclick = close;
    drop.onclick = () => file.click();
    more.onclick = () => file.click();
    file.onchange = () => { const fs = [...file.files]; file.value = ""; if (fs.length) read(fs); };
    for (const t of [drop, box]) {
      t.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
      t.addEventListener("dragleave", e => { if (!box.contains(e.relatedTarget)) drop.classList.remove("over"); });
      t.addEventListener("drop", e => {
        e.preventDefault();
        drop.classList.remove("over");
        const fs = [...e.dataTransfer.files].filter(usable);
        if (fs.length && !busy) read(fs);
        else if (!busy) BB.toast("Drop a screenshot (PNG or JPG) or a screen recording.", "bad");
      });
    }
    setTimeout(() => drop.focus(), 30);

    function stage(s) {
      const at = ["pick", "run", "rev"].indexOf(s);
      stepLis.forEach((li, i) => { li.className = i < at ? "done" : i === at ? "on" : ""; if (i === at) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); });
      pick.hidden = s !== "pick";
      run.hidden = s !== "run";
      rev.hidden = s !== "rev";
      foot.hidden = s !== "rev";
      box.classList.toggle("wide", s === "rev");
    }
    let shown = 0;
    function progress(p) {
      p = Math.max(shown, Math.min(1, p));
      shown = p;
      fill.style.transform = "scaleX(" + p.toFixed(3) + ")";
      bar.setAttribute("aria-valuenow", String(Math.round(p * 100)));
    }
    function preview(c) {
      pvi.replaceChildren(c);
      pvi.style.aspectRatio = c.width + " / " + c.height;
      pvi.style.setProperty("--ar", (c.width / c.height).toFixed(3));
    }
    const found = () => { const n = merge(shots, match).filter(r => r.item).length; so.textContent = n === 1 ? "1 unit found" : n + " units found"; };

    /* one picture: the tiles light up as they're read */
    async function readPicture(pic, base, part, grid) {
      preview(pic.c);
      pvi.classList.add("scan");
      let boxes = [];
      const res = await BB.invScan.scan(pic.data, {
        grid,
        onTiles: ts => {
          if (!ts.length) return;
          /* zoom in on the inventory */
          const W = pic.c.width, H = pic.c.height, sz = ts[0].w;
          const x0 = Math.max(0, Math.min(...ts.map(t => t.x)) - sz * 0.4), y0 = Math.max(0, Math.min(...ts.map(t => t.y)) - sz * 0.4);
          const x1 = Math.min(W, Math.max(...ts.map(t => t.x + t.w)) + sz * 0.4), y1 = Math.min(H, Math.max(...ts.map(t => t.y + t.h)) + sz * 0.4);
          const cw = x1 - x0, chh = y1 - y0, k = Math.min(1, 900 / cw);
          const z = document.createElement("canvas");
          z.width = Math.max(1, Math.round(cw * k));
          z.height = Math.max(1, Math.round(chh * k));
          z.getContext("2d").drawImage(pic.c, x0, y0, cw, chh, 0, 0, z.width, z.height);
          preview(z);
          boxes = ts.map((t, n) => {
            const b = el("i", "ci-tb" + (t.full ? "" : " cut"));
            b.style.left = ((t.x - x0) / cw * 100) + "%";
            b.style.top = ((t.y - y0) / chh * 100) + "%";
            b.style.width = (t.w / cw * 100) + "%";
            b.style.height = (t.h / chh * 100) + "%";
            b.style.animationDelay = Math.min(n * 12, 400) + "ms";
            return b;
          });
          pvi.append(...boxes);
        },
        onProgress: (i, n) => {
          for (let k = 0; k < i && k < boxes.length; k++) boxes[k].classList.add("on");
          progress(base + part * (n ? i / n : 1));
        },
      });
      pvi.classList.remove("scan");
      boxes.forEach(b => b.classList.add("on"));
      const small = res.size > 0 && res.size < SMALL;
      const tiles = [], seq = [];
      for (const t of res.tiles) {
        if (t.skip || !t.name) { seq.push(null); continue; }
        const tile = {
          name: t.name, conf: t.conf, qty: t.qty || 1, qtyConf: t.qtyConf || 0, badge: !!t.badge, equipped: !!t.equipped,
          full: !!t.full, cutTop: !!t.cutTop, qtySeen: !!t.qtySeen, whole: !!t.full || (!!t.cutTop && t.vis >= 0.85),
          small, cands: t.cands, thumb: crop(pic.c, t),
        };
        tiles.push(tile);
        seq.push({ name: t.name, gold: !!t.gold, sec: t.sec, sure: !!t.full && t.conf >= 0.8 && !t.byOrder && !t.offOrder });
      }
      return { tiles, seq, sorted: !!res.sorted, small, none: !res.tiles.length, grid: res.fromGrid ? null : res.grid, whole: res.tiles.filter(t => t.full && !t.skip).length };
    }

    /* read new files, then show everything found so far */
    async function read(files) {
      files = files.filter(f => {
        const k = f.name + "|" + f.size + "|" + f.lastModified;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      if (!files.length) { BB.toast("You already added that.", "info"); return; }
      busy = "read";
      stage("run");
      shown = 0;
      progress(0);
      so.textContent = "";
      if (!pvi.firstChild) { bar.classList.add("wait"); step.textContent = "Getting ready…"; }
      try { await getReady(); }
      catch (e) {
        busy = false;
        bar.classList.remove("wait");
        BB.toast("Couldn't load the reader. Check your connection and try again.", "bad");
        files.forEach(f => seen.delete(f.name + "|" + f.size + "|" + f.lastModified));
        stage(shots.length ? "rev" : "pick");
        return;
      }
      bar.classList.remove("wait");
      const many = files.length > 1;
      for (let f = 0; f < files.length; f++) {
        if (!busy) return;            // closed
        const fl = files[f], base = f / files.length, part = 1 / files.length;
        const label = fl.name || (isVideo(fl) ? "the video" : "a picture");
        if (isVideo(fl)) {
          step.textContent = many ? "Looking through file " + (f + 1) + " of " + files.length : "Looking through your video";
          pvi.classList.add("scan");
          let vid;
          try {
            const mmss = t => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
            vid = await videoFrames(fl, (p, c, t, dur, n) => {
              if (c && c.width) preview(c);
              pvi.classList.add("scan");
              progress(base + part * 0.35 * p);
              so.textContent = n != null ? (n === 1 ? "1 still moment to read" : n + " still moments to read") : mmss(t) + " of " + mmss(dur);
            });
          } catch (e) {
            pvi.classList.remove("scan");
            notes.push("Couldn't open " + label + ". This browser may not play that video type: try an MP4, or screenshots.");
            continue;
          }
          let any = false;
          try {
            /* the grid a clear moment shows helps read the blurrier ones (the columns don't move);
               moments read before it was known get a second look */
            let grid = null;
            const again = [];
            const one = async (k, fb, fp) => {
              let shot;
              try { shot = await readPicture(await vid.frame(k), fb, fp, grid); } catch (e) { return null; }
              /* the list's edges don't move: keep the widest seen; the columns from the clearest moment */
              if (shot.grid) {
                const g = { ...shot.grid, whole: shot.whole };
                grid = !grid ? g : { ...(g.whole > grid.whole ? g : grid), top: Math.min(grid.top, g.top), bottom: Math.max(grid.bottom, g.bottom) };
              }
              return shot;
            };
            for (let k = 0; k < vid.count; k++) {
              if (!busy) return;
              step.textContent = "Reading part " + (k + 1) + " of " + vid.count + (many ? " · file " + (f + 1) + " of " + files.length : "");
              const fb = base + part * (0.35 + 0.65 * k / vid.count), fp = part * 0.65 / vid.count;
              const hadGrid = !!grid, shot = await one(k, fb, fp);
              if (!shot) continue;
              if (!hadGrid && shot.whole < 4) { again.push([k, shot]); continue; }
              if (shot.tiles.length) { shots.push(shot); any = true; found(); }
              if (shot.small) notes.push("The video is quite small, so some amounts may be off. Check them, or record at full size.");
            }
            for (const [k, first] of again) {
              if (!busy) return;
              let shot = first;
              if (grid) {
                step.textContent = "Another look at part " + (k + 1);
                const s2 = await one(k, base + part * 0.99, part * 0.01);
                if (s2 && s2.tiles.length >= first.tiles.length) shot = s2;
              }
              if (shot.tiles.length) { shots.push(shot); any = true; found(); }
            }
          } finally { vid.close(); }
          if (!any) notes.push("No inventory found in " + label + ". Open your inventory and scroll slowly while recording.");
          continue;
        }
        step.textContent = many ? "Reading screenshot " + (f + 1) + " of " + files.length : "Reading your screenshot";
        let pic, shot;
        try { pic = await picture(fl); }
        catch (e) {
          notes.push(/hei[cf]/i.test((fl.type || "") + " " + (fl.name || ""))
            ? "Couldn't open " + label + ": this browser can't read HEIC photos. Use a screenshot (PNG or JPG) instead."
            : "Couldn't open " + label + ". Use a PNG or JPG screenshot.");
          continue;
        }
        try { shot = await readPicture(pic, base, part); }
        catch (e) { notes.push("Couldn't read " + label + "."); continue; }
        if (shot.none) notes.push("No inventory found in " + label + ". Open your inventory and screenshot the whole screen.");
        else if (shot.small) notes.push("A screenshot is quite small, so some amounts may be off. Check them, or use a full-size screenshot.");
        if (shot.tiles.length) shots.push(shot);
        found();
        progress(base + part);
      }
      busy = false;
      if (!open) return;
      progress(1);
      await new Promise(r => setTimeout(r, 250));
      review();
    }

    /* the game's names for each value-list name, to look for it in the A-Z order */
    let gameNames = null;
    async function names() {
      if (gameNames) return gameNames;
      const refs = await BB.invScan.loadRefs(REFS_URL);
      gameNames = new Map();
      for (const it of refs.items) {
        const v = match(it.n);
        if (!v) continue;
        const l = gameNames.get(v.name) || [];
        if (!l.includes(it.n)) l.push(it.n);
        gameNames.set(v.name, l);
      }
      return gameNames;
    }

    /* rows from everything read so far, with your own changes kept */
    async function review() {
      rows = merge(shots, match).map(r => {
        const e = edits.get(r.found);
        if (!e) return r;
        if (e.item) { r.item = e.item; r.name = e.item.name; r.edited = true; r.flags = r.flags.filter(f => f !== "name"); }
        if (e.qty != null) { r.qty = e.qty; r.flags = r.flags.filter(f => f !== "qty"); }
        if (e.on != null) r.on = e.on && !!r.item;
        return r;
      });
      if (!rows.length) {
        stage("pick");
        const msg = [...new Set(notes)].join(" ") || "No units found. Open your inventory in the game and take a screenshot of the whole screen.";
        BB.toast(msg, "bad", { title: "Nothing found" });
        notes.length = 0;
        return;
      }
      try { await names(); } catch (e) { gameNames = new Map(); }
      stage("rev");
      draw();
      /* some files gave nothing (or a warning) while others worked: say so, once */
      if (notes.length) { BB.toast([...new Set(notes)].join(" "), "info"); notes.length = 0; }
    }

    /* saved units that aren't in any row */
    function missing() {
      const have = new Set(rows.filter(r => r.item).map(r => r.name));
      const kindOf = n => { const v = opts.values.find(x => x.name === n); return v && v.category === "gamepasses" ? "g" : "u"; };
      /* tiles you renamed were misread, so they can't vouch for a gap */
      const distrust = new Set(rows.filter(r => r.edited).map(r => r.found));
      const rarOf = n => { const v = opts.values.find(x => x.name === n); return v && v.rarity ? String(v.rarity).toLowerCase() : null; };
      const rarOfGame = g => { const v = match(g); return v ? rarOf(v.name) : null; };
      const check = goneCheck(shots, gameNames || new Map(), kindOf, have, distrust, rarOf, rarOfGame);
      return opts.owned().filter(o => !have.has(o.name)).map(o => {
        const g = check(o.name);
        const e = goneEdits.get(o.name);
        return { name: o.name, qty: o.qty, sure: g.sure, why: g, off: e != null ? !e : !g.sure };
      }).sort((a, b) => (b.sure - a.sure) || a.name.localeCompare(b.name));
    }

    /* two rows can end up as one unit (after a rename): their amounts are added together */
    function totals() {
      const t = new Map();
      for (const r of rows) if (r.on && r.item) t.set(r.name, (t.get(r.name) || 0) + r.qty);
      return t;
    }
    const finalQty = (name, t) => Math.min(9999, (mode === "add" ? opts.have(name) : 0) + (t.get(name) || 0));
    function changes() {
      const t = totals();
      const c = [...t.keys()].map(name => ({ name, qty: finalQty(name, t), was: opts.have(name) })).filter(x => x.qty !== x.was);
      if (mode === "set") for (const g of gone) if (!g.off) c.push({ name: g.name, qty: 0, was: g.qty });
      return c;
    }

    function line(r) {
      const d = el("div", "ci-row");
      const pk = el("label", "col-pick");
      const cb = el("input");
      cb.type = "checkbox";
      cb.checked = r.on;
      cb.disabled = !r.item;
      cb.setAttribute("aria-label", "Save " + r.name);
      cb.onchange = () => { r.on = cb.checked; edit(r, "on", r.on); paint(); };
      pk.append(cb, el("i"));
      const th = r.thumb;
      th.className = "ci-thumb";
      th.setAttribute("aria-hidden", "true");
      const t = el("div", "ci-t");
      const nm = el("button", "ci-name", r.name);
      nm.type = "button";
      nm.title = "Change the unit";
      nm.onclick = () => rename(r, nm);
      const subl = el("span", "ci-sub");
      r._sub = subl;
      t.append(nm, subl);
      const fl = el("span", "ci-flags");
      if (!r.item) fl.append(el("em", "ci-flag bad", "Not on the value list, can't be saved"));
      else {
        if (r.flags.includes("cut")) fl.append(el("em", "ci-flag", "Only partly in the picture"));
        if (r.flags.includes("name")) fl.append(el("em", "ci-flag", "Is this the right unit?"));
        if (r.flags.includes("qty")) fl.append(el("em", "ci-flag", "Is " + r.qty + " the right amount?"));
      }
      if (r.flags.includes("name") || !r.item) {
        for (const a of r.alts.slice(0, 2)) {
          const b = el("button", "ci-alt", a);
          b.type = "button";
          b.title = "Use " + a;
          b.onclick = () => { setName(r, a); };
          fl.append(b);
        }
      }
      const q = el("div", "col-qty");
      const minus = el("button", "col-qb", "−"); minus.type = "button"; minus.setAttribute("aria-label", "One less " + r.name);
      const plus = el("button", "col-qb", "+"); plus.type = "button"; plus.setAttribute("aria-label", "One more " + r.name);
      const n = el("input", "col-qn");
      n.type = "number"; n.min = "1"; n.max = "9999"; n.value = r.qty; n.inputMode = "numeric";
      n.setAttribute("aria-label", "How many " + r.name);
      const setQ = v => { r.qty = Math.max(1, Math.min(9999, Math.round(v) || 1)); edit(r, "qty", r.qty); n.value = r.qty; paint(); };
      minus.onclick = () => setQ(r.qty - 1);
      plus.onclick = () => setQ(r.qty + 1);
      n.onchange = () => setQ(parseInt(n.value, 10));
      q.append(minus, n, plus);
      if (!r.item) { minus.disabled = plus.disabled = n.disabled = true; }
      d.append(pk, th, t, q);
      if (fl.childNodes.length) d.append(fl);
      r._row = d;
      return d;
    }

    /* a saved unit no screenshot shows: tick to remove it */
    function goneLine(g) {
      const d = el("div", "ci-row gone" + (g.off ? " off" : ""));
      const pk = el("label", "col-pick");
      const cb = el("input");
      cb.type = "checkbox";
      cb.checked = !g.off;
      cb.setAttribute("aria-label", "Remove " + g.name);
      cb.onchange = () => { g.off = !cb.checked; goneEdits.set(g.name, cb.checked); d.classList.toggle("off", g.off); paint(); };
      pk.append(cb, el("i"));
      const v = opts.values.find(x => x.name === g.name) || { name: g.name };
      const im = BB.itemImg(v, "ci-thumb ci-gimg");
      const t = el("div", "ci-t");
      t.append(el("strong", "ci-gname", g.name));
      const w = g.why, s2 = el("span", "ci-sub");
      s2.append(el("span", null, "You have " + g.qty));
      if (g.sure) s2.append(el("span", "ci-d down", "Gone"));
      t.append(s2);
      const why = el("span", "ci-why", g.sure
        ? (w.why === "start" ? "Your inventory starts with " + w.b + ", and it would come before that." : "It would show between " + w.a + " and " + w.b + ".")
        : w.why === "unread" ? "Bloombot can't read this one from pictures yet."
          : w.why === "gift" ? "Gifts are only removed if you tick them."
            : "Not in these pictures. Add one of that part of your inventory to check.");
      t.append(why);
      d.append(pk, im, t);
      return d;
    }

    function setName(r, name) {
      const v = opts.values.find(x => x.name === name);
      if (!v) return;
      r.item = v;
      r.name = v.name;
      r.on = true;
      r.edited = true;
      r.flags = r.flags.filter(f => f !== "name");
      edit(r, "item", v);
      edit(r, "on", true);
      if (rows.some(o => o !== r && o.item && o.name === v.name)) BB.toast(v.name + " is in the list twice now, so both amounts are added together.", "info");
      draw();
    }

    function rename(r, btn) {
      const wrap = el("div", "ci-ren");
      const inp = el("input", "search ci-rin");
      inp.type = "search";
      inp.value = r.item ? r.name : "";
      inp.placeholder = "Type the unit's name…";
      inp.autocomplete = "off";
      inp.setAttribute("aria-label", "Unit name");
      const sug = el("div", "sugs ci-sugs");
      wrap.append(inp, sug);
      btn.replaceWith(wrap);
      inp.focus();
      inp.select();
      let opts2 = [], idx = 0, done = false;
      const find = s => {
        s = s.trim().toLowerCase();
        if (!s) return r.alts.map(a => opts.values.find(v => v.name === a)).filter(Boolean);
        return opts.values.filter(v => v.name.toLowerCase().includes(s))
          .sort((a, b) => (b.name.toLowerCase().startsWith(s) - a.name.toLowerCase().startsWith(s)) || a.name.localeCompare(b.name)).slice(0, 6);
      };
      const drawS = () => {
        sug.replaceChildren(...opts2.map((v, i) => {
          const o = el("button", "sug" + (i === idx ? " on" : ""));
          o.type = "button";
          o.append(BB.itemImg(v, "sug-img"), el("span", null, v.name));
          o.onmousedown = e => { e.preventDefault(); finish(v.name); };
          return o;
        }));
        sug.hidden = !opts2.length;
      };
      const finish = name => {
        if (done) return;
        done = true;
        if (name) setName(r, name); else draw();
      };
      inp.oninput = () => { opts2 = find(inp.value); idx = 0; drawS(); };
      inp.onkeydown = e => {
        if (e.key === "ArrowDown") { idx = Math.min(idx + 1, opts2.length - 1); drawS(); e.preventDefault(); }
        else if (e.key === "ArrowUp") { idx = Math.max(idx - 1, 0); drawS(); e.preventDefault(); }
        else if (e.key === "Enter") { e.preventDefault(); finish(opts2[idx] ? opts2[idx].name : null); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(null); }
      };
      inp.onblur = () => setTimeout(() => finish(null), 150);
      opts2 = find(inp.value === r.name ? "" : inp.value);
      drawS();
    }

    function group(title, items, cls, make, hint) {
      if (!items.length) return null;
      const fold = cls === "skip";
      const g = el(fold ? "details" : "section", "ci-grp " + (cls || ""));
      const hd = el(fold ? "summary" : "h3", "ci-gh");
      hd.append(el("span", null, title), el("b", null, String(items.length)));
      g.append(hd);
      if (hint) g.append(el("p", "ci-gt", hint));
      g.append(...items.map(make || line));
      return g;
    }

    let checkG = null, checkN = 0;
    function draw() {
      gone = mode === "set" ? missing() : [];
      const check = rows.filter(r => r.item && r.flags.length && !r.edited);
      const ok = rows.filter(r => r.item && !(r.flags.length && !r.edited));
      const skip = rows.filter(r => !r.item);
      const st = list.scrollTop;
      const sureGone = gone.filter(g => g.sure).length;
      const goneG = group("Not in your pictures", gone, "gone", goneLine, sureGone
        ? "Ticked ones are surely gone: they'd show between two units Bloombot read. Untick any you still have."
        : "Nothing here is removed unless you tick it.");
      list.replaceChildren(...[
        group("Check these", check, "warn", null, "Bloombot isn't sure about these. Tap the name or change the amount if it's wrong, or untick to skip."),
        sureGone ? goneG : null,
        group(check.length || gone.length ? "Looks right" : "Found", ok, "", null, "Read clearly. Untick anything you don't want saved."),
        sureGone ? null : goneG,
        group("Can't be saved", skip, "skip", null, "These aren't on the value list, so they can't go in a collection. If one was misread, tap its name to pick the right unit."),
      ].filter(Boolean));
      list.scrollTop = st;
      const nu = new Set(rows.filter(r => r.item).map(r => r.name)).size;
      const what = shots.length === 1 ? "1 picture" : shots.length + " pictures";
      sum.replaceChildren("Found ", el("strong", null, nu + (nu === 1 ? " unit" : " units")), " in " + what + ". Here's what will change:");
      checkG = list.querySelector(".ci-grp.warn");
      checkN = check.length;
      const ns = [...new Set(notes)];
      const cut = merge(shots, match).cut;
      if (cut) ns.push((cut === 1 ? "1 tile at the edge was" : cut + " tiles at the edge were") + " cut off. Add another picture to include " + (cut === 1 ? "it." : "them."));
      note.replaceChildren(...ns.map(t => el("p", null, t)));
      note.hidden = !ns.length;
      paint();
    }

    /* everything that depends on the mode, the ticks and the amounts */
    function paint() {
      modeBtns.forEach(b => { const on = b.dataset.k === mode; b.setAttribute("aria-checked", String(on)); b.classList.toggle("on", on); });
      modeHint.textContent = MODES[mode][1];
      const t = totals();
      for (const r of rows) {
        if (!r._sub) continue;
        r._row.classList.toggle("off", !r.on);
        const have = opts.have(r.name);
        const to = finalQty(r.name, t);
        r._sub.replaceChildren();
        if (!r.item) { r._sub.append(el("span", null, "×" + r.qty + " in the picture")); continue; }
        if (!r.on) r._sub.append(el("span", null, have ? "You have " + have : "Not in your collection"), el("span", "ci-d same", "Skipped"));
        else if (!have) r._sub.append(el("span", "ci-d new", "New"));
        else if (to === have) r._sub.append(el("span", null, "You have " + have), el("span", "ci-d same", "No change"));
        else r._sub.append(el("span", null, "You have " + have), el("span", "ci-d " + (to > have ? "up" : "down"), "→ " + to + " (" + (to > have ? "+" : "−") + Math.abs(to - have) + ")"));
      }
      const c = changes();
      const nNew = c.filter(x => !x.was).length, nDel = c.filter(x => !x.qty).length, nUp = c.length - nNew - nDel;
      const bits = [nNew && nNew + " new", nUp && nUp + " changed", nDel && nDel + " removed"].filter(Boolean);
      const chip = (n, cls, one, many) => { const c = el("span", "ci-ic " + cls); c.append(el("b", null, String(n)), " " + (n === 1 ? one : many)); return c; };
      const chips = [];
      if (nNew) chips.push(chip(nNew, "new", "new unit", "new units"));
      if (nUp) chips.push(chip(nUp, "up", "amount changed", "amounts changed"));
      if (nDel) chips.push(chip(nDel, "down", "removed", "removed"));
      if (!c.length) chips.push(el("span", "ci-ic", "Nothing changes: your collection already matches"));
      if (checkN) {
        const c = el("button", "ci-ic warn");
        c.type = "button";
        c.append(el("b", null, String(checkN)), " to check");
        c.onclick = () => { if (checkG) checkG.scrollIntoView({ behavior: "smooth", block: "start" }); };
        chips.push(c);
      }
      imp.replaceChildren(...chips);
      save.disabled = !c.length || !!busy;
      if (!c.length) save.textContent = "Nothing to change";
      else save.replaceChildren(el("span", "ci-sl", "Save: " + bits.join(", ")), el("span", "ci-ss", "Save " + (c.length === 1 ? "1 change" : c.length + " changes")));
    }

    save.onclick = async () => {
      const c = changes();
      if (!c.length || busy) return;
      busy = "save";
      save.disabled = more.disabled = true;
      box.classList.add("saving");
      const nNew = c.filter(x => !x.was).length, nDel = c.filter(x => !x.qty).length, nUp = c.length - nNew - nDel;
      save.textContent = "Saving…";
      try {
        await opts.apply(c.map(r => ({ name: r.name, qty: r.qty })), (i, n) => { save.textContent = "Saving " + i + " of " + n + "…"; });
        busy = false;
        close();
        const undo = c.map(r => ({ name: r.name, qty: r.was }));
        BB.toast([nNew && (nNew === 1 ? "1 unit added" : nNew + " units added"), nUp && (nUp === 1 ? "1 amount updated" : nUp + " amounts updated"), nDel && (nDel === 1 ? "1 removed" : nDel + " removed")].filter(Boolean).join(", ") + ".", "ok", {
          title: "Collection updated",
          action: { label: "Undo", run: async () => {
            try { await opts.apply(undo, () => {}); BB.toast("Your collection is back to how it was.", "ok", { title: "Undone" }); }
            catch (e) { BB.toast(opts.errText ? opts.errText(e) : "Something went wrong. Try again.", "bad", { title: "Couldn't undo everything" }); }
          } },
        });
      } catch (e) {
        busy = false;
        box.classList.remove("saving");
        more.disabled = false;
        paint();
        BB.toast(opts.errText ? opts.errText(e) : "Something went wrong. Try again.", "bad", { title: "Not everything was saved" });
      }
    };
  }

  BB.invImport = { open: show, _merge: merge, _matcher: matcher, _gone: goneCheck };
})();

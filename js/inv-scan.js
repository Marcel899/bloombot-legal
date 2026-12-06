/* Inventory screenshot reader for the collection page.
   Finds the item tiles in a Garden TD inventory screenshot (any device, any UI size),
   works out which unit each tile shows and reads its xN amount badge:
     1. tiles   - every tile has a bright one-colour frame; frames of the most common
                  square size that line up in a grid are the tiles.
     2. icon    - the tile picture, shrunk to a 16 x 16 colour grid, is compared with every
                  unit icon (data/inv-refs.json, laid over the tile's own background colour).
     3. name    - the white name label is compared with every name written in the game's font
                  (a quick look), then the best few are drawn white with a dark outline at the
                  label's size and slid over it (a close look). The game often shows the picture
                  zoomed in or with other art, so a label that reads well counts a bit more than
                  the picture; it also tells look-alikes (Bronze / Silver / Gold) apart.
     4. amount  - the white "x12" badge in the top right, read digit by digit.
   Everything runs in the browser: the picture never leaves the device. */
(() => {
  const BBX = window.BB || (window.BB = {});
  /* The game writes unit names in Fredoka One and the amount badges are read against Comic Neue
     (both SIL Open Font License, self-hosted). */
  const FONT = "'BB Comic', 'Comic Neue', 'Comic Sans MS', sans-serif";
  const NAME_FONT = "'BB Fredoka One', 'Fredoka One', 'BB Comic', sans-serif";
  const fontFor = text => (/^[0-9x]{1,2}$/.test(text) ? "700 {px}px " + FONT : "400 {px}px " + NAME_FONT);
  let fontReady = null;
  function loadFont(base) {
    if (!fontReady) {
      fontReady = (async () => {
        try {
          const f = new FontFace("BB Comic", "url(" + (base || "") + "fonts/comic-neue-latin-700.woff2)", { weight: "700" });
          const g = new FontFace("BB Fredoka One", "url(" + (base || "") + "fonts/fredoka-one-latin-400.woff2)", { weight: "400" });
          await Promise.all([f.load(), g.load()]);
          document.fonts.add(f);
          document.fonts.add(g);
        } catch (e) { /* falls back to a system font */ }
      })();
    }
    return fontReady;
  }

  /* ── sharing the page ───────────────────────────────────── */
  /* Work in short slices and let the page draw in between, so the loading animation stays smooth. */
  const now = () => performance.now();
  const post = (() => {
    if (typeof MessageChannel === "undefined") return f => setTimeout(f, 0);
    const ch = new MessageChannel(), q = [];
    ch.port1.onmessage = () => { const f = q.shift(); if (f) f(); };
    return f => { q.push(f); ch.port2.postMessage(0); };
  })();
  const SLICE = 8;
  let until = 0;
  const pause = () => new Promise(r => post(() => { until = now() + SLICE; r(); }));
  /* null while there's time left in this slice (no await needed) */
  const breathe = () => (now() < until ? null : pause());

  /* ── colour tests ───────────────────────────────────────── */
  const isFrame = (r, g, b) => {
    const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
    return mx >= 165 && (mx - mn) * 2 >= mx;
  };
  const isWhite = (r, g, b) => r > 150 && g > 150 && b > 150 && Math.max(r, g, b) - Math.min(r, g, b) < 70;
  const isDark = (r, g, b) => r < 70 && g < 70 && b < 70;

  /* Connected parts of a mask (4-neighbour), with their boxes. */
  function parts(test, px, W, x0, y0, w, h, keepLabels) {
    const lab = new Int32Array(w * h).fill(-1);
    const par = [];
    const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = ((y + y0) * W + x + x0) * 4;
        if (!test(px[o], px[o + 1], px[o + 2])) continue;
        const i = y * w + x;
        const l = x > 0 ? lab[i - 1] : -1, u = y > 0 ? lab[i - w] : -1;
        if (l < 0 && u < 0) { lab[i] = par.length; par.push(par.length); }
        else if (l >= 0 && u >= 0) {
          const a = find(l), b = find(u);
          lab[i] = a;
          if (a !== b) par[b] = a;
        } else lab[i] = l >= 0 ? l : u;
      }
    }
    const box = new Map();
    for (let i = 0; i < w * h; i++) {
      if (lab[i] < 0) continue;
      const r = find(lab[i]);
      lab[i] = r;
      const x = i % w, y = (i / w) | 0;
      let b = box.get(r);
      if (!b) { b = { id: r, x0: x, y0: y, x1: x, y1: y, n: 0 }; box.set(r, b); }
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      b.n++;
    }
    const out = [...box.values()].map(b => ({ id: b.id, x: b.x0 + x0, y: b.y0 + y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1, n: b.n }));
    if (keepLabels) out.lab = lab;
    return out;
  }

  async function partsOf(m, W, H) {
    const lab = new Int32Array(W * H).fill(-1), par = [];
    const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    for (let y = 0; y < H; y++) {
      if (now() >= until) await pause();
      for (let x = 0, i = y * W; x < W; x++, i++) {
        if (m[i] !== 1) continue;
        const l = x > 0 ? lab[i - 1] : -1, u = y > 0 ? lab[i - W] : -1;
        if (l < 0 && u < 0) { lab[i] = par.length; par.push(par.length); }
        else if (l >= 0 && u >= 0) { const a = find(l), b = find(u); lab[i] = a; if (a !== b) par[b] = a; }
        else lab[i] = l >= 0 ? l : u;
      }
    }
    const box = new Map();
    for (let y = 0; y < H; y++) {
      if (now() >= until) await pause();
      for (let x = 0, i = y * W; x < W; x++, i++) {
        if (lab[i] < 0) continue;
        const r = find(lab[i]);
        let b = box.get(r);
        if (!b) { b = [x, y, x, y, 0]; box.set(r, b); }
        if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; b[4]++;
      }
    }
    return [...box.values()].map(b => ({ x: b[0], y: b[1], w: b[2] - b[0] + 1, h: b[3] - b[1] + 1, n: b[4] }));
  }

  /* ── 1. tiles ───────────────────────────────────────────── */
  /* Frame pixels, then grown by one pixel so frames blurred by scaling or JPEG still close into rings. */
  const isFrameSoft = (r, g, b) => {
    const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
    if ((mx - mn) * 2.5 < mx) return false;
    return b >= r && b >= g ? mx >= 140 : mx >= 172;   // purple frames are darker than gold ones
  };
  /* The frames of a video (or a heavily squashed picture) can bleed into each other or break
     up, so few rings close: look again with the frames as they are, and in a video use the grid
     an earlier, clearer moment showed (the columns stay put, only the rows scroll). */
  async function findTiles(px, W, H, grid) {
    const n = r => r.tiles.filter(t => t.full).length;
    const tries = [];
    for (const mode of [0, 1]) {
      const r = await findTilesWith(px, W, H, mode);
      tries.push(r);
      if (n(r) >= 4 && (!grid || n(r) >= grid.xs.length * 2 || Math.abs(r.size - grid.size) <= grid.size * 0.07)) break;
    }
    /* small tiles: frames of other rarities than purple may be too dim for the colour test */
    const sz = (grid && grid.size) || Math.max(...tries.map(r => r.size));
    if (!(sz >= 110)) tries.push(await findTilesWith(px, W, H, 4));
    if (grid) {
      const g = await fromGrid(px, W, H, grid);
      /* tiles of another size than the video's own are something else (the side buttons) */
      const same = tries.filter(r => Math.abs(r.size - grid.size) <= grid.size * 0.07);
      if (g) same.push(g);
      return same.sort((x, y) => n(y) - n(x))[0] || { size: grid.size, tiles: [] };
    }
    return tries.sort((x, y) => n(y) - n(x))[0];
  }
  /* tiles where a known grid puts them: the columns as they were, the rows at the scroll
     position whose boxes have the most frame on their edges */
  async function fromGrid(px, W, H, G) {
    const { size, xs, step, top, bottom } = G;
    if (!(step > size) || bottom - top < size * 0.5) return null;
    const on = (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return 0;
      const o = ((y | 0) * W + (x | 0)) * 4;
      return isFrameSoft(px[o], px[o + 1], px[o + 2]) ? 1 : 0;
    };
    /* share of a box's edge where a frame line sits (any of 3 pixels) with the dark gap just
       outside it, looking only at the part inside the list */
    const gap = Math.max(3, Math.round((step - size) / 2));
    const edge = (x, y) => {
      let k = 0, n = 0;
      const y0 = Math.max(y, top), y1 = Math.min(y + size, bottom);
      if (y1 - y0 < size * 0.3) return 0;
      for (let v = y0 + 4; v < y1 - 4; v += 2) {
        n += 2;
        if ((on(x, v) || on(x + 1, v) || on(x + 2, v)) && !on(x - gap, v)) k++;
        if ((on(x + size - 1, v) || on(x + size - 2, v) || on(x + size - 3, v)) && !on(x + size - 1 + gap, v)) k++;
      }
      for (const [yy, out] of [[y, y - gap], [y + size - 3, y + size - 1 + gap]]) {
        if (yy < top || yy + 3 > bottom || out < top || out >= bottom) continue;
        for (let u = 4; u < size - 4; u += 2) { n++; if ((on(x + u, yy) || on(x + u, yy + 1) || on(x + u, yy + 2)) && !on(x + u, out)) k++; }
      }
      return n ? k / n : 0;
    };
    let best = -1, phase = 0;
    const all = [];
    for (let p = 0; p < step; p++) {
      let sc = 0, m = 0;
      for (let y = top - size + p - step * Math.ceil((top - size) / step); y < bottom; y += step) {
        if (y + size < top + size * 0.3 || y > bottom - size * 0.3) continue;
        for (const x of xs) { sc += edge(x, y); m++; }
      }
      const v = m ? sc / m : 0;
      all.push(v);
      if (v > best) { best = v; phase = p; }
      if (now() >= until) await pause();
    }
    /* only a clear answer: well above the other scroll positions */
    const med = all.slice().sort((a, b) => a - b)[all.length >> 1];
    if (best < 0.45 || best < med * 1.4) return null;
    const tiles = [];
    for (let y = top - size + phase - step * Math.ceil((top - size) / step); y < bottom; y += step) {
      const y0 = Math.max(y, top), y1 = Math.min(y + size, bottom), h = y1 - y0;
      if (h < size * 0.3) continue;
      for (const x of xs) {
        if (edge(x, y) < best * 0.4) continue;   // no frame there: an empty slot, or not a tile
        const full = y >= top - 3 && y + size <= bottom + 3;
        const t = { x, y: full ? y : y0, w: size, h: full ? size : h, full, grid: true };
        if (!full) { t.cutTop = y < top; t.vis = h / size; t.top = y0; t.y = y; t.h = size; }
        tiles.push(t);
      }
    }
    tiles.sort((a, b) => (Math.abs(a.y - b.y) > size * 0.3 ? a.y - b.y : a.x - b.x));
    return { size, tiles, fromGrid: true };
  }
  /* Small tiles (a 720p recording): the frames are thin lines of any rarity's colour (red,
     orange, green, blue, even grey) with a dark line on both sides. Mark those: a pixel brighter
     than both its sides, a pixel or two away, across or down. */
  async function ridges(px, W, H, m) {
    const V = new Uint8Array(W * H);
    for (let i = 0, o = 0; i < W * H; i++, o += 4) { const r = px[o], g = px[o + 1], b = px[o + 2]; V[i] = r > g ? (r > b ? r : b) : (g > b ? g : b); }
    for (let y = 2; y < H - 2; y++) {
      if (now() >= until) await pause();
      for (let x = 2, i = y * W + 2; x < W - 2; x++, i++) {
        const v = V[i];
        if (v < 90) continue;
        const lim = v * 0.55;
        const a = V[i - 1] < V[i - 2] ? V[i - 1] : V[i - 2], b = V[i + 1] < V[i + 2] ? V[i + 1] : V[i + 2];
        if (a < lim && b < lim) { m[i] = 1; continue; }
        const c = V[i - W] < V[i - 2 * W] ? V[i - W] : V[i - 2 * W], e = V[i + W] < V[i + 2 * W] ? V[i + W] : V[i + 2 * W];
        if (c < lim && e < lim) m[i] = 1;
      }
    }
  }
  async function findTilesWith(px, W, H, mode) {
    const m = new Uint8Array(W * H);
    if (mode === 4) await ridges(px, W, H, m);
    else {
      const test = mode === 3 ? isFrame : isFrameSoft;
      for (let y = 0; y < H; y++) {
        if (now() >= until) await pause();
        for (let i = y * W, e = i + W, o = i * 4; i < e; i++, o += 4) if (test(px[o], px[o + 1], px[o + 2])) m[i] = 1;
      }
    }
    /* video: the colour of a frame bleeds a pixel into the dark gap next to it, and these thin
       lines join the tiles of a row. Drop frame pixels that are only one pixel thick. */
    if (mode === 2) {
      const t = new Uint8Array(W * H);
      for (let y = 1; y < H - 1; y++) {
        if (now() >= until) await pause();
        for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) if (m[i] && (m[i - W] || m[i + W]) && (m[i - 1] || m[i + 1])) t[i] = 1;
      }
      m.set(t);
    }
    /* 0, 2, 4: grown by one pixel so frames blurred by scaling or JPEG still close into rings;
       1, 3: as they are, for frames that bled into their neighbours */
    let d = m;
    if (mode === 0 || mode === 2 || mode === 4) {
      d = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) {
        if (now() >= until) await pause();
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (m[i] || (x > 0 && m[i - 1]) || (x < W - 1 && m[i + 1]) || (y > 0 && m[i - W]) || (y < H - 1 && m[i + W])) d[i] = 1;
        }
      }
    }
    const min = Math.max(24, Math.min(W, H) * 0.05), max = Math.min(W, H) * 0.6;
    const all = await partsOf(d, W, H);
    const ps = all.filter(p => p.w >= min && p.w <= max && p.h >= p.w * 0.25 && p.h <= p.w * 1.12 && p.n < p.w * p.h * 0.55);
    /* share of a box's 3-pixel border that is frame */
    const ringBox = (x, y, w, h) => {
      let on = 0, n = 0;
      const add = (X, Y) => { if (X < 0 || Y < 0 || X >= W || Y >= H) return; n++; if (d[Y * W + X]) on++; };
      for (let k = 0; k < w; k += 2) for (let b = 0; b < 3; b++) { add(x + k, y + b); add(x + k, y + h - 1 - b); }
      for (let k = 0; k < h; k += 2) for (let b = 0; b < 3; b++) { add(x + b, y + k); add(x + w - 1 - b, y + k); }
      return n ? on / n : 0;
    };
    const sq = ps.filter(p => p.h >= p.w * 0.9 && p.n > p.w * 0.25);
    if (!sq.length) return { size: 0, tiles: [] };
    let best = null;
    for (const p of sq) {
      const same = sq.filter(q => Math.abs(q.w - p.w) <= p.w * 0.05);
      if (!best || same.length > best.length) best = same;
    }
    const size = best.map(p => p.w).sort((a, b) => a - b)[best.length >> 1];
    let tiles = ps.filter(p => Math.abs(p.w - size) <= size * 0.07).map(p => ({ x: p.x, y: p.y, w: p.w, h: p.h, full: p.h >= size * 0.93 }));
    /* the grid: columns and rows a whole number of steps apart */
    const full = tiles.filter(t => t.full);
    /* lines of tiles: cluster the positions; lines with one tile only (side buttons) don't set the step */
    const lines = vals => {
      const cl = [];
      for (const v of vals.slice().sort((a, b) => a - b)) {
        const c = cl.find(c => Math.abs(c.v - v) <= size * 0.06);
        if (c) { c.n++; c.s += v; c.v = c.s / c.n; } else cl.push({ v, n: 1, s: v });
      }
      const many = cl.filter(c => c.n >= 2);
      return many.length >= 2 ? many : cl;
    };
    const stepOf = vals => {
      const cl = lines(vals).map(c => c.v).sort((a, b) => a - b), d = [];
      for (let i = 1; i < cl.length; i++) { const g = cl[i] - cl[i - 1]; if (g >= size * 1.01 && g <= size * 1.5) d.push(g); }
      return d.length ? d.sort((a, b) => a - b)[d.length >> 1] : 0;
    };
    const fit = (vals, step) => {
      if (!step) return () => true;
      const anchor = lines(vals).sort((a, b) => b.n - a.n)[0].v;
      return v => { const k = (v - anchor) / step; return Math.abs(k - Math.round(k)) * step <= size * 0.06; };
    };
    const xs = full.map(t => t.x), ys = full.map(t => t.y);
    const okX = fit(xs, stepOf(xs)), okY = fit(ys, stepOf(ys));
    tiles = tiles.filter(t => okX(t.x) && (t.full ? okY(t.y) : true));
    /* columns with a single tile next to a busy grid are buttons, not tiles */
    const colN = x => full.filter(t => Math.abs(t.x - x) <= size * 0.06).length;
    const most = Math.max(...tiles.map(t => colN(t.x)));
    if (most >= 3) tiles = tiles.filter(t => colN(t.x) >= 2 || !t.full);
    /* a unit drawn in the frame's own colours (the blue Glass units) fills its ring in solid:
       still a tile when it sits on the grid, is the right size and its border is frame all round */
    for (const p of all) {
      if (Math.abs(p.w - size) > size * 0.07 || p.h < p.w * 0.25 || p.h > p.w * 1.12 || p.n < p.w * p.h * 0.55) continue;
      const full = p.h >= size * 0.93;
      if (!okX(p.x) || (full && !okY(p.y))) continue;
      if (tiles.some(t => Math.abs(t.x - p.x) < size * 0.3 && Math.abs(t.y - p.y) < size * 0.3)) continue;
      if (ringBox(p.x, p.y, p.w, p.h) >= 0.7) tiles.push({ x: p.x, y: p.y, w: p.w, h: p.h, full, dense: true });
    }
    /* fill holes in the grid: a tile whose frame was too blurry to close into a ring */
    const fx = tiles.filter(t => t.full);
    if (fx.length >= 4) {
      const sx = stepOf(fx.map(t => t.x)), sy = stepOf(fx.map(t => t.y));
      const cx = lines(fx.map(t => t.x)).map(c => c.v), cy = lines(fx.map(t => t.y)).map(c => c.v);
      const span = (cl, st) => { const a = Math.min(...cl), b = Math.max(...cl), out = []; if (!st) return cl; for (let v = a; v <= b + st * 0.5; v += st) out.push(Math.round(v)); return out; };
      const ring = (x, y) => {
        let on = 0, n = 0;
        const add = (X, Y) => { if (X < 0 || Y < 0 || X >= W || Y >= H) return; n++; if (d[Y * W + X]) on++; };
        for (let k = 0; k < size; k += 2) for (let b = 0; b < 3; b++) { add(x + k, y + b); add(x + k, y + size - 1 - b); add(x + b, y + k); add(x + size - 1 - b, y + k); }
        return n ? on / n : 0;
      };
      /* share of a box that is the purple unit background */
      const purple = (x, y) => {
        let on = 0, n = 0;
        const st = Math.max(2, Math.round(size / 24));
        for (let yy = y + size * 0.15; yy < y + size * 0.85; yy += st) for (let xx = x + size * 0.15; xx < x + size * 0.85; xx += st) {
          const o = ((yy | 0) * W + (xx | 0)) * 4, r = px[o], g = px[o + 1], b = px[o + 2];
          n++;
          if (b > 60 && b >= r && b > g * 1.5 && r > g * 1.1) on++;   // purple, not the blue buttons
        }
        return n ? on / n : 0;
      };
      /* share of a box's corners (inside the frame, around the round emblem) in the gift tiles' gold */
      const goldBg = (x, y) => {
        let on = 0, n = 0;
        const st = Math.max(1, Math.round(size / 48));
        for (const [cx0, cy0] of [[0.07, 0.07], [0.83, 0.07], [0.07, 0.83], [0.83, 0.83]]) {
          for (let a = 0; a < size * 0.1; a += st) for (let b = 0; b < size * 0.1; b += st) {
            const o = (((y + cy0 * size + b) | 0) * W + ((x + cx0 * size + a) | 0)) * 4, r = px[o], g = px[o + 1], bl = px[o + 2];
            n++;
            if (r > 90 && g > 70 && bl < r * 0.6 && g < r * 1.15) on++;
          }
        }
        return n ? on / n : 0;
      };
      /* the grid, plus one more column on each side: a column whose tiles all lost their
         ring (blurry or JPEG pictures) is still found when it shows a frame all round */
      const out1 = (cl, st) => (st ? [Math.round(Math.min(...cl) - st), Math.round(Math.max(...cl) + st)] : []);
      const gx = span(cx, sx), gy = span(cy, sy), ox = new Set(out1(cx, sx));
      const edgeAdd = [];
      for (const X of gx.concat([...ox])) for (const Y of gy) {
        if (X < 0 || Y < 0 || X + size > W || Y + size > H) continue;
        const edge = ox.has(X);
        /* pieces of a tile whose ring broke apart (read as a cut-off tile) in the middle of the
           grid: one whole tile instead when its frame goes all round */
        const near = tiles.filter(t => Math.abs(t.x - X) < size * 0.3 && t.y > Y - size * 0.3 && t.y < Y + size * 0.7);
        if (near.some(t => t.full)) continue;
        if (near.length) {
          if (edge || ring(X, Y) < 0.55) continue;
          tiles = tiles.filter(t => !near.includes(t));
          tiles.push({ x: X, y: Y, w: size, h: size, full: true, filled: true });
          continue;
        }
        if (edge) { if (ring(X, Y) >= 0.65 && (purple(X, Y) >= 0.25 || goldBg(X, Y) >= 0.5)) edgeAdd.push({ x: X, y: Y, w: size, h: size, full: true, filled: true }); continue; }
        /* a tile drawn with a dimmer frame (selected, hovered): a gap between two tiles of a row
           that is filled with the purple tile background */
        const row = tiles.filter(t => t.full && Math.abs(t.y - Y) < size * 0.3);
        const between = row.some(t => t.x < X) && row.some(t => t.x > X);
        if (ring(X, Y) >= 0.4 || (between && purple(X, Y) >= 0.25)) tiles.push({ x: X, y: Y, w: size, h: size, full: true, filled: true });
      }
      /* an extra column only counts with two tiles in it (side buttons stack up one by one) */
      for (const X of ox) {
        const add = edgeAdd.filter(t => t.x === X);
        if (add.length && add.length + tiles.filter(t => Math.abs(t.x - X) < size * 0.3).length >= 2) tiles.push(...add);
      }
    }
    for (const t of tiles) {
      if (t.full) continue;
      t.cutTop = !rowFrame(d, W, t.x, t.w, t.y + 2);
      t.vis = t.h / size;
      t.top = t.y;                       // first row of it that is on the screen
      t.bot = t.y + t.h;                 // and the last
      /* rebuild the whole tile box from what is visible */
      if (t.cutTop) t.y = t.y + t.h - size;
      t.h = size;
    }
    /* one tile found twice (the inner and outer line of a thick frame): keep one */
    const kept = [];
    for (const t of tiles.slice().sort((a, b) => (b.full ? 1 : 0) - (a.full ? 1 : 0) || b.h - a.h)) {
      if (!kept.some(k => Math.abs(k.x - t.x) < size * 0.3 && Math.abs(k.y - t.y) < size * 0.3)) kept.push(t);
    }
    tiles = kept;
    tiles.sort((a, b) => (Math.abs(a.y - b.y) > size * 0.3 ? a.y - b.y : a.x - b.x));
    return { size, tiles };
  }
  function rowFrame(m, W, x0, n, y) {
    let k = 0;
    for (let x = x0; x < x0 + n; x++) if (m[y * W + x]) k++;
    return k > n * 0.6;
  }

  /* ── 2. icon ────────────────────────────────────────────── */
  let REFS = null;
  async function loadRefs(url) {
    if (REFS) return REFS;
    const r = await fetch(url || "data/inv-refs.json");
    if (!r.ok) throw new Error("refs " + r.status);
    const j = await r.json();
    const bin = atob(j.px);
    const px = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) px[i] = bin.charCodeAt(i);
    REFS = { g: j.g, items: j.items, px, cache: new Map() };
    return REFS;
  }
  const INSET = 0.05;  // picture starts this far inside the frame box (share of tile size)

  /* which grid cells to compare: not the stars / badge (top), the LIMITED ribbon
     (top-right corner) or the name label (bottom) */
  function weights(g) {
    const w = new Float32Array(g * g);
    for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) {
      let v = 1;
      if (y < g * 0.25) v = 0;
      if (y >= g * 0.8) v = 0;
      if (x - y >= g * 0.5) v = 0;
      w[y * g + x] = v;
    }
    return w;
  }

  /* the reference icons laid over one background colour */
  function refsOn(bg) {
    const key = bg.map(v => v >> 3).join(",");
    let out = REFS.cache.get(key);
    if (out) return out;
    const { px } = REFS, n = px.length / 4;
    out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = 1 - px[i * 4 + 3] / 255;
      out[i * 3] = px[i * 4] + a * bg[0];
      out[i * 3 + 1] = px[i * 4 + 1] + a * bg[1];
      out[i * 3 + 2] = px[i * 4 + 2] + a * bg[2];
    }
    REFS.cache.set(key, out);
    return out;
  }

  /* summed-area table of one tile, so any rectangle's average is 4 lookups */
  function sat(px, W, H, t) {
    const x0 = Math.max(0, t.x), y0 = Math.max(0, t.y);
    const x1 = Math.min(W, t.x + t.w), y1 = Math.min(H, t.y + t.h);
    const w = x1 - x0, h = y1 - y0, s = new Float64Array((w + 1) * (h + 1) * 3);
    for (let y = 0; y < h; y++) {
      let r = 0, g = 0, b = 0;
      for (let x = 0; x < w; x++) {
        const o = ((y + y0) * W + x + x0) * 4;
        r += px[o]; g += px[o + 1]; b += px[o + 2];
        const i = ((y + 1) * (w + 1) + x + 1) * 3, j = (y * (w + 1) + x + 1) * 3;
        s[i] = s[j] + r; s[i + 1] = s[j + 1] + g; s[i + 2] = s[j + 2] + b;
      }
    }
    return { s, x0, y0, w, h };
  }
  function feat(T, x, y, size, g) {
    const f = new Float32Array(g * g * 3), cw = size / g, W1 = T.w + 1;
    for (let cy = 0; cy < g; cy++) {
      const ya = clamp(Math.round(y + cy * cw) - T.y0, 0, T.h), yb = clamp(Math.round(y + (cy + 1) * cw) - T.y0, 0, T.h);
      for (let cx = 0; cx < g; cx++) {
        const xa = clamp(Math.round(x + cx * cw) - T.x0, 0, T.w), xb = clamp(Math.round(x + (cx + 1) * cw) - T.x0, 0, T.w);
        const n = Math.max(1, (xb - xa) * (yb - ya)), o = (cy * g + cx) * 3;
        for (let c = 0; c < 3; c++) {
          f[o + c] = (T.s[(yb * W1 + xb) * 3 + c] - T.s[(ya * W1 + xb) * 3 + c] - T.s[(yb * W1 + xa) * 3 + c] + T.s[(ya * W1 + xa) * 3 + c]) / n;
        }
      }
    }
    return f;
  }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  /* the tile's flat background colour: the most common colour in its picture area */
  function background(px, W, x, y, size, gold) {
    const bins = new Map();
    const step = Math.max(1, Math.round(size / 60));
    for (let yy = Math.round(y + size * 0.25); yy < y + size * 0.8; yy += step) {
      for (let xx = Math.round(x); xx < x + size; xx += step) {
        const o = (yy * W + xx) * 4;
        const k = (px[o] >> 4) << 8 | (px[o + 1] >> 4) << 4 | (px[o + 2] >> 4);
        let b = bins.get(k);
        if (!b) { b = [0, 0, 0, 0]; bins.set(k, b); }
        b[0] += px[o]; b[1] += px[o + 1]; b[2] += px[o + 2]; b[3]++;
      }
    }
    const list = [...bins.values()].sort((a, b) => b[3] - a[3]);
    /* the background has the frame's hue: gold has almost no blue, purple has the most blue */
    const fits = c => (gold == null ? true : gold ? c[2] < c[0] * 0.45 && c[1] > c[2] : c[2] >= c[0] && c[2] > c[1] * 1.5);
    const top = list.find(c => fits([c[0] / c[3], c[1] / c[3], c[2] / c[3]])) || list[0];
    return [top[0] / top[3], top[1] / top[3], top[2] / top[3]];
  }

  function iconDist(f, ref, i, wts, g) {
    const n = g * g;
    let d = 0, ws = 0;
    for (let c = 0; c < n; c++) {
      const w = wts[c];
      if (!w) continue;
      const o = c * 3, r = (i * n + c) * 3;
      const a = f[o] - ref[r], b = f[o + 1] - ref[r + 1], e = f[o + 2] - ref[r + 2];
      d += w * (a * a + b * b + e * e);
      ws += w;
    }
    return Math.sqrt(d / ws / 3);
  }

  /* icon distance to every reference, plus a finer look (small shifts) for a few names */
  function iconPrep(px, W, H, t) {
    const { g } = REFS;
    const k = t.w * INSET, size = t.w - 2 * k;
    const x = t.x + k, y = t.y + k;
    const T = sat(px, W, H, { x: t.x - 2, y: t.y - 2, w: t.w + 4, h: t.h + 4 });
    /* the frame's colour says gift (gold) or unit (purple) */
    let fr = 0, fg = 0, fb = 0, fn = 0;
    const frameAt = (xx, yy) => {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) return;
      const o = (yy * W + xx) * 4;
      if (isFrame(px[o], px[o + 1], px[o + 2])) { fr += px[o]; fg += px[o + 1]; fb += px[o + 2]; fn++; }
    };
    /* a tile cut off at the top has its gold star row where the frame would be: use the sides */
    if (!t.cutTop && t.full) for (let xx = Math.round(t.x + t.w * 0.2); xx < t.x + t.w * 0.8; xx++) for (const yy of [t.y, t.y + 1, t.y + 2]) frameAt(xx, yy);
    if (!fn) for (let yy = Math.round(t.y + t.h * 0.3); yy < t.y + t.h * 0.9; yy++) for (const xx of [t.x, t.x + 1, t.x + 2, t.x + t.w - 3, t.x + t.w - 2, t.x + t.w - 1]) frameAt(xx, yy);
    /* gifts are yellow gold; the orange-brown and red frames are units of other rarities */
    const gold = fn > 0 && fb < fr * 0.5 && fg > fr * 0.84;
    const purple = fn > 0 && fb >= fr && fb > fg * 1.3;
    const bg = background(px, W, x, y, size, gold ? true : purple ? false : null);
    const ref = refsOn(bg), wts = weights(g);
    /* an equipped unit has a big pure-green tick over its picture: leave those cells out */
    const gc = new Float32Array(g * g), cw = size / g;
    let green = 0, all = 0;
    const st = Math.max(1, Math.round(size / 96)), nx = Math.ceil(size / st);
    const gm = new Uint8Array(nx * nx);
    for (let yy = 0, j = 0; yy < size; yy += st, j++) {
      const Y = Math.round(y + yy);
      if (Y < 0 || Y >= H) continue;
      for (let xx = 0, i = 0; xx < size; xx += st, i++) {
        const X = Math.round(x + xx), o = (Y * W + X) * 4;
        all++;
        if (px[o] < 25 && px[o + 2] < 25 && px[o + 1] > 110) { green++; gm[j * nx + i] = 1; gc[Math.min(g - 1, (yy / cw) | 0) * g + Math.min(g - 1, (xx / cw) | 0)]++; }
      }
    }
    /* the tick is one solid patch; a green plant (Holly, a leafy bulb) is many small ones */
    let biggest = 0;
    if (green > all * 0.04) {
      const stack = [];
      for (let k = 0; k < gm.length; k++) {
        if (gm[k] !== 1) continue;
        let n = 0;
        gm[k] = 2; stack.push(k);
        while (stack.length) {
          const q = stack.pop(), qx = q % nx;
          n++;
          for (const r of [q - nx, q + nx, qx > 0 ? q - 1 : -1, qx < nx - 1 ? q + 1 : -1]) if (r >= 0 && r < gm.length && gm[r] === 1) { gm[r] = 2; stack.push(r); }
        }
        if (n > biggest) biggest = n;
      }
    }
    const equipped = green > all * 0.04 && biggest >= green * 0.85 && biggest >= all * 0.06;
    /* a tile whose picture hasn't loaded yet (the game draws them as you scroll): the middle is
       all background. Only the label can tell what it is. */
    let flat = 0, fn2 = 0;
    for (let yy = size * 0.3; yy < size * 0.75; yy += st * 2) {
      const Y = Math.round(y + yy);
      if (Y < 0 || Y >= H) continue;
      for (let xx = size * 0.15; xx < size * 0.85; xx += st * 2) {
        const o = (Y * W + Math.round(x + xx)) * 4;
        fn2++;
        if (Math.abs(px[o] - bg[0]) + Math.abs(px[o + 1] - bg[1]) + Math.abs(px[o + 2] - bg[2]) < 40) flat++;
      }
    }
    const blank = fn2 > 0 && flat > fn2 * 0.93;
    if (equipped) {
      const per = all / (g * g);
      for (let i = 0; i < g * g; i++) if (gc[i] > per * 0.2) wts[i] = 0;
    }
    const step = Math.max(1, size * 0.012);
    const fs = [];
    for (const dk of [0, -1, 1]) for (const dx of [0, -1, 1]) for (const dy of [0, -1, 1]) fs.push(feat(T, x + dx * step - dk * step, y + dy * step - dk * step, size + 2 * dk * step, g));
    return { bg, ref, wts, fs, equipped, gold, blank };
  }
  function iconCoarse(P) {
    const { items, g } = REFS, by = new Map();
    for (let i = 0; i < items.length; i++) {
      const d = iconDist(P.fs[0], P.ref, i, P.wts, g), n = items[i].n, o = by.get(n);
      if (!o || d < o.d) by.set(n, { i, name: n, kind: items[i].k, label: items[i].l || n, d });
    }
    return by;
  }
  function iconFine(P, name) {
    const { items, g } = REFS;
    let d = Infinity;
    for (let i = 0; i < items.length; i++) {
      if (items[i].n !== name) continue;
      for (const f of P.fs) d = Math.min(d, iconDist(f, P.ref, i, P.wts, g));
    }
    return d;
  }

  /* ── 3. name label ──────────────────────────────────────── */
  /* white letters with a dark outline: keep white bits whose edge is mostly dark */
  function textMask(px, W, H, x, y, w, h, test) {
    x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
    w = Math.min(Math.round(w), W - x); h = Math.min(Math.round(h), H - y);
    const ps = parts(test || isWhite, px, W, x, y, w, h, true);
    const lab = ps.lab, keep = new Set();
    for (const p of ps) {
      if (p.n < 3) continue;
      let edge = 0, dark = 0;
      const lx = p.x - x, ly = p.y - y;
      for (let yy = ly - 1; yy <= ly + p.h; yy++) {
        for (let xx = lx - 1; xx <= lx + p.w; xx++) {
          const inR = yy >= 0 && xx >= 0 && yy < h && xx < w;
          if (inR && lab[yy * w + xx] === p.id) continue;
          const nb = (a, b) => a >= 0 && b >= 0 && a < h && b < w && lab[a * w + b] === p.id;
          if (!(nb(yy, xx + 1) || nb(yy, xx - 1) || nb(yy + 1, xx) || nb(yy - 1, xx))) continue;
          const X = xx + x, Y = yy + y;
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          edge++;
          const o = (Y * W + X) * 4;
          if (px[o] + px[o + 1] + px[o + 2] < 360) dark++;
        }
      }
      if (edge && dark / edge > 0.55) keep.add(p.id);
    }
    const m = new Uint8Array(w * h);
    for (let i = 0; i < m.length; i++) if (keep.has(lab[i])) m[i] = 1;
    return { m, x, y, w, h, parts: ps.filter(p => keep.has(p.id)) };
  }
  /* how white a pixel is, 0..1 (soft, so thin anti-aliased strokes still count) */
  const white = (px, o) => {
    const r = px[o], g = px[o + 1], b = px[o + 2];
    const mn = r < g ? (r < b ? r : b) : (g < b ? g : b), mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    if (mx - mn > 80) return 0;
    const v = (mn - 80) / 120;
    return v < 0 ? 0 : v > 1 ? 1 : v;
  };
  /* a box of the screenshot as a GW x GH grid of whiteness */
  function softGrid(px, W, b, GW, GH) {
    const out = new Float32Array(GW * GH);
    for (let gy = 0; gy < GH; gy++) {
      const ya = b.y + Math.floor(gy * b.h / GH), yb = Math.max(ya + 1, b.y + Math.floor((gy + 1) * b.h / GH));
      for (let gx = 0; gx < GW; gx++) {
        const xa = b.x + Math.floor(gx * b.w / GW), xb = Math.max(xa + 1, b.x + Math.floor((gx + 1) * b.w / GW));
        let s = 0, n = 0;
        for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) { s += white(px, (y * W + x) * 4); n++; }
        out[gy * GW + gx] = s / n;
      }
    }
    return out;
  }
  /* the same for a float map (rendered text) */
  function mapGrid(m, mw, b, GW, GH) {
    const out = new Float32Array(GW * GH);
    for (let gy = 0; gy < GH; gy++) {
      const ya = b.y + Math.floor(gy * b.h / GH), yb = Math.max(ya + 1, b.y + Math.floor((gy + 1) * b.h / GH));
      for (let gx = 0; gx < GW; gx++) {
        const xa = b.x + Math.floor(gx * b.w / GW), xb = Math.max(xa + 1, b.x + Math.floor((gx + 1) * b.w / GW));
        let s = 0, n = 0;
        for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) { s += m[y * mw + x]; n++; }
        out[gy * GW + gx] = s / n;
      }
    }
    return out;
  }
  const ncc = (a, b) => {
    let ma = 0, mb = 0;
    for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
    ma /= a.length; mb /= b.length;
    let s = 0, sa = 0, sb = 0;
    for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; s += x * y; sa += x * x; sb += y * y; }
    return sa && sb ? s / Math.sqrt(sa * sb) : 0;
  };

  /* text written in the game's font, as a float map with its ink box */
  let CTX = null;
  const RENDER = new Map();
  function rendered(text, keep) {
    let R = RENDER.get(text);
    if (R !== undefined && (!keep || !R || R.m)) return R;
    if (!CTX) { const c = document.createElement("canvas"); c.width = 1400; c.height = 90; CTX = c.getContext("2d", { willReadFrequently: true }); }
    const c = CTX, PX = 44;
    c.font = fontFor(text).replace("{px}", PX);
    const tw = Math.min(1390, Math.ceil(c.measureText(text).width) + 6);
    c.clearRect(0, 0, tw, 90);
    c.fillStyle = "#fff";
    c.textBaseline = "alphabetic";
    c.fillText(text, 3, 62);
    const d = c.getImageData(0, 0, tw, 90).data, m = new Float32Array(tw * 90);
    let x0 = tw, y0 = 90, x1 = -1, y1 = -1;
    for (let i = 0; i < m.length; i++) {
      const a = d[i * 4 + 3] / 255;
      m[i] = a * d[i * 4] / 255;
      if (a > 0.3) { const x = i % tw, y = (i / tw) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) R = null;
    else {
      /* same rule as the screenshot side: the rows where most of the letters are */
      const row = new Float32Array(90);
      for (let y = y0; y <= y1; y++) { let c = 0; for (let x = x0; x <= x1; x++) c += m[y * tw + x] > 0.5 ? 1 : 0; row[y] = c; }
      const mx = Math.max(...row), lim = Math.max(2, mx * 0.25);
      let a = y0, b = y1;
      while (a < b && row[a] < lim) a++;
      while (b > a && row[b] < lim) b--;
      R = { w: tw, b: { x: x0, y: a, w: x1 - x0 + 1, h: b - a + 1 }, full: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
      /* Names are always compared as GH rows: keep each row's running column sums (small and fast)
         instead of the whole picture. Short texts (digits) keep the picture too. */
      const B = R.b, bw = B.w, band = new Float32Array(GH * (bw + 1)), bn = new Int32Array(GH);
      for (let gy = 0; gy < GH; gy++) {
        const ya = B.y + Math.floor(gy * B.h / GH), yb = Math.max(ya + 1, B.y + Math.floor((gy + 1) * B.h / GH));
        bn[gy] = yb - ya;
        const o = gy * (bw + 1);
        let run = 0;
        for (let x = 0; x < bw; x++) {
          let c = 0;
          for (let y = ya; y < yb; y++) c += m[y * tw + B.x + x];
          run += c;
          band[o + x + 1] = run;
        }
      }
      R.band = band; R.bn = bn;
      if (keep || text.length <= 2) R.m = m;
    }
    RENDER.set(text, R);
    return R;
  }
  /* the same grid as mapGrid(R.m, R.w, R.b, GW, GH), from the row sums */
  function textGrid(R, GW) {
    const out = new Float32Array(GW * GH), bw = R.b.w, { band, bn } = R;
    for (let gy = 0; gy < GH; gy++) {
      const o = gy * (bw + 1), rows = bn[gy];
      for (let gx = 0; gx < GW; gx++) {
        const xa = Math.floor(gx * bw / GW), xb = Math.max(xa + 1, Math.floor((gx + 1) * bw / GW));
        out[gy * GW + gx] = (band[o + xb] - band[o + xa]) / (rows * (xb - xa));
      }
    }
    return out;
  }
  /* every name in the game's font, a few at a time while the page is idle, so reading starts fast */
  let warming = null;
  function warm() {
    if (warming) return warming;
    warming = (async () => {
      const texts = new Set();
      for (const it of REFS.items) {
        const l = it.l || it.n, w = l.split(" ");
        texts.add(l);
        for (let k = 1; k < w.length; k++) { texts.add(w.slice(0, k).join(" ")); texts.add(w.slice(k).join(" ")); }
      }
      let end = now() + 5;
      for (const t of texts) {
        rendered(t);
        if (now() >= end) { await new Promise(r => setTimeout(r, 0)); end = now() + 5; }
      }
    })();
    return warming;
  }

  /* The name label: one or two centred lines of white letters with a dark outline at the
     bottom of the tile, each turned into a whiteness grid. */
  const GH = 8;
  function readLabel(px, W, H, t) {
    const x0 = Math.round(t.x + t.w * 0.03), x1 = Math.round(t.x + t.w * 0.97);
    const y0 = Math.round(t.y + t.h * 0.64), y1 = Math.min(H, Math.round(t.y + t.h * 0.985));
    const w = x1 - x0, h = y1 - y0;
    if (w < 8 || h < 4) return null;
    /* letter strokes: thin runs of white with dark on both sides, across or down */
    const wh = new Float32Array(w * h), dk = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = ((y + y0) * W + x + x0) * 4, i = y * w + x;
      wh[i] = white(px, o);
      dk[i] = px[o] + px[o + 1] + px[o + 2] < 240 ? 1 : 0;
    }
    const maxRun = Math.max(3, Math.round(t.w * 0.045)), reach = Math.max(1, Math.round(t.w / 70));
    const S = new Float32Array(w * h);
    const mark = (get, len, n, put) => {
      let s = -1;
      for (let i = 0; i <= n; i++) {
        const on = i < n && get(i) > 0.45;
        if (on) { if (s < 0) s = i; continue; }
        if (s < 0) continue;
        const e = i, L = e - s;
        if (L <= maxRun) {
          let dl = false, dr = false;
          for (let k = 1; k <= reach + 1; k++) { if (s - k >= 0 && len(s - k)) dl = true; if (e - 1 + k < n && len(e - 1 + k)) dr = true; }
          if (dl && dr) for (let k = s; k < e; k++) put(k);
        }
        s = -1;
      }
    };
    for (let y = 0; y < h; y++) mark(x => wh[y * w + x], x => dk[y * w + x], w, x => { S[y * w + x] = wh[y * w + x]; });
    /* across strokes (tops of letters) are never longer than a letter is wide */
    const hrun = new Uint16Array(w * h), maxH = Math.max(4, Math.round(t.w * 0.07));
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let x = 0; x <= w; x++) {
        if (x < w && wh[y * w + x] > 0.45) continue;
        for (let k = s; k < x; k++) hrun[y * w + k] = x - s;
        s = x + 1;
      }
    }
    for (let x = 0; x < w; x++) mark(y => wh[y * w + x], y => dk[y * w + x], h, y => { if (hrun[y * w + x] <= maxH) S[y * w + x] = wh[y * w + x]; });
    /* the block of text rows around where the label sits (about 85% down the tile) */
    const cx = (t.x + t.w / 2) - x0;
    const row = new Float32Array(h);
    const span = Math.round(w * 0.45);
    for (let y = 0; y < h; y++) { let c = 0; for (let x = Math.max(0, Math.round(cx - span)); x < Math.min(w, Math.round(cx + span)); x++) c += S[y * w + x] > 0.45 ? 1 : 0; row[y] = c; }
    const rmax = Math.max(...row);
    if (rmax < 3) return null;
    const busy = y => y >= 0 && y < h && row[y] >= Math.max(2, rmax * 0.2);
    let c0 = Math.round(t.y + t.h * 0.85) - y0, best = -1;
    /* where the label's middle may be: the bottom quarter of the tile (the window starts higher
       only so a first line above it can be joined) */
    const hc = Math.round(t.h * 0.275);
    for (let y = Math.max(0, c0 - Math.round(hc * 0.3)); y < Math.min(h, c0 + Math.round(hc * 0.3)); y++) if (best < 0 || row[y] - Math.abs(y - c0) * 0.3 > row[best] - Math.abs(best - c0) * 0.3) best = y;
    if (best < 0 || !busy(best)) return null;
    let top = best, bot = best;
    while (busy(top - 1) || (busy(top - 2) && top - 2 >= 0)) top -= busy(top - 1) ? 1 : 2;
    while (busy(bot + 1) || (busy(bot + 2) && bot + 2 < h)) bot += busy(bot + 1) ? 1 : 2;
    /* a long name wraps onto two lines, sometimes so close together that they read as two
       blocks: take a block of about the same height just above as the first line */
    {
      const E1 = bot - top + 1, lineRows = y => y >= 0 && y < h && row[y] >= Math.max(2, rmax * 0.15);
      let y = top - 1, gap = 0;
      while (y >= 0 && !lineRows(y) && gap <= Math.max(2, E1 * 0.6)) { y--; gap++; }
      if (y >= 0 && lineRows(y) && gap >= 1) {
        let a = y;
        while (a - 1 >= 0 && (lineRows(a - 1) || lineRows(a - 2))) a--;
        const E2 = y - a + 1;
        if (E2 >= E1 * 0.6 && E2 <= E1 * 1.6) top = a;
      }
      /* and the second line just below */
      if (top === bot - E1 + 1) {
        let z = bot + 1, gz = 0;
        while (z < h && !lineRows(z) && gz <= Math.max(2, E1 * 0.6)) { z++; gz++; }
        if (z < h && lineRows(z) && gz >= 1) {
          let b2 = z;
          while (b2 + 1 < h && (lineRows(b2 + 1) || lineRows(b2 + 2))) b2++;
          const E2 = b2 - z + 1;
          if (E2 >= E1 * 0.6 && E2 <= E1 * 1.6) bot = b2;
        }
      }
    }
    const E = bot - top + 1;
    if (E < 3) return null;
    /* one line or two: two lines leave a thin, nearly empty row in the middle */
    const sm = y => (row[Math.max(top, y - 1)] + 2 * row[y] + row[Math.min(bot, y + 1)]) / 4;
    let cut = -1, cv = Infinity;
    for (let y = top + Math.round(E * 0.3); y <= top + Math.round(E * 0.7); y++) if (sm(y) < cv) { cv = sm(y); cut = y; }
    let m1 = 0, m2 = 0;
    for (let y = top; y <= bot; y++) { if (y < cut) m1 += row[y]; else if (y > cut) m2 += row[y]; }
    const two = cut > 0 && E >= t.h * 0.1 && cv <= rmax * 0.4 && m1 > (m1 + m2) * 0.25 && m2 > (m1 + m2) * 0.25;
    const good = two ? [[top, cut], [cut + 1, bot + 1]] : [[top, bot + 1]];
    const lines = [];
    for (const [a0, b0] of good) {
      /* the line's main rows (same rule as the rendered names) */
      let a = a0, b = b0;
      const lm = Math.max(...row.slice(a0, b0));
      while (a < b - 1 && row[a] < Math.max(2, lm * 0.25)) a++;
      while (b - 1 > a && row[b - 1] < Math.max(2, lm * 0.25)) b--;
      const col = new Float32Array(w);
      for (let x = 0; x < w; x++) { let c = 0; for (let y = a; y < b; y++) c += S[y * w + x] > 0.45 ? 1 : 0; col[x] = c; }
      const gap = Math.max(3, Math.round((b - a) * 1.6));
      const walk = dir => {
        let x = Math.round(cx), last = x, miss = 0;
        while (x >= 0 && x < w) {
          if (col[x] > 0) { last = x; miss = 0; } else if (++miss > gap) break;
          x += dir;
        }
        return last;
      };
      let L = walk(-1), R = walk(1);
      /* the label is centred, so both sides should reach about as far */
      const dl = cx - L, dr = R - cx;
      if (Math.abs(dl - dr) > (b - a) * 1.2) { const hw = Math.min(dl, dr) + (b - a) * 0.4; L = Math.round(cx - hw); R = Math.round(cx + hw); }
      L = Math.max(0, L); R = Math.min(w - 1, R);
      const box = { x: L, y: a, w: R - L + 1, h: b - a };
      if (box.w < 4 || box.h < 2) continue;
      const GW = Math.max(6, Math.min(96, Math.round(GH * box.w / box.h)));
      lines.push({ box: { x: box.x + x0, y: box.y + y0, w: box.w, h: box.h }, asp: box.w / box.h, GW, g: mapGrid(S, w, box, GW, GH) });
    }
    if (!lines.length) return null;
    /* the whole block of text, for names written on two lines too close together to split */
    const bx0 = Math.min(...lines.map(l => l.box.x)), bx1 = Math.max(...lines.map(l => l.box.x + l.box.w));
    return { lines, block: { x: bx0, y: top + y0, w: bx1 - bx0, h: bot - top + 1 } };
  }
  function lineScore(line, text) {
    const R = rendered(text);
    if (!R) return -1;
    const asp = R.b.w / R.b.h;
    const g = textGrid(R, line.GW);
    return ncc(line.g, g) - 0.9 * Math.abs(Math.log(line.asp / asp));
  }
  /* how well the label reads as this name, about -1..1 */
  function textScore(lab, text) {
    if (!lab) return null;
    const ls = lab.lines;
    if (ls.length === 1) return lineScore(ls[0], text);
    const words = text.split(" ");
    if (words.length < 2) return lineScore(ls[1], text) - 0.5;
    let best = -2;
    for (let i = 1; i < words.length; i++) {
      const s = (lineScore(ls[0], words.slice(0, i).join(" ")) + lineScore(ls[1], words.slice(i).join(" "))) / 2;
      if (s > best) best = s;
    }
    return best;
  }

  /* A closer look for the few best names: the name drawn in the game's font, white with a dark
     outline, at the label's own size, slid over the screenshot a pixel or two each way. Both the
     letters and their outline must line up, so busy art behind the label matters much less. */
  let FCTX = null;
  const TMPL = new Map();
  function template(text, size) {
    const key = text + "|" + size;
    let T = TMPL.get(key);
    if (T !== undefined) return T;
    if (TMPL.size > 4000) TMPL.clear();
    if (!FCTX) { const c = document.createElement("canvas"); c.width = 600; c.height = 120; FCTX = c.getContext("2d", { willReadFrequently: true }); }
    const c = FCTX, ow = Math.max(1.5, size * 0.18);
    c.font = fontFor(text).replace("{px}", size);
    const tw = Math.min(598, Math.ceil(c.measureText(text).width + ow * 2 + 4)), th = Math.min(118, Math.ceil(size * 1.6 + ow * 2));
    c.clearRect(0, 0, tw, th);
    c.lineJoin = "round"; c.textBaseline = "alphabetic";
    const by = Math.round(size * 1.15 + ow);
    c.lineWidth = ow * 2; c.strokeStyle = "#f00"; c.strokeText(text, ow + 2, by);
    c.fillStyle = "#0f0"; c.fillText(text, ow + 2, by);
    const d = c.getImageData(0, 0, tw, th).data, v = new Int8Array(tw * th);
    let x0 = tw, x1 = -1, rows = new Float32Array(th);
    for (let i = 0; i < tw * th; i++) {
      const g = d[i * 4 + 1], r = d[i * 4], a = d[i * 4 + 3];
      if (a < 90) continue;
      v[i] = g > r ? 1 : -1;
      if (g > r) { const x = i % tw; if (x < x0) x0 = x; if (x > x1) x1 = x; rows[(i / tw) | 0]++; }
    }
    if (x1 < 0) { TMPL.set(key, null); return null; }
    /* main rows of the letters, the same rule readLabel uses for its box */
    const mx = Math.max(...rows), lim = Math.max(2, mx * 0.25);
    let a = 0, b = th - 1;
    while (a < b && rows[a] < lim) a++;
    while (b > a && rows[b] < lim) b--;
    T = { v, w: tw, h: th, ink: { x: x0, w: x1 - x0 + 1 }, main: { y: a, h: b - a + 1 } };
    TMPL.set(key, T);
    return T;
  }
  /* screenshot side: +1 white letter, -1 dark outline, by pixel */
  function signMap(px, W, H, x0, y0, w, h) {
    const m = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const Y = y + y0;
      if (Y < 0 || Y >= H) continue;
      for (let x = 0; x < w; x++) {
        const X = x + x0;
        if (X < 0 || X >= W) continue;
        const o = (Y * W + X) * 4, r = px[o], g = px[o + 1], b = px[o + 2];
        const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
        m[y * w + x] = white(px, o) - (mx < 60 ? 1 : mx < 110 ? (110 - mx) / 50 : 0);
      }
    }
    return m;
  }
  /* the name written on two centred lines, as the game wraps a long name */
  function template2(a, b, size) {
    const key = a + "\n" + b + "|" + size;
    let T = TMPL.get(key);
    if (T !== undefined) return T;
    if (!FCTX) { const c = document.createElement("canvas"); c.width = 600; c.height = 120; FCTX = c.getContext("2d", { willReadFrequently: true }); }
    const c = FCTX, ow = Math.max(1.5, size * 0.18), font = fontFor(a).replace("{px}", size);
    c.font = font;
    const tw = Math.min(598, Math.ceil(Math.max(c.measureText(a).width, c.measureText(b).width) + ow * 2 + 6));
    const gap = size * 0.92, th = Math.min(118, Math.ceil(size * 1.3 + gap + ow * 2 + 4));
    c.clearRect(0, 0, tw, th);
    c.lineJoin = "round"; c.textBaseline = "alphabetic"; c.textAlign = "center";
    const y1 = Math.round(size * 0.95 + ow + 1), y2 = Math.round(y1 + gap);
    c.lineWidth = ow * 2; c.strokeStyle = "#f00"; c.strokeText(a, tw / 2, y1); c.strokeText(b, tw / 2, y2);
    c.fillStyle = "#0f0"; c.fillText(a, tw / 2, y1); c.fillText(b, tw / 2, y2);
    c.textAlign = "start";
    const d = c.getImageData(0, 0, tw, th).data, v = new Int8Array(tw * th);
    let x0 = tw, x1 = -1, ya = th, yb = -1;
    for (let i = 0; i < tw * th; i++) {
      const g = d[i * 4 + 1], r = d[i * 4], al = d[i * 4 + 3];
      if (al < 90) continue;
      v[i] = g > r ? 1 : -1;
      if (g > r) { const x = i % tw, y = (i / tw) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < ya) ya = y; if (y > yb) yb = y; }
    }
    T = x1 < 0 ? null : { v, w: tw, h: th, ink: { x: x0, w: x1 - x0 + 1 }, main: { y: ya, h: yb - ya + 1 } };
    TMPL.set(key, T);
    return T;
  }
  /* best correlation of a template over the screenshot, its ink box laid on ``box`` */
  function slide(ctx, T, box, reach) {
    const { px, W, H } = ctx;
    const pad = Math.ceil(Math.max(T.main.y, T.h - T.main.y - T.main.h, 4)) + reach + 2;
    const bx = box.x - T.ink.x - pad, by = box.y - T.main.y - pad, bw = T.w + 2 * pad, bh = T.h + 2 * pad;
    const key = bx + "," + by + "," + bw + "," + bh;
    if (!ctx.signs) ctx.signs = new Map();
    let M = ctx.signs.get(key);
    if (!M) { M = signMap(px, W, H, bx, by, bw, bh); if (ctx.signs.size > 64) ctx.signs.clear(); ctx.signs.set(key, M); }
    const ox = pad + Math.round((box.w - T.ink.w) / 2), oy = pad + Math.round((box.h - T.main.h) / 2);
    let best = -1;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, n = 0;
      for (let y = 0; y < T.h; y++) {
        const my = y + oy + dy;
        if (my < 0 || my >= bh) continue;
        const ro = y * T.w, mo = my * bw;
        for (let x = 0; x < T.w; x++) {
          const t = T.v[ro + x];
          if (!t) continue;
          const mx = x + ox + dx;
          if (mx < 0 || mx >= bw) continue;
          const m = M[mo + mx];
          sx += t; sy += m; sxx += t * t; syy += m * m; sxy += t * m; n++;
        }
      }
      if (n < 20) continue;
      const cov = sxy - sx * sy / n, vx = sxx - sx * sx / n, vy = syy - sy * sy / n;
      const r = vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : 0;
      if (r > best) best = r;
    }
    return best;
  }
  /* a name of two or more words written on two lines, over the whole text block */
  function fineBlock(ctx, text, quick) {
    const B = ctx.lab && ctx.lab.block, words = text.split(" ");
    if (!B || words.length < 2 || B.h < 6) return -2;
    let best = -2;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
      const T44 = template2(a, b, 44);
      if (!T44) continue;
      const size0 = 44 * B.h / T44.main.h;
      if (!(size0 > 4 && size0 < 80)) continue;
      for (const k of quick ? [1] : [0.94, 1, 1.06]) {
        const T = template2(a, b, Math.round(size0 * k * 2) / 2);
        if (!T) continue;
        /* as wide as the block too, or it isn't this split */
        const wrong = Math.abs(Math.log(T.ink.w / B.w));
        const v = slide(ctx, T, B, quick ? 1 : 2) - 1.2 * wrong;
        if (v > best) best = v;
      }
    }
    return best;
  }
  function fineLine(ctx, line, text, quick) {
    const R = rendered(text);
    if (!R) return -1;
    /* the size that makes the name as wide as the label */
    const size0 = 44 * line.box.w / R.full.w;
    if (!(size0 > 4 && size0 < 80)) return -1;
    const { px, W, H } = ctx;
    const pad = Math.ceil(size0 * 0.6) + 4;
    const bx = line.box.x - pad, by = line.box.y - pad, bw = line.box.w + 2 * pad, bh = line.box.h + 2 * pad;
    const key = bx + "," + by + "," + bw + "," + bh;
    if (!ctx.sign || ctx.signKey !== key) { ctx.sign = signMap(px, W, H, bx, by, bw, bh); ctx.signKey = key; }
    const M = ctx.sign;
    let best = -1;
    for (const k of quick ? [1] : [0.94, 1, 1.06]) {
      const size = Math.round(size0 * k * 2) / 2, T = template(text, size);
      if (!T) continue;
      /* line the template's letters up with the label box */
      const ox = line.box.x - bx - T.ink.x + Math.round((line.box.w - T.ink.w) / 2);
      const oy = line.box.y - by - T.main.y + Math.round((line.box.h - T.main.h) / 2);
      const reach = quick ? 1 : 2;
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
        let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, n = 0;
        for (let y = 0; y < T.h; y++) {
          const my = y + oy + dy;
          if (my < 0 || my >= bh) continue;
          const ro = y * T.w, mo = my * bw;
          for (let x = 0; x < T.w; x++) {
            const t = T.v[ro + x];
            if (!t) continue;
            const mx = x + ox + dx;
            if (mx < 0 || mx >= bw) continue;
            const m = M[mo + mx];
            sx += t; sy += m; sxx += t * t; syy += m * m; sxy += t * m; n++;
          }
        }
        if (n < 20) continue;
        const cov = sxy - sx * sy / n, vx = sxx - sx * sx / n, vy = syy - sy * sy / n;
        const r = vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : 0;
        if (r > best) best = r;
      }
    }
    return best;
  }
  function fineText(ctx, text, quick) {
    const ls = ctx.lab && ctx.lab.lines;
    if (!ls) return null;
    if (ls.length === 1) return Math.max(fineLine(ctx, ls[0], text, quick), fineBlock(ctx, text, quick));
    const words = text.split(" ");
    if (words.length < 2) return fineLine(ctx, ls[1], text, quick) - 0.5;
    let best = -2;
    for (let i = 1; i < words.length; i++) {
      const v = (fineLine(ctx, ls[0], words.slice(0, i).join(" "), quick) + fineLine(ctx, ls[1], words.slice(i).join(" "), quick)) / 2;
      if (v > best) best = v;
    }
    return best;
  }

  /* ── 4. amount badge ────────────────────────────────────── */
  let GLYPHS = null;
  const BW = 9, BH = 12;
  /* digit shapes in the game's font */
  function glyphs() {
    if (GLYPHS) return GLYPHS;
    GLYPHS = [];
    for (const ch of "0123456789x") {
      const R = rendered(ch, true);
      if (R) GLYPHS.push({ ch, asp: R.full.w / R.full.h, g: mapGrid(R.m, R.w, R.full, BW, BH) });
    }
    return GLYPHS;
  }
  /* the letters of the "x12" badge in the top-right corner, left to right */
  /* thin, blurred digits drawn bigger: greyer than the white test allows */
  const isWhiteLoose = (r, g, b) => r > 105 && g > 105 && b > 105 && Math.max(r, g, b) - Math.min(r, g, b) < 70;
  function badgeGlyphs(px, W, H, t, loose) {
    const k = t.w * INSET, size = t.w - 2 * k;
    const B = textMask(px, W, H, t.x + k + size * 0.42, t.y + k - size * 0.03, size * 0.6, size * 0.3, loose ? isWhiteLoose : null);
    const raw = B.parts;
    let gl = B.parts.filter(p => p.h >= size * 0.035 && p.h <= size * 0.26 && p.w <= size * 0.22 && p.n >= 3).map(p => ({ x: p.x, y: p.y, w: p.w, h: p.h }));
    /* thin digits can fall apart into a top and a bottom piece: join pieces stacked in one column */
    gl.sort((a, b) => a.x - b.x || a.y - b.y);
    for (let i = 0; i < gl.length; i++) {
      for (let j = i + 1; j < gl.length; j++) {
        const a = gl[i], b = gl[j];
        if (!a || !b) continue;
        const ov = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const gapY = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
        if (ov >= Math.min(a.w, b.w) * 0.5 && gapY <= Math.max(2, size * 0.02)) {
          const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
          gl[i] = { x: x0, y: y0, w: Math.max(a.x + a.w, b.x + b.w) - x0, h: Math.max(a.y + a.h, b.y + b.h) - y0 };
          gl[j] = null;
          j = i;
        }
      }
    }
    gl = gl.filter(Boolean).filter(p => p.h >= size * 0.045).sort((a, b) => a.x - b.x);
    if (!gl.length) return null;
    /* right-aligned: the last glyph ends near the tile's right edge */
    const right = t.x + k + size;
    const ends = gl.filter(p => right - (p.x + p.w) <= size * 0.16);
    if (!ends.length) return null;
    const last = ends.sort((a, b) => b.h - a.h || b.x - a.x)[0];
    const run = [last], bot = last.y + last.h;
    for (let i = gl.indexOf(last) - 1; i >= 0; i--) {
      const p = gl[i], q = run[0];
      const gap = q.x - (p.x + p.w);
      if (gap > last.h * 0.55) break;
      if (gap < -1 || Math.abs(p.y + p.h - bot) > Math.max(2, last.h * 0.22)) continue;
      run.unshift(p);
      if (p.h <= last.h * 0.86) break;          // the shorter "x" starts the badge
    }
    return { run, size, H: last.h, raw };
  }
  /* the font's glyphs drawn at about the badge's own pixel size, so blur and thin strokes match */
  const SMALL = new Map();
  let SCTX = null;
  function smallGlyphs(h) {
    const key = Math.round(h);
    if (SMALL.has(key)) return SMALL.get(key);
    if (!SCTX) { const c = document.createElement("canvas"); c.width = 64; c.height = 64; SCTX = c.getContext("2d", { willReadFrequently: true }); }
    const zero = rendered("0"), fpx = key / (zero.full.h / 44);
    const out = [];
    for (const ch of "0123456789x") {
      const c = SCTX;
      c.clearRect(0, 0, 64, 64);
      c.fillStyle = "#fff";
      c.font = "700 " + fpx.toFixed(1) + "px " + FONT;
      c.fillText(ch, 8, 48);
      const d = c.getImageData(0, 0, 64, 64).data, m = new Float32Array(64 * 64);
      let x0 = 64, y0 = 64, x1 = -1, y1 = -1;
      for (let i = 0; i < m.length; i++) {
        m[i] = d[i * 4 + 3] / 255;
        if (m[i] > 0.35) { const x = i % 64, y = (i / 64) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 < 0) continue;
      const b = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
      out.push({ ch, asp: b.w / b.h, g: mapGrid(m, 64, b, BW, BH) });
    }
    SMALL.set(key, out);
    return out;
  }
  function classify(px, W, p, digitH) {
    const g = softGrid(px, W, p, BW, BH), asp = p.w / p.h;
    const best = new Map();
    for (const d of glyphs().concat(digitH && digitH < 40 ? smallGlyphs(digitH) : [])) {
      const s = ncc(g, d.g) - 0.5 * Math.abs(Math.log(asp / d.asp)) ;
      if (!best.has(d.ch) || s > best.get(d.ch)) best.set(d.ch, s);
    }
    return [...best].map(([ch, s]) => ({ ch, s })).sort((a, b) => b.s - a.s);
  }
  function readBadge(px, W, H, t, loose) {
    const G = badgeGlyphs(px, W, H, t, loose);
    if (!G || !G.run.length) return { qty: 1, conf: 0.8, seen: false };
    let { run } = G;
    const first = run[0];
    const xs = classify(px, W, first, G.H);
    const xScore = xs.find(s => s.ch === "x").s;
    /* a lone "x" whose digits were too thin to pick out: read the space to its right */
    if (run.length === 1) {
      const dh = Math.round(first.h / 0.72), x0 = first.x + first.w + 1, bot = first.y + first.h;
      const bits = G.raw.filter(p => p.x >= x0 - 1 && p.y >= bot - dh - 2 && p.y + p.h <= bot + 2);
      if (xs[0].ch !== "x" || xScore < 0.4 || !bits.length) return { qty: 1, conf: 0.8, seen: false };
      const w = Math.max(...bits.map(p => p.x + p.w)) - x0;
      if (w < dh * 0.3) return { qty: 1, conf: 0.8, seen: false };
      const n = w > dh * 0.95 ? 2 : 1;
      run = [first];
      for (let i = 0; i < n; i++) run.push({ x: x0 + Math.round(i * w / n), y: first.y + first.h - dh, w: Math.round(w / n), h: dh });
      G.H = dh;
    } else if (!(first.h <= G.H * 0.86 && (xs[0].ch === "x" || xScore > 0.15 || first.h <= G.H * 0.7))) return { qty: 1, conf: 0.6, seen: false };
    const digs = run.slice(1).map((p, i) => classify(px, W, p, G.H).find(s => s.ch !== "x" && !(i === 0 && s.ch === "0")));
    if (!digs.length || digs.length > 4) return { qty: 1, conf: 0.4, seen: false };
    const qty = parseInt(digs.map(d => d.ch).join(""), 10);
    if (!(qty > 0)) return { qty: 1, conf: 0.3, seen: false };
    return { qty, conf: Math.max(0, Math.min(1, Math.min(...digs.map(d => d.s)))), seen: true, top: Math.min(...run.map(p => p.y)) };
  }

  /* Small tiles (a laptop or a small phone): the badge digits are only a few pixels high and
     blur into each other. Read them from the tile drawn bigger (smoothly), where the outline
     and the gaps between digits come back. */
  const BIG = 150;
  function readBadgeAny(src, px, W, H, t) {
    if (t.w >= 110 || !src) return readBadge(px, W, H, t);
    const f = BIG / t.w, m = Math.round(t.w * 0.1);
    const x0 = Math.max(0, Math.round(t.x - m)), y0 = Math.max(0, Math.round(t.y - m));
    const x1 = Math.min(W, Math.round(t.x + t.w + m)), y1 = Math.min(H, Math.round(t.y + t.h + m));
    const cw = Math.round((x1 - x0) * f), ch = Math.round((y1 - y0) * f);
    if (cw < 8 || ch < 8) return readBadge(px, W, H, t);
    const c = document.createElement("canvas");
    c.width = cw; c.height = ch;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
    x.drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, cw, ch);
    const big = x.getImageData(0, 0, cw, ch).data;
    const T = { x: (t.x - x0) * f, y: (t.y - y0) * f, w: t.w * f, h: t.h * f };
    let q = readBadge(big, cw, ch, T);
    /* the digits of a video are thin and grey: read them with a looser white too, and keep the
       clearer of the two reads */
    const ql = readBadge(big, cw, ch, T, true);
    if (ql.seen && (!q.seen || ql.conf > q.conf + 0.1)) q = ql;
    if (q.top != null) q.top = q.top / f + y0;
    /* the small read too. Both found a badge but disagree: a lost digit is likelier than an
       added one, so the longer number, and not sure */
    const s = readBadge(px, W, H, t);
    if (!s.seen) return q;
    if (!q.seen) return s;
    if (s.qty === q.qty) return s.conf >= q.conf ? s : q;
    const a = String(s.qty).length, b = String(q.qty).length;
    const pick = a !== b ? (a > b ? s : q) : (s.conf >= q.conf ? s : q);
    return { ...pick, conf: Math.min(pick.conf, 0.5) };
  }

  /* ── all together ───────────────────────────────────────── */
  const TOPN = 60;
  const sortKey = n => String(n).toLowerCase();
  const before = (a, b) => sortKey(a) <= sortKey(b);

  /* write the names a tile will be compared with, a few per slice (most are ready from warm()) */
  async function ensure(ctx, names) {
    const { icon, lab, P } = ctx;
    if (!lab) return;
    let cs = (names ? names.map(n => icon.get(n)).filter(Boolean) : [...icon.values()]).filter(c => (c.kind === "g") === P.gold);
    if (!names && cs.length > TOPN) cs = cs.sort((a, b) => a.d - b.d).slice(0, TOPN);
    for (const c of cs) {
      const w = c.label.split(" "), ts = lab.lines.length === 1 || w.length < 2 ? [c.label] : [];
      for (let i = 1; i < w.length && lab.lines.length > 1; i++) ts.push(w.slice(0, i).join(" "), w.slice(i).join(" "));
      for (const t of ts) {
        if (RENDER.has(t)) continue;
        rendered(t);
        const b = breathe();
        if (b) await b;
      }
    }
  }
  /* candidates for one tile, best first */
  function rank(ctx, names) {
    const { icon, lab, P } = ctx;
    let dBest = Infinity;
    for (const c of icon.values()) if (c.d < dBest) dBest = c.d;
    /* the in-game picture is often zoomed in, or differs from the reference art; the name
       label doesn't. So the label is read against every name, and a clear reading counts most. */
    let wText = 0.45, tBest = null;
    /* both judged by how far behind the best one a name is: the picture in colour distance,
       the label in how well it reads */
    const score = c => {
      c.iconS = P.blank ? 0 : Math.exp(-(c.d - dBest) / 7);
      if (c.text === undefined) c.text = lab ? textScore(lab, c.label) : null;
      if (c.text == null) return c.iconS;
      const textS = tBest == null ? Math.max(-0.2, c.text) : Math.exp(-(tBest - c.text) / 0.1);
      return (1 - wText) * c.iconS + wText * textS;
    };
    let cands = (names ? names.map(n => icon.get(n)).filter(Boolean) : [...icon.values()]).map(c => ({ ...c }));
    /* gifts sit on gold, units on purple: never mix them */
    cands = cands.filter(c => (c.kind === "g") === P.gold);
    if (!cands.length) return [];
    if (lab) {
      for (const c of cands) c.text = textScore(lab, c.label);
      /* the closer look for the names the quick look liked best, and the closest pictures */
      if (ctx.px) {
        const quick = cands.slice().sort((a, b) => b.text - a.text).slice(0, 24);
        const near = cands.slice().sort((a, b) => a.d - b.d).slice(0, 12);
        const fine = new Set([...quick, ...near]);
        const lo = Math.min(...[...fine].map(c => c.text));
        ctx.fine = ctx.fine || new Map();
        /* a quick pass (one size, a pixel each way), then the full one for the best 8 */
        const look = (c, q) => { const k = c.label + (q ? "|q" : ""); if (!ctx.fine.has(k)) ctx.fine.set(k, fineText(ctx, c.label, q)); return ctx.fine.get(k); };
        for (const c of fine) c.text = look(c, true);
        for (const c of [...fine].sort((a, b) => b.text - a.text).slice(0, 8)) c.text = Math.max(c.text, look(c, false));
        for (const c of cands) if (!fine.has(c)) c.text = Math.min(c.text, lo) - 0.3;  /* not looked at closely: below every name that was */
      }
      const byText = cands.slice().sort((a, b) => b.text - a.text);
      const t1 = byText[0];
      /* a label that reads well counts a bit more than the picture (the game often zooms the
         picture in); one that doesn't read well only helps a little */
      if (t1) { tBest = t1.text; wText = P.blank ? 1 : t1.text >= 0.55 ? 0.6 : t1.text >= 0.3 ? 0.45 : 0.25; }
      if (!names && cands.length > TOPN) {
        const keep = new Set(byText.slice(0, 12));
        cands = cands.sort((a, b) => a.d - b.d).filter((c, i) => i < TOPN || keep.has(c));
      }
    } else if (!names && cands.length > TOPN) cands = cands.sort((a, b) => a.d - b.d).slice(0, TOPN);
    for (const c of cands) c.score = score(c);
    cands.sort((a, b) => b.score - a.score);
    cands = cands.slice(0, 8);
    for (const c of cands) c.d = iconFine(P, c.name);
    dBest = Math.min(dBest, ...cands.map(c => c.d));
    for (const c of cands) c.score = score(c);
    return cands.sort((a, b) => b.score - a.score);
  }
  function settle(r, cands, boost) {
    const a = cands[0], b = cands[1];
    r.name = a.name;
    r.kind = a.kind;
    r.cands = cands.slice(0, 6).map(c => ({ name: c.name, d: +c.d.toFixed(1), text: c.text == null ? null : +c.text.toFixed(2), score: +c.score.toFixed(3) }));
    /* sure when the best is clearly ahead and both the picture and the label agree */
    const margin = b ? a.score - b.score : 0.5;
    const agree = a.text == null ? 0.5 : Math.max(0, Math.min(1, a.text / 0.5));
    r.conf = +Math.max(0, Math.min(1, margin * 1.8 + agree * 0.25 + Math.exp(-a.d / 40) * 0.3 + (boost || 0))).toFixed(2);
  }

  /* The A-Z check for one section: when its sure tiles are in that order, an unsure tile must
     fall between its sure neighbours: re-read it among only those names. null: too few to tell. */
  async function inOrder(units) {
    const sure = units.filter(c => c.r.conf >= 0.6);
    let inOrd = 0, pairs = 0;
    for (let k = 1; k < sure.length; k++) { pairs++; if (before(sure[k - 1].r.name, sure[k].r.name)) inOrd++; }
    if (pairs < 3) return null;
    const sorted = inOrd >= pairs * 0.85;
    /* the sure tiles that agree with each other on A-Z order (the longest run in order): one read
       as the wrong look-alike (Bronze for Silver) mustn't decide its neighbours */
    const anchor = new Set();
    if (sorted) {
      const len = sure.map(() => 1), prev = sure.map(() => -1);
      for (let i = 0; i < sure.length; i++) for (let j = 0; j < i; j++) {
        if (before(sure[j].r.name, sure[i].r.name) && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
      }
      let end = 0;
      for (let i = 1; i < sure.length; i++) if (len[i] > len[end]) end = i;
      for (let i = end; i >= 0; i = prev[i]) anchor.add(sure[i]);
    }
    if (sorted) {
      const allNames = [...new Set(REFS.items.filter(it => it.k === "u").map(it => it.n))];
      for (let k = 0; k < units.length; k++) {
        const c = units[k];
        const b = breathe();
        if (b) await b;
        let lo = null, hi = null;
        for (let j = k - 1; j >= 0; j--) if (anchor.has(units[j])) { lo = units[j].r.name; break; }
        for (let j = k + 1; j < units.length; j++) if (anchor.has(units[j])) { hi = units[j].r.name; break; }
        const fits = n => (lo == null || before(lo, n)) && (hi == null || before(n, hi));
        if (anchor.has(c) && fits(c.r.name)) continue;
        const names = allNames.filter(fits);
        if (!names.length) continue;
        await ensure(c, names);
        const cands = rank(c, names);
        if (!cands.length) continue;
        /* The game doesn't always keep A-Z (a renamed unit like Coffinroot can sit among
           the W's). When the tile's own read was clear (picture and label agree) and nothing in
           the A-Z range looks or reads anywhere near as well, keep its own read. */
        const own = c.r.cands && c.r.cands[0];
        if (own && c.r.conf >= 0.8 && own.d <= 30 && own.text != null && own.text >= 0.45
            && cands[0].d > own.d + 25 && cands[0].text < own.text - 0.12) { c.r.offOrder = true; continue; }
        settle(c.r, cands, names.length <= 12 ? 0.25 : 0.12);
        c.r.byOrder = true;
      }
    }
    return sorted;
  }
  /* the colour of the tile's frame (rarity), from its left and right sides, which the unit's
     picture, the stars, the ribbon and the label don't cover: the commonest colour there */
  function frameColour(px, W, H, t) {
    const bins = new Map(), st = Math.max(1, Math.round(t.w / 72));
    const add = (x, y) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= W || y >= H || y < (t.top == null ? t.y : t.top)) return;
      const o = (y * W + x) * 4, k = (px[o] >> 4) << 8 | (px[o + 1] >> 4) << 4 | (px[o + 2] >> 4);
      let b = bins.get(k);
      if (!b) { b = [0, 0, 0, 0]; bins.set(k, b); }
      b[0] += px[o]; b[1] += px[o + 1]; b[2] += px[o + 2]; b[3]++;
    };
    /* the frame line: the brightest pixel across each side's outer 8% */
    const n = Math.max(2, Math.round(t.w * 0.08));
    const brightest = (x0, dir, y) => {
      let best = -1, bx = x0;
      for (let k = 0; k < n; k++) {
        const x = Math.round(x0 + dir * k), yy = Math.round(y);
        if (x < 0 || x >= W || yy < 0 || yy >= H) continue;
        const o = (yy * W + x) * 4, v = Math.max(px[o], px[o + 1], px[o + 2]);
        if (v > best && Math.min(px[o], px[o + 1], px[o + 2]) < 200) { best = v; bx = x; }   // not the white of a picture
      }
      return bx;
    };
    for (let v = t.w * 0.3; v < t.w * 0.75; v += st) { add(brightest(t.x, 1, t.y + v), t.y + v); add(brightest(t.x + t.w - 1, -1, t.y + v), t.y + v); }
    let top = null;
    for (const b of bins.values()) if (!top || b[3] > top[3]) top = b;
    return top ? [top[0] / top[3], top[1] / top[3], top[2] / top[3]] : [0, 0, 0];
  }
  /* the dark line around a frame (how dark it is): on a faded tile it's half see-through */
  function outline(px, W, H, t) {
    const n = Math.max(3, Math.round(t.w * 0.06)), y0 = Math.max(t.y + t.w * 0.3, t.top == null ? t.y : t.top);
    let sum = 0, rows = 0;
    for (let y = Math.round(y0); y < t.y + t.w * 0.75 && y < H; y += 2) {
      for (const [x0, dir] of [[t.x, 1], [t.x + t.w - 1, -1]]) {
        let lo = 255;
        for (let k = -2; k < n; k++) {
          const x = Math.round(x0 + dir * k);
          if (x < 0 || x >= W) continue;
          const o = (y * W + x) * 4, v = Math.max(px[o], px[o + 1], px[o + 2]);
          if (v < lo) lo = v;
        }
        sum += lo; rows++;
      }
    }
    return rows >= 6 ? sum / rows : null;
  }
  /* a tile background's colour as hue (degrees), saturation and brightness */
  function tone(c) {
    const [r, g, b] = c, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx];
  }
  const sameTone = (a, b) => {
    const grey = t => t[1] < 0.25 || t[2] < 40;
    if (grey(a) || grey(b)) return grey(a) === grey(b);
    const dh = Math.abs(a[0] - b[0]);
    return Math.min(dh, 360 - dh) <= 15;
  };

  async function scan(imageData, opts = {}) {
    await loadRefs(opts.refs);
    await loadFont(opts.base);
    const { data: px, width: W, height: H } = imageData;
    until = now() + SLICE;
    const found = await findTiles(px, W, H, opts.grid);
    /* a copy of the picture to draw small tiles bigger from (badges) */
    let src = null;
    if (found.size && found.size < 110 && typeof document !== "undefined") {
      src = document.createElement("canvas");
      src.width = W; src.height = H;
      src.getContext("2d").putImageData(imageData, 0, 0);
    }
    if (opts.onTiles) opts.onTiles(found.tiles.map(t => ({ x: t.x, y: t.y, w: t.w, h: t.h, full: t.full })), found.size);
    const out = [], ctxs = [];
    const topFull = Math.min(Infinity, ...found.tiles.filter(t => t.full).map(t => t.y));
    const fade = found.tiles.map(t => outline(px, W, H, t)), fs = fade.filter(v => v != null).sort((a, b) => a - b);
    const fadeMid = fs.length >= 4 ? fs[fs.length >> 1] : null;
    /* lighter than the rest of the picture, and than the rest of its row (a row blurred by
       scrolling is lighter all along) */
    const isFaded = k => {
      const v = fade[k], t = found.tiles[k];
      if (v == null || fadeMid == null || !(v > fadeMid + 18 && v > fadeMid * 1.8)) return false;
      const row = found.tiles.map((u, j) => (Math.abs(u.y - t.y) < t.w * 0.3 && fade[j] != null ? fade[j] : null)).filter(x => x != null).sort((a, b) => a - b);
      const base = row.length >= 3 ? row[row.length >> 1] : fadeMid;
      return v > base * 3 && v > base + 18;
    };
    let i = 0;
    for (const t of found.tiles) {
      if (opts.onProgress) opts.onProgress(i, found.tiles.length);
      i++;
      const b = breathe();
      if (b) await b;
      const r = { x: t.x, y: t.y, w: t.w, h: t.h, full: t.full, vis: t.vis || 1, cutTop: !!t.cutTop, top: t.top == null ? t.y : t.top };
      out.push(r);
      if (!t.full && t.vis < 0.55) { r.skip = "cut"; continue; }
      /* cut off at the bottom: its name label is hidden, and the picture alone is too often a
         look-alike. The next screenshot (scrolled a little) shows it whole. */
      if (!t.full && !t.cutTop && t.vis < 0.9 && t.y > topFull) { r.skip = "cut"; continue; }
      /* a see-through (faded) tile: the game greys these out; its colours and label don't match
         anything, so it isn't guessed */
      if (isFaded(i - 1)) { r.skip = "faded"; continue; }
      const P = iconPrep(px, W, H, t);
      const lab = t.full || t.cutTop ? readLabel(px, W, H, t) : null;
      const ctx = { r, P, lab, icon: iconCoarse(P), px, W, H };
      await ensure(ctx);
      const cands = rank(ctx);
      if (!cands.length) { r.skip = "unknown"; continue; }
      /* a gift tile that looks like no gift picture and whose label doesn't read as one
         either (a gift the reader doesn't know yet, or something gold that isn't a gift): don't
         guess the nearest one (it used to come out as Golem Gift) */
      if (P.gold && cands[0].d > 40 && !(cands[0].text >= 0.5)) { r.skip = "unknown"; continue; }
      /* no picture yet, and a label that doesn't read clearly: a later moment shows it */
      if (P.blank && !(cands[0].text >= 0.5)) { r.skip = "loading"; continue; }
      settle(r, cands);
      if (P.blank) { r.blank = true; r.conf = Math.min(r.conf, 0.7); }
      r.gold = P.gold;
      r.equipped = P.equipped;
      r.tone = tone(frameColour(px, W, H, t));
      r.lines = lab ? lab.lines.length : 0;
      ctxs.push(ctx);
      if (!t.cutTop) {
        const q = readBadgeAny(src, px, W, H, t);
        r.qty = q.qty; r.qtyConf = +q.conf.toFixed(2); r.badge = q.seen;
      } else {
        /* cut off at the top (the first row of a scrolled list): the "x4" badge is often still
           on the screen. Use it when all of it is below the cut. */
        const q = readBadgeAny(src, px, W, H, t), cut = (t.top - t.y) / t.w;
        if (q.seen && q.top >= t.top + 1) { r.qty = q.qty; r.qtyConf = +Math.min(q.conf, 0.95).toFixed(2); r.badge = true; r.qtySeen = true; }
        /* the badge's digits start about 12% down the tile: a smaller cut leaves all of it on show */
        else if (!q.seen && cut <= 0.1) { r.qty = 1; r.qtyConf = 0.7; r.badge = false; r.qtySeen = true; }
        else { r.qty = 1; r.qtyConf = 0; r.badge = false; }
      }
    }
    /* The game lists units by rarity (the tile's colour), then A to Z. Each run of tiles of one
       colour is a section of its own. */
    /* a big picture can reach the frame and give one tile a wrong colour: a new section starts
       only where two tiles in a row (or the last one) have a colour unlike the section's */
    const us = ctxs.filter(c => !c.r.gold), tn = us.map(c => c.r.tone);
    let sec = 0, ref = tn[0];
    for (let i = 0; i < us.length; i++) {
      if (!sameTone(ref, tn[i]) && (i === us.length - 1 || sameTone(tn[i], tn[i + 1]))) { sec++; ref = tn[i]; }
      us[i].r.sec = sec;
    }
    let sorted = true, anyOrder = false;
    for (let k = 0; k <= sec; k++) {
      const o = await inOrder(ctxs.filter(c => !c.r.gold && c.r.sec === k));
      if (o == null) continue;
      anyOrder = true;
      if (!o) sorted = false;
    }
    sorted = sorted && anyOrder;
    if (opts.onProgress) opts.onProgress(found.tiles.length, found.tiles.length);
    /* the grid of this picture, for the next moments of the same video */
    let grid = null;
    const fulls = found.tiles.filter(t => t.full);
    if (found.fromGrid) grid = opts.grid;
    else if (fulls.length >= 6) {
      const xs = [];
      for (const t of fulls.slice().sort((a, b) => a.x - b.x)) if (!xs.length || t.x - xs[xs.length - 1] > found.size * 0.5) xs.push(t.x);
      const ys = [...new Set(fulls.map(t => t.y))].sort((a, b) => a - b), d = [];
      for (let k = 1; k < ys.length; k++) { const g = ys[k] - ys[k - 1]; if (g > found.size && g < found.size * 1.5) d.push(g); }
      const vis = found.tiles.map(t => [t.top != null ? t.top : t.y, t.bot != null ? t.bot : t.y + t.h]);
      if (d.length && xs.length >= 2) grid = { size: found.size, xs, step: d.sort((a, b) => a - b)[d.length >> 1], top: Math.min(...vis.map(v => v[0])), bottom: Math.max(...vis.map(v => v[1])) };
    }
    return { size: found.size, sorted, tiles: out, grid, fromGrid: !!found.fromGrid };
  }

  /* get everything ready (refs, font, names) without holding up the page */
  async function prepare(opts = {}) {
    await loadRefs(opts.refs);
    await loadFont(opts.base);
    warm();
  }

  BBX.invScan = { scan, loadRefs, loadFont, prepare };
})();

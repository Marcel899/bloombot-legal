/* "Import screenshots" on the collection page.
   Reads inventory screenshots with BB.invScan (js/inv-scan.js) on this device, puts the
   pages together, shows what it found so you can check it, then hands the result to the
   collection page to save: BB.invImport.open({ values, have(name), apply(list, step), v }). */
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
  function matcher(values) {
    const by = new Map();
    for (const v of values) if (!by.has(norm(v.name))) by.set(norm(v.name), v);
    return n => {
      for (const t of [n, n.replace(/^Gold /, "Golden "), n.replace(/ Gift$/i, ""), n + " Gift", n.replace(/Chili/, "Chilly")]) {
        const v = by.get(norm(t));
        if (v) return v;
      }
      return null;
    };
  }

  /* picture file -> pixels */
  async function picture(file) {
    const url = URL.createObjectURL(file);
    try {
      const im = new Image();
      im.src = url;
      await im.decode();
      const f = Math.min(1, MAX_SIDE / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.naturalWidth * f));
      c.height = Math.max(1, Math.round(im.naturalHeight * f));
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(im, 0, 0, c.width, c.height);
      return { c, data: x.getImageData(0, 0, c.width, c.height) };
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

  /* All screenshots -> one row per unit.
     In one screenshot every tile counts (an equipped copy has its own tile).
     Across screenshots the same tile can show up twice when pages overlap,
     so each unit (equipped or not) keeps the biggest amount seen. */
  function merge(shots, match) {
    const best = new Map();
    for (const s of shots) {
      const here = new Map();
      for (const t of s.tiles) {
        const k = t.name + (t.equipped ? "\u0001e" : "");
        const h = here.get(k) || { qty: 0, tiles: [] };
        h.qty += t.qty;
        h.tiles.push(t);
        here.set(k, h);
      }
      for (const [k, h] of here) {
        const twice = h.tiles.length > 1 && !k.endsWith("\u0001e");
        const b = best.get(k);
        if (!b) best.set(k, { qty: h.qty, tiles: h.tiles.slice(), twice });
        else { b.tiles.push(...h.tiles); b.qty = Math.max(b.qty, h.qty); b.twice = b.twice || twice; }
      }
    }
    const by = new Map();
    for (const [k, b] of best) {
      const name = k.split("\u0001")[0];
      const r = by.get(name) || { name, qty: 0, tiles: [], twice: false };
      r.qty += b.qty;
      r.tiles.push(...b.tiles);
      r.twice = r.twice || b.twice;
      by.set(name, r);
    }
    const out = [];
    out.cut = 0;
    for (const r of by.values()) {
      const full = r.tiles.filter(t => t.full);
      const top = (full.length ? full : r.tiles).slice().sort((a, b) => b.conf - a.conf)[0];
      const conf = top.conf;
      /* only part of the tile is on the screen and the reader isn't sure: leave it out */
      if (!full.length && conf < 0.9) { out.cut++; continue; }
      const item = match(r.name);
      const flags = [];
      if (conf < SURE || r.twice) flags.push("name");
      if ((full.length ? full : r.tiles).some(t => t.qtyConf < QSURE || (t.small && !t.badge) || t.cutTop)) flags.push("qty");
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

  let open = false;
  function show(opts) {
    if (open) return;
    open = true;
    const match = matcher(opts.values);
    const shots = [];            // [{ tiles, small, file }]
    const seen = new Set();      // same file twice: read once
    const notes = [];
    let rows = [], mode = "set", busy = false;
    const edits = new Map();     // what you changed, by the name the reader found: { item, qty, on }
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
    const h = el("h2", null, "Import screenshots");
    h.id = "ci-h";
    const sub = el("p", null, "Bloombot reads your inventory and fills in your collection.");
    ht.append(h, sub);
    const x = el("button", "dms-x");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.innerHTML = I_X;
    head.append(hic, ht, x);

    /* step 1: pick pictures */
    const file = el("input");
    file.type = "file";
    file.accept = "image/*";
    file.multiple = true;
    file.hidden = true;
    const drop = el("button", "ci-drop");
    drop.type = "button";
    const dIc = el("span", "ci-dic");
    dIc.innerHTML = I_PIC;
    const coarse = matchMedia("(pointer:coarse)").matches;
    drop.append(dIc, el("strong", null, coarse ? "Choose screenshots" : "Drop screenshots here"), el("span", null, coarse ? "Pick one or more from your photos" : "or click to choose · Ctrl+V pastes one"));
    const how = el("ol", "ci-how");
    for (const t of ["Open your inventory in the game.", "Take a screenshot. Got lots of units? Scroll and take one per page.", "Add them all here at once."]) how.append(el("li", null, t));
    const priv = el("p", "ci-priv");
    const lk = el("span");
    lk.innerHTML = I_LOCK;
    priv.append(lk, "Read on your device. The pictures are never uploaded.");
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
    const so = el("span", "ci-so");
    run.append(pv, step, bar, so);

    /* step 3: check and save */
    const rev = el("div", "ci-rev");
    rev.hidden = true;
    const sum = el("p", "ci-sum");
    const note = el("div", "ci-note");
    const list = el("div", "ci-list");
    const modeBox = el("div", "ci-mode");
    modeBox.setAttribute("role", "radiogroup");
    modeBox.setAttribute("aria-label", "How to save");
    const MODES = { set: ["Update amounts", "Set each unit to the amount in the screenshots."], add: ["Add on top", "Add these to the amounts you already have."] };
    const modeBtns = Object.entries(MODES).map(([k, [t, d]]) => {
      const b = el("button", "ci-mb");
      b.type = "button";
      b.dataset.k = k;
      b.setAttribute("role", "radio");
      b.append(el("strong", null, t), el("span", null, d));
      b.onclick = () => { mode = k; paint(); };
      return b;
    });
    modeBox.append(...modeBtns);
    const foot = el("div", "ci-foot");
    const more = el("button", "brick dark sm", "Add more");
    more.type = "button";
    const save = el("button", "brick green ci-save", "Save");
    save.type = "button";
    foot.append(more, save);
    rev.append(sum, note, list, modeBox);

    box.append(head, pick, run, rev, foot);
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
    const paste = e => {
      const fs = [...((e.clipboardData && e.clipboardData.files) || [])].filter(f => /^image\//.test(f.type));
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
        const fs = [...e.dataTransfer.files].filter(f => /^image\//.test(f.type));
        if (fs.length && !busy) read(fs);
        else if (!busy) BB.toast("Drop a picture (PNG or JPG).", "bad");
      });
    }
    setTimeout(() => drop.focus(), 30);

    function stage(s) {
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

    /* read new pictures, then show everything found so far */
    async function read(files) {
      files = files.filter(f => {
        const k = f.name + "|" + f.size + "|" + f.lastModified;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      if (!files.length) { BB.toast("You already added that screenshot.", "info"); return; }
      busy = "read";
      stage("run");
      shown = 0;
      progress(0);
      bar.classList.add("wait");
      step.textContent = "Getting ready…";
      so.textContent = "";
      try { await BB.invScan.scan(new ImageData(1, 1), { refs: "data/inv-refs.json?v=" + (opts.v || "") }); }
      catch (e) {
        busy = false;
        BB.toast("Couldn't load the screenshot reader. Check your connection and try again.", "bad");
        stage(shots.length ? "rev" : "pick");
        return;
      }
      bar.classList.remove("wait");
      let units = 0;
      for (let f = 0; f < files.length; f++) {
        if (!busy) return;            // closed
        step.textContent = files.length > 1 ? "Reading screenshot " + (f + 1) + " of " + files.length : "Reading your screenshot";
        let pic;
        try { pic = await picture(files[f]); }
        catch (e) { notes.push("Couldn't open " + files[f].name + "."); continue; }
        /* the screenshot with a box on each tile, ticked off as it's read */
        pvi.replaceChildren(pic.c);
        pvi.style.aspectRatio = pic.c.width + " / " + pic.c.height;
        pvi.style.setProperty("--ar", (pic.c.width / pic.c.height).toFixed(3));
        pvi.classList.add("scan");
        let boxes = [];
        const base = f / files.length, part = 1 / files.length;
        let res;
        try {
          res = await BB.invScan.scan(pic.data, {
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
              pvi.replaceChildren(z);
              pvi.style.aspectRatio = z.width + " / " + z.height;
              pvi.style.setProperty("--ar", (z.width / z.height).toFixed(3));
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
        } catch (e) { notes.push("Couldn't read " + files[f].name + "."); continue; }
        pvi.classList.remove("scan");
        boxes.forEach(b => b.classList.add("on"));
        const small = res.size > 0 && res.size < SMALL;
        const tiles = res.tiles.filter(t => !t.skip && t.name).map(t => ({
          name: t.name, conf: t.conf, qty: t.qty || 1, qtyConf: t.qtyConf || 0, badge: !!t.badge, equipped: !!t.equipped,
          full: !!t.full, cutTop: !!t.cutTop, small, cands: t.cands, thumb: crop(pic.c, t),
        }));
        if (!res.tiles.length) notes.push("No inventory found in " + (files[f].name || "a picture") + ". Open your inventory and screenshot the whole screen.");
        else if (small) notes.push("A screenshot is quite small, so some amounts may be off. Check them, or use a full-size screenshot.");
        if (tiles.length) shots.push({ tiles, small });
        units = merge(shots, match).filter(r => r.item).length;
        so.textContent = units === 1 ? "1 unit found" : units + " units found";
        progress(base + part);
      }
      busy = false;
      if (!open) return;
      await new Promise(r => setTimeout(r, 250));
      review();
    }

    /* keep the user's edits when more screenshots are added */
    function review() {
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
      stage("rev");
      draw();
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
      return [...t.keys()].map(name => ({ name, qty: finalQty(name, t), was: opts.have(name) })).filter(c => c.qty !== c.was);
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
        if (r.flags.includes("cut")) fl.append(el("em", "ci-flag", "Partly visible"));
        if (r.flags.includes("name")) fl.append(el("em", "ci-flag", "Check the unit"));
        if (r.flags.includes("qty")) fl.append(el("em", "ci-flag", "Check the amount"));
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
      const inp = el("input", "ci-rin");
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

    function group(title, items, cls) {
      if (!items.length) return null;
      const g = el(cls === "skip" ? "details" : "section", "ci-grp " + (cls || ""));
      const hd = el(cls === "skip" ? "summary" : "h3", "ci-gh");
      hd.append(el("span", null, title), el("b", null, String(items.length)));
      g.append(hd, ...items.map(line));
      return g;
    }

    function draw() {
      const check = rows.filter(r => r.item && r.flags.length && !r.edited);
      const ok = rows.filter(r => r.item && !(r.flags.length && !r.edited));
      const skip = rows.filter(r => !r.item);
      const st = list.scrollTop;
      list.replaceChildren(...[
        group("Check these", check, "warn"),
        group(check.length ? "Looks right" : "Found", ok, ""),
        group("Can't be saved", skip, "skip"),
      ].filter(Boolean));
      list.scrollTop = st;
      const n = shots.reduce((a, s) => a + s.tiles.length, 0);
      const nu = new Set(rows.filter(r => r.item).map(r => r.name)).size;
      sum.replaceChildren(el("strong", null, nu + (nu === 1 ? " unit" : " units")), " found in " + (shots.length === 1 ? "your screenshot." : shots.length + " screenshots."));
      sum.title = n + " tiles read";
      const ns = [...new Set(notes)];
      const cut = merge(shots, match).cut;
      if (cut) ns.push((cut === 1 ? "1 tile at the edge was" : cut + " tiles at the edge were") + " cut off. Add another screenshot to include " + (cut === 1 ? "it." : "them."));
      note.replaceChildren(...ns.map(t => el("p", null, t)));
      note.hidden = !ns.length;
      paint();
    }

    /* everything that depends on the mode, the ticks and the amounts */
    function paint() {
      modeBtns.forEach(b => { const on = b.dataset.k === mode; b.setAttribute("aria-checked", String(on)); b.classList.toggle("on", on); });
      const t = totals();
      for (const r of rows) {
        if (!r._sub) continue;
        r._row.classList.toggle("off", !r.on);
        const have = opts.have(r.name);
        const to = finalQty(r.name, t);
        r._sub.replaceChildren();
        if (!r.item) { r._sub.append(el("span", null, "×" + r.qty + " in the screenshot")); continue; }
        if (!have) r._sub.append(el("span", "ci-d new", "New"));
        else if (to === have) r._sub.append(el("span", null, "You have " + have), el("span", "ci-d same", "No change"));
        else r._sub.append(el("span", null, "You have " + have), el("span", "ci-d " + (to > have ? "up" : "down"), (to > have ? "+" : "−") + Math.abs(to - have) + " → " + to));
      }
      const c = changes();
      save.disabled = !c.length || !!busy;
      save.textContent = c.length ? (c.length === 1 ? "Save 1 change" : "Save " + c.length + " changes") : "Nothing new to save";
    }

    save.onclick = async () => {
      const c = changes();
      if (!c.length || busy) return;
      busy = "save";
      save.disabled = more.disabled = true;
      box.classList.add("saving");
      const list2 = c;
      const added = list2.filter(r => !r.was).length, changed = list2.length - added;
      save.textContent = "Saving…";
      try {
        await opts.apply(list2.map(r => ({ name: r.name, qty: r.qty })), (i, n) => { save.textContent = "Saving " + i + " of " + n + "…"; });
        busy = false;
        close();
        BB.toast([added && (added === 1 ? "1 unit added" : added + " units added"), changed && (changed === 1 ? "1 amount updated" : changed + " amounts updated")].filter(Boolean).join(", ") + ".", "ok", { title: "Collection updated" });
      } catch (e) {
        busy = false;
        box.classList.remove("saving");
        more.disabled = false;
        paint();
        BB.toast(opts.errText ? opts.errText(e) : "Something went wrong. Try again.", "bad", { title: "Not everything was saved" });
      }
    };
  }

  BB.invImport = { open: show, _merge: merge, _matcher: matcher };
})();

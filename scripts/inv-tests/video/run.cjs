// Checks the importer's screen-recording path (js/inv-import.js videoFrames + merge, js/inv-scan.js)
// on recordings made by make.py from the test screenshots:
//
//   node scripts/inv-tests/video/run.cjs /tmp/inv-video/momentum-30-26-h264.mp4 ...   (V=1 lists misses)
//
// The answer is what the same screenshots read as stills (Charm Blossom is the reader's one known miss).
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..", "..");
const TYPES = { ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png", ".mp4": "video/mp4", ".webm": "video/webm" };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end("<!doctype html><title>t</title>"); }
  const file = url.startsWith("/vid/") ? url.slice(4) : path.join(ROOT, path.normalize(url).replace(/^([/\\])+/, ""));
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
const SRC = [["scripts/inv-tests/mobile-17.webp", [222, 369, 515]], ["scripts/inv-tests/mobile-16.webp", [213, 359, 506]],
  ["scripts/inv-tests/mobile-15.webp", [327, 473]], ["scripts/inv-tests/mobile-14.webp", [337, 484]], ["scripts/inv-tests/mobile-13.webp", [217, 363, 509]]];
(async () => {
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on("pageerror", e => console.log("page error:", e.message));
  page.on("console", m => { if (/^\[t\]/.test(m.text())) console.log(m.text()); });
  await page.goto(base);
  await page.addScriptTag({ url: base + "js/inv-scan.js" });
  const src = fs.readFileSync(ROOT + "/js/inv-import.js", "utf8");
  const a = src.indexOf("  const SURE"), b = src.indexOf("  /* Units you saved");
  await page.addScriptTag({ content: "(() => {" + src.slice(a, b) + "; window.__imp = { videoFrames, merge, matcher, picture }; })();" });
  await page.evaluate(async b => { await BB.invScan.prepare({ refs: b + "data/inv-refs.json", base: b }); await document.fonts.ready; }, base);
  /* truth: the source screenshots read whole (their rows are what the video scrolls through) */
  const truth = await page.evaluate(async ([SRC, base]) => {
    const t = new Map();
    for (const [f, ys] of SRC) {
      const img = await new Promise((d, e) => { const i = new Image(); i.onload = () => d(i); i.onerror = e; i.src = base + f; });
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
      const x = c.getContext("2d"); x.drawImage(img, 0, 0);
      const r = await BB.invScan.scan(x.getImageData(0, 0, c.width, c.height), {});
      for (const tile of r.tiles) if (!tile.skip && tile.full && ys.some(y => Math.abs(tile.y - y) < 20) && tile.x < 1000) t.set(tile.name, (t.get(tile.name) || 0) + tile.qty);
    }
    return [...t];
  }, [SRC, base]);
  /* fixes where the still read is known wrong */
  const T = new Map(truth);
  if (T.has("Cherry Blossom")) { T.set("Charm Blossom", T.get("Cherry Blossom")); T.delete("Cherry Blossom"); }
  for (const vid of process.argv.slice(2)) {
    if (process.env.D) await page.evaluate(() => { window.__D = 1; });
    const res = await page.evaluate(async ([url]) => {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], url.split("/").pop(), { type: blob.type });
      const t0 = performance.now();
      let vf;
      try { vf = await __imp.videoFrames(file, () => {}); } catch (e) { return { err: String(e) }; }
      const t1 = performance.now();
      const shots = [];
      let grid = null; const again = [];
      const read = async k => {
        const pic = await vf.frame(k);
        const r = await BB.invScan.scan(pic.data, { grid });
        const small = r.size > 0 && r.size < 90;
        const tiles = [];
        for (const t of r.tiles) {
          if (t.skip || !t.name) continue;
          tiles.push({ name: t.name, conf: t.conf, qty: t.qty || 1, qtyConf: t.qtyConf || 0, badge: !!t.badge, equipped: !!t.equipped,
            full: !!t.full, cutTop: !!t.cutTop, qtySeen: !!t.qtySeen, whole: !!t.full || (!!t.cutTop && t.vis >= 0.85), small, cands: t.cands, thumb: null });
        }
        const whole = r.tiles.filter(t => t.full && !t.skip).length, g = r.fromGrid ? null : r.grid;
        if (g) { const n = { ...g, whole }; grid = !grid ? n : { ...(n.whole > grid.whole ? n : grid), top: Math.min(grid.top, n.top), bottom: Math.max(grid.bottom, n.bottom) }; }
        if (window.__D) console.log("[t] " + (vf.times ? vf.times[k] : k) + (r.fromGrid ? " (grid)" : "") + ": " + r.tiles.filter(t => !t.skip).map(t => t.name + (t.full ? "" : "~")).join(", ") + " | skipped " + r.tiles.filter(t => t.skip).length);
        return { tiles, whole };
      };
      for (let k = 0; k < vf.count; k++) {
        const had = !!grid, s = await read(k);
        if (!had && s.whole < 4) { again.push([k, s]); continue; }
        if (s.tiles.length) shots.push(s);
      }
      for (const [k, first] of again) {
        let s = first;
        if (grid) { const s2 = await read(k); if (s2.tiles.length >= first.tiles.length) s = s2; }
        if (s.tiles.length) shots.push(s);
      }
      vf.close();
      const m = __imp.merge(shots, n => ({ name: n }));
      return { frames: vf.count, times: vf.times, scanMs: performance.now() - t1, pickMs: t1 - t0, rows: m.map(r => ({ name: r.name, qty: r.qty, flags: r.flags })), cut: m.cut };
    }, [base + "vid" + path.resolve(vid)]);
    if (res.err) { console.log(vid, "error", res.err); continue; }
    let nameOk = 0, qtyOk = 0, flaggedBad = 0, silentBad = 0, extra = 0, flagsN = 0;
    const lines = [];
    const got = new Map(res.rows.map(r => [r.name, r]));
    for (const [n, q] of T) {
      const r = got.get(n);
      if (!r) { lines.push("  missing " + n + " x" + q); continue; }
      nameOk++;
      if (r.qty === q) qtyOk++;
      else { if (r.flags.includes("qty")) flaggedBad++; else silentBad++; lines.push(`  ${n}: x${r.qty} want x${q}${r.flags.length ? " [" + r.flags + "]" : " SILENT"}`); }
    }
    for (const r of res.rows) { if (r.flags.length) flagsN++; if (process.env.F && r.flags.length && T.has(r.name)) lines.push("  flag " + r.name + " [" + r.flags + "]"); if (!T.has(r.name)) { extra++; lines.push("  extra " + r.name + " x" + r.qty + " [" + r.flags + "]"); } }
    console.log(`${vid}: ${res.frames} frames, found ${nameOk}/${T.size}, amounts ${qtyOk}/${T.size} (wrong+flagged ${flaggedBad}, wrong silent ${silentBad}), extra ${extra}, flagged rows ${flagsN}, pick ${Math.round(res.pickMs)} ms, scan ${Math.round(res.scanMs)} ms`);
    if (process.env.V) lines.forEach(l => console.log(l));
  }
  await browser.close(); server.close();
})();

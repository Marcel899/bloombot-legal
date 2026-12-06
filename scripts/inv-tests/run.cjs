// Checks the screenshot importer (js/inv-scan.js) on real inventory screenshots.
//
//   node scripts/inv-tests/run.cjs            (needs Playwright with Chromium)
//   node scripts/inv-tests/run.cjs 1,0.75,j70 (also smaller and JPEG-squashed copies: 0.75 = 75%
//                                              size, j70 = JPEG quality 70; only "1" must be all right)
//
// truth.json lists, per screenshot, the units of each fully visible row of tiles, left to
// right (a row cut off at the top counts when its names are readable). Add new screenshots
// (any image type Chromium reads) with their rows to keep the importer honest.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const HERE = __dirname;
const TYPES = { ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2", ".html": "text/html", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg" };

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  const file = url === "/" ? null : path.join(ROOT, path.normalize(url).replace(/^([/\\])+/, ""));
  if (url === "/") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end("<!doctype html><title>inv tests</title>"); }
  if (!file || !file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const truth = JSON.parse(fs.readFileSync(path.join(HERE, "truth.json"), "utf8"));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on("pageerror", e => console.log("page error:", e.message));
  await page.goto(base);
  await page.addScriptTag({ url: base + "js/inv-scan.js" });
  await page.evaluate(async b => { await BB.invScan.prepare({ refs: b + "data/inv-refs.json", base: b }); await document.fonts.ready; }, base);
  let failed = false;
  for (const v of (process.argv[2] || "1").split(",")) {
  let ok = 0, n = 0, ms = 0;
  if (v !== "1") console.log(`\n── ${v[0] === "j" ? "JPEG quality " + v.slice(1) : Math.round(v * 100) + "% size"} ──`);
  for (const [file, rows] of Object.entries(truth)) {
    const r = await page.evaluate(async ([src, v]) => {
      const img = await new Promise((done, fail) => { const i = new Image(); i.onload = () => done(i); i.onerror = fail; i.src = src; });
      const s = v[0] === "j" ? 1 : +v;
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      const x = c.getContext("2d");
      x.imageSmoothingQuality = "high";
      x.drawImage(img, 0, 0, c.width, c.height);
      if (v[0] === "j") {
        const b = await new Promise(r => c.toBlob(r, "image/jpeg", +v.slice(1) / 100));
        x.drawImage(await createImageBitmap(b), 0, 0);
      }
      const t0 = performance.now();
      const res = await BB.invScan.scan(x.getImageData(0, 0, c.width, c.height), {});
      return { ms: performance.now() - t0, size: res.size, tiles: res.tiles.map(t => ({ x: t.x, y: t.y, skip: t.skip, name: t.name, conf: t.conf, cands: (t.cands || []).slice(0, 3).map(c => c.name) })) };
    }, [base + "scripts/inv-tests/" + file, v]);
    ms += r.ms;
    /* rows of tiles, top to bottom; only rows with something read */
    const lines = [];
    for (const t of r.tiles.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      const l = lines.find(l => Math.abs(l[0].y - t.y) < r.size * 0.3);
      if (l) l.push(t); else lines.push([t]);
    }
    lines.forEach(l => l.sort((a, b) => a.x - b.x));
    const read = lines.filter(l => l.some(t => !t.skip));
    let good = 0, all = 0;
    const bad = [];
    rows.forEach((row, i) => row.forEach((want, j) => {
      const t = read[i] && read[i][j];
      const got = t ? (t.skip ? "(skipped: " + t.skip + ")" : t.name) : "(no tile)";
      all++;
      if (got === want) good++;
      else bad.push(`  ${want} -> ${got}` + (t && t.cands && t.cands.length ? `  (conf ${t.conf}; also ${t.cands.slice(1).join(", ")})` : ""));
    }));
    ok += good; n += all;
    console.log(`${file}: ${good}/${all}  (${Math.round(r.ms)} ms)`);
    bad.forEach(l => console.log(l));
  }
  console.log(`\n${ok}/${n} right, ${Math.round(ms)} ms in all`);
  if (v === "1" && ok !== n) failed = true;
  }
  await browser.close();
  server.close();
  process.exitCode = failed ? 1 : 0;
})();

"""Synthetic inventory screen recordings for the video importer, made from the real screenshots
in scripts/inv-tests (their rows stacked into one long list that scrolls inside the panel).

    python scripts/inv-tests/video/make.py KIND FPS CRF [h264|vp9]

KIND: flick (flick, wait, repeat), steady (never stops), fast, momentum (iPhone flicks that
barely stop); add -blur for motion blur. Writes /tmp/inv-video/KIND-FPS-CRF-CODEC.mp4.
Needs Pillow and ffmpeg. Check them with: node scripts/inv-tests/video/run.cjs FILE...
"""
import os, sys, subprocess
from PIL import Image, ImageFilter
T = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "")
OUT = "/tmp/inv-video"
# screenshot, top of each whole row of tiles in it (kept in sync with run.cjs)
SRC = [(T + "mobile-17.webp", [222, 369, 515]), (T + "mobile-16.webp", [213, 359, 506]),
       (T + "mobile-15.webp", [327, 473]), (T + "mobile-14.webp", [337, 484]), (T + "mobile-13.webp", [217, 363, 509])]
X0, X1, PITCH = 280, 1020, 147
VT, VB = 205, 665            # viewport in the panel
rows = []
for f, ys in SRC:
    im = Image.open(f).convert("RGB")
    for y in ys:
        rows.append(im.crop((X0, y - 5, X1, y - 5 + PITCH)))
tall = Image.new("RGB", (X1 - X0, PITCH * len(rows) + 2 * (VB - VT)), (60, 60, 64))
pad = 6
for i, r in enumerate(rows):
    tall.paste(r, (0, pad + i * PITCH))
base = Image.open(T + "mobile-16.webp").convert("RGB")
maxs = pad + PITCH * len(rows) - (VB - VT) + 4

def frame(s, blur=0):
    s = max(0, min(maxs, s))
    im = base.copy()
    if blur > 1:
        acc = None
        n = 4
        for k in range(n):
            ss = int(round(max(0, min(maxs, s - blur / 2 + blur * k / (n - 1)))))
            part = tall.crop((0, ss, X1 - X0, ss + VB - VT))
            acc = part if acc is None else Image.blend(acc, part, 1 / (k + 1))
        im.paste(acc, (X0, VT))
    else:
        s = int(round(s))
        im.paste(tall.crop((0, s, X1 - X0, s + VB - VT)), (X0, VT))
    return im

def ease(u): return 1 - (1 - u) ** 3

def path(kind, fps):
    """scroll offset per frame (and blur in px)"""
    out = []
    if kind == "flick":            # flick ~2 rows, wait, repeat
        s = 0
        for _ in range(int(0.8 * fps)): out.append((0, 0))
        while s < maxs:
            d = min(300, maxs - s); n = int(0.35 * fps)
            for k in range(1, n + 1):
                a = s + d * ease(k / n); b = s + d * ease((k - 1) / n); out.append((a, abs(a - b)))
            s += d
            for _ in range(int(0.7 * fps)): out.append((s, 0))
    elif kind in ("steady", "fast"):   # never stops
        v = 250 if kind == "steady" else 650
        for _ in range(int(0.5 * fps)): out.append((0, 0))
        s = 0
        while s < maxs: s += v / fps; out.append((s, v / fps))
        for _ in range(int(0.5 * fps)): out.append((maxs, 0))
    elif kind == "momentum":       # iOS flicks, barely stopping
        s = 0
        for _ in range(int(0.4 * fps)): out.append((0, 0))
        while s < maxs:
            d = min(420, maxs - s); n = int(0.6 * fps)
            for k in range(1, n + 1):
                a = s + d * ease(k / n); b = s + d * ease((k - 1) / n); out.append((a, abs(a - b)))
            s += d
            for _ in range(int(0.12 * fps)): out.append((s, 0))
    return out

if __name__ == "__main__":
    kind, fps, crf = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    codec = sys.argv[4] if len(sys.argv) > 4 else "h264"
    blur = kind.endswith("-blur"); kind = kind.replace("-blur", "")
    p = [(a, b if blur else 0) for a, b in path(kind, fps)]
    if blur: kind += "-blur"
    name = f"{kind}-{fps}-{crf}-{codec}"
    ext = "mp4" if codec == "h264" else "webm"
    args = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1280x888", "-r", str(fps), "-i", "-"]
    args += (["-c:v", "libx264", "-crf", crf, "-pix_fmt", "yuv420p", "-movflags", "+faststart"] if codec == "h264" else ["-c:v", "libvpx-vp9", "-crf", crf, "-b:v", "0", "-row-mt", "1", "-deadline", "realtime", "-cpu-used", "8"])
    os.makedirs(OUT, exist_ok=True)
    proc = subprocess.Popen(args + [f"{OUT}/{name}.{ext}"], stdin=subprocess.PIPE)
    for s, b in p:
        proc.stdin.write(frame(s, b).crop((0, 0, 1280, 888)).tobytes())
    proc.stdin.close(); proc.wait()
    print(name, len(p) / fps, "s")

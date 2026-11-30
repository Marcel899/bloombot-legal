"""Particle tiles for "Match my banner" (style.css, .hero::after): img/fx/<theme>-a.svg and -b.svg.

Each theme gets two seamless tiles of scattered particles in its own colours: a near
layer (-a, bigger, fewer) and a far layer (-b, small, more). The page moves them at
different speeds, so they look like depth rather than a pattern.

Run after changing a palette:  python3 scripts/build-fx.py
"""
import math
import os
import random

OUT = os.path.join(os.path.dirname(__file__), "..", "img", "fx")
A, B = 420, 260  # tile sizes in px, must match style.css and its keyframes

# theme: (kind, near colours, far colours)
THEMES = {
    "green": ("mote", ["#f4ffb0", "#b6f08c", "#ffffff"], ["#d8ffb0", "#ffffff"]),
    "blue": ("mote", ["#e3ecff", "#8fd8ff", "#ffffff"], ["#bcd6ff", "#ffffff"]),
    "purple": ("mote", ["#f1dcff", "#c79bff", "#ffffff"], ["#dcc0ff", "#ffffff"]),
    "red": ("ember", ["#ffd0b0", "#ff8a6a", "#ffb35c"], ["#ff9a7a", "#ffd0b0"]),
    "orange": ("ember", ["#ffe08a", "#ff9a40", "#ffc65c"], ["#ffb060", "#ffe08a"]),
    "yellow": ("sparkle", ["#fff6c2", "#ffd54a", "#ffffff"], ["#ffe680", "#fff6c2"]),
    "ocean": ("bubble", ["#c8f6ff", "#9ae8ff", "#ffffff"], ["#b8f0ff", "#ffffff"]),
    "candy": ("sprinkle", ["#ff8ad0", "#7fe3ff", "#ffe27a", "#b98bff", "#ffffff"], ["#ffb3de", "#a8f0ff", "#fff0a8"]),
    "night": ("star", ["#ffffff", "#c8d4ff", "#ffe9b0"], ["#ffffff", "#c8d4ff"]),
    "rainbow": ("sprinkle", ["#ff6b6b", "#ffb347", "#ffe066", "#6be08a", "#5fd8ff", "#c08bff"], ["#ffffff", "#ffe066", "#7fd8ff"]),
    "aurora": ("mote", ["#a8ffe0", "#c9b0ff", "#7dffc8"], ["#b8fff0", "#ffffff"]),
    "lava": ("ember", ["#ffe08a", "#ff7a2a", "#ffcf3a", "#ff5a1a"], ["#ff9a40", "#ffcf3a"]),
    "galaxy": ("star", ["#ffffff", "#d9c2ff", "#c8d4ff"], ["#ffffff", "#e6d8ff"]),
    "cosmic": ("star", ["#ffffff", "#ffb8ee", "#9ae8ff", "#d9c2ff"], ["#ffffff", "#ffd6f5", "#cfeeff"]),
    "royal": ("sparkle", ["#fff3c4", "#ffd76a", "#e6c8ff"], ["#ffe9a8", "#ffffff"]),
    "ancient": ("sparkle", ["#fff6d0", "#ffcf4a", "#ffffff"], ["#ffe08a", "#fff6d0"]),
    "xmas": ("flake", ["#ffffff"], ["#ffffff"]),
    "xmasgold": ("flake", ["#fff6c8", "#ffd76a", "#ffffff"], ["#ffffff", "#ffe9a8"]),
}


def shape(kind, x, y, r, col, op, rnd):
    if kind == "flake":
        return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.2f}" fill="{col}" opacity="{op:.2f}" filter="url(#s)"/>'
    if kind == "bubble":
        return (f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * 1.6:.2f}" fill="{col}" fill-opacity="{op * .12:.2f}" '
                f'stroke="{col}" stroke-width="{max(.8, r * .45):.2f}" opacity="{op:.2f}"/>'
                f'<circle cx="{x - r * .55:.1f}" cy="{y - r * .55:.1f}" r="{r * .35:.2f}" fill="#fff" opacity="{op * .8:.2f}"/>')
    if kind == "sprinkle":
        a = rnd.uniform(0, 180)
        return (f'<rect x="{x - r * 1.6:.1f}" y="{y - r * .5:.1f}" width="{r * 3.2:.1f}" height="{r:.1f}" rx="{r * .5:.2f}" '
                f'fill="{col}" opacity="{op:.2f}" transform="rotate({a:.0f} {x:.1f} {y:.1f})"/>')
    if kind == "sparkle" or (kind == "star" and r > 1.9):
        s, t = r * 2.6, r * .5
        d = (f"M{x:.1f} {y - s:.1f}Q{x + t:.1f} {y - t:.1f} {x + s:.1f} {y:.1f}Q{x + t:.1f} {y + t:.1f} {x:.1f} {y + s:.1f}"
             f"Q{x - t:.1f} {y + t:.1f} {x - s:.1f} {y:.1f}Q{x - t:.1f} {y - t:.1f} {x:.1f} {y - s:.1f}Z")
        return f'<path d="{d}" fill="{col}" opacity="{op:.2f}" filter="url(#g)"/>'
    if kind == "ember":
        return (f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * 2.4:.2f}" fill="{col}" opacity="{op * .25:.2f}" filter="url(#g)"/>'
                f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.2f}" fill="{col}" opacity="{op:.2f}"/>')
    # mote / small star: a dot with a soft glow
    return (f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * 2.2:.2f}" fill="{col}" opacity="{op * .22:.2f}"/>'
            f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.2f}" fill="{col}" opacity="{op:.2f}"/>')


def tile(name, kind, cols, size, count, rmin, rmax, omin, omax, seed):
    rnd = random.Random(seed)
    parts = []
    # spread points with a little jitter on a loose grid, so nothing clumps or leaves holes
    n = math.ceil(math.sqrt(count))
    cell = size / n
    cells = [(i, j) for i in range(n) for j in range(n)]
    rnd.shuffle(cells)
    for i, j in cells[:count]:
        x = (i + rnd.uniform(.15, .85)) * cell
        y = (j + rnd.uniform(.15, .85)) * cell
        r = rnd.uniform(rmin, rmax)
        col = rnd.choice(cols)
        op = rnd.uniform(omin, omax)
        p = shape(kind, x, y, r, col, op, rnd)
        parts.append(p)
        # repeat what crosses an edge on the other side, so the tile is seamless
        for dx in (-size, 0, size):
            for dy in (-size, 0, size):
                if (dx or dy) and -12 < x + dx < size + 12 and -12 < y + dy < size + 12:
                    parts.append(f'<g transform="translate({dx} {dy})">{p}</g>')
    defs = ('<defs><filter id="g" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="1.2"/>'
            '<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
            '<filter id="s" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation=".5"/></filter></defs>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">'
           + defs + "".join(parts) + "</svg>")
    with open(os.path.join(OUT, name), "w") as f:
        f.write(svg)


def main():
    os.makedirs(OUT, exist_ok=True)
    for i, (theme, (kind, near, far)) in enumerate(THEMES.items()):
        big = {"flake": (2.2, 3.6), "bubble": (2.2, 3.6), "sprinkle": (1.6, 2.4), "sparkle": (1.6, 2.6), "star": (1.2, 2.4)}.get(kind, (1.4, 2.4))
        tile(f"{theme}-a.svg", kind, near, A, 8, *big, .6, .95, seed=1000 + i)
        small = {"flake": (1.1, 1.9), "bubble": (1.2, 2), "sprinkle": (1, 1.5), "sparkle": (.9, 1.5)}.get(kind, (.6, 1.2))
        tile(f"{theme}-b.svg", "mote" if kind in ("sparkle", "star", "ember") else kind, far, B, 6, *small, .3, .65, seed=2000 + i)
    print("wrote", len(THEMES) * 2, "tiles to", os.path.normpath(OUT))


if __name__ == "__main__":
    main()

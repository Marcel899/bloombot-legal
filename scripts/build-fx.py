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
A, B = 900, 600  # tile sizes in px, must match style.css and its keyframes (big, so the repeat isn't seen)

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
    "royal": ("sparkle", ["#fff3c4", "#ffd76a", "#ffc2a8"], ["#ffe9a8", "#ffffff"]),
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


def scatter(rnd, w, h, count):
    """Random points with a minimum gap (Poisson-disc on a torus), so the tile wraps without seams,
    nothing clumps and nothing lines up in rows."""
    gap = math.sqrt(w * h / count) * .62
    pts = []
    for _ in range(count * 400):
        if len(pts) >= count:
            break
        x, y = rnd.uniform(0, w), rnd.uniform(0, h)
        if all(min(abs(x - a), w - abs(x - a)) ** 2 + min(abs(y - b), h - abs(y - b)) ** 2 >= gap * gap for a, b in pts):
            pts.append((x, y))
    return pts


def wrap(parts, p, x, y, w, h, m=14):
    """The shape, plus copies on the far side of any edge it crosses: a seamless tile."""
    parts.append(p)
    for dx in (-w, 0, w):
        for dy in (-h, 0, h):
            if (dx or dy) and -m < x + dx < w + m and -m < y + dy < h + m:
                parts.append(f'<g transform="translate({dx} {dy})">{p}</g>')


DEFS = ('<defs><filter id="g" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="1.2"/>'
        '<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>'
        '<filter id="s" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation=".5"/></filter></defs>')


def write(name, w, h, parts):
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
           + DEFS + "".join(parts) + "</svg>")
    with open(os.path.join(OUT, name), "w") as f:
        f.write(svg)


def tile(name, kind, cols, size, count, rmin, rmax, omin, omax, seed):
    rnd = random.Random(seed)
    parts = []
    for x, y in scatter(rnd, size, size, count):
        r = rnd.uniform(rmin, rmax)
        wrap(parts, shape(kind, x, y, r, rnd.choice(cols), rnd.uniform(omin, omax), rnd), x, y, size, size)
    write(name, size, size, parts)


def star_tile(name, w, h, count, cols, sparkles, seed, rmin=.35, rmax=1.25):
    """Stars for the Galaxy and Cosmic banners: tiny dots with a soft glow, a few 4-point
    sparkles; about a third of them twinkle (SVG animation, so no script is needed)."""
    rnd = random.Random(seed)
    parts = []
    pts = scatter(rnd, w, h, count + sparkles)
    rnd.shuffle(pts)
    for n, (x, y) in enumerate(pts):
        col = rnd.choice(cols)
        op = rnd.uniform(.45, 1)
        tw = ""
        if n < sparkles or rnd.random() < .33:
            lo = op * rnd.uniform(.12, .35)
            tw = (f'<animate attributeName="opacity" values="{op:.2f};{lo:.2f};{op:.2f}" dur="{rnd.uniform(2.2, 5.5):.1f}s" '
                  f'begin="{rnd.uniform(0, 5):.1f}s" repeatCount="indefinite"/>')
        if n < sparkles:
            s, t = rnd.uniform(3.4, 5.2), .55
            d = (f"M{x:.1f} {y - s:.1f}Q{x + t:.1f} {y - t:.1f} {x + s:.1f} {y:.1f}Q{x + t:.1f} {y + t:.1f} {x:.1f} {y + s:.1f}"
                 f"Q{x - t:.1f} {y + t:.1f} {x - s:.1f} {y:.1f}Q{x - t:.1f} {y - t:.1f} {x:.1f} {y - s:.1f}Z")
            p = f'<g opacity="{op:.2f}">{tw}<path d="{d}" fill="{col}" filter="url(#g)"/><circle cx="{x:.1f}" cy="{y:.1f}" r="1" fill="#fff"/></g>'
        else:
            r = rnd.uniform(rmin, rmax) ** 1.4  # mostly tiny, a few brighter
            p = (f'<g opacity="{op:.2f}">{tw}<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * 2.6:.2f}" fill="{col}" opacity=".18"/>'
                 f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{max(.35, r):.2f}" fill="{col}"/></g>')
        wrap(parts, p, x, y, w, h)
    write(name, w, h, parts)


def shooting_stars(name, w=800, h=140):
    """Shooting stars for the Cosmic banner: a bright head with a soft glow and a tapered,
    tinted tail. Each has its own angle and timing, so they rarely cross at once (SVG animation)."""
    stars = [  # x, y, angle, tail length, travel, cycle (s), start..end of the cycle, begin (s), tint
        (-60, 6, 13, 140, 980, 9, .30, .45, .5, "#ffd6f5"),
        (260, -16, 24, 95, 560, 13, .55, .67, 3, "#bfeaff"),
        (-90, 44, 8, 170, 1020, 17, .10, .25, 7, "#e2ccff"),
    ]
    defs, groups = [], []
    for i, (x, y, ang, tail, travel, dur, a, b, begin, tint) in enumerate(stars):
        defs.append(f'<linearGradient id="t{i}" gradientUnits="userSpaceOnUse" x1="-{tail}" y1="0" x2="0" y2="0">'
                    f'<stop offset="0" stop-color="{tint}" stop-opacity="0"/><stop offset=".65" stop-color="{tint}" stop-opacity=".45"/>'
                    f'<stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient>')
        fade_in, fade_out = a + (b - a) * .15, b - (b - a) * .25
        groups.append(
            f'<g transform="translate({x} {y}) rotate({ang})"><g opacity="0">'
            f'<animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;{a:.3f};{fade_in:.3f};{fade_out:.3f};{b:.3f};1" '
            f'dur="{dur}s" begin="{begin}s" repeatCount="indefinite"/>'
            f'<animateTransform attributeName="transform" type="translate" values="0 0;0 0;{travel} 0;{travel} 0" keyTimes="0;{a:.3f};{b:.3f};1" '
            f'dur="{dur}s" begin="{begin}s" repeatCount="indefinite"/>'
            f'<line x1="-{tail}" y1="0" x2="0" y2="0" stroke="url(#t{i})" stroke-width="5" stroke-linecap="round" opacity=".35" filter="url(#b)"/>'
            f'<line x1="-{tail}" y1="0" x2="0" y2="0" stroke="url(#t{i})" stroke-width="1.7" stroke-linecap="round"/>'
            f'<circle r="3.4" fill="{tint}" opacity=".55" filter="url(#b)"/><circle r="1.5" fill="#fff"/></g></g>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMid slice">'
           '<defs><filter id="b" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="1.6"/></filter>'
           + "".join(defs) + "</defs>" + "".join(groups) + "</svg>")
    with open(os.path.join(OUT, name), "w") as f:
        f.write(svg)


def main():
    os.makedirs(OUT, exist_ok=True)
    for i, (theme, (kind, near, far)) in enumerate(THEMES.items()):
        big = {"flake": (2.2, 3.6), "bubble": (2.2, 3.6), "sprinkle": (1.6, 2.4), "sparkle": (1.6, 2.6), "star": (1.2, 2.4)}.get(kind, (1.4, 2.4))
        tile(f"{theme}-a.svg", kind, near, A, 34, *big, .6, .95, seed=1000 + i)
        small = {"flake": (1.1, 1.9), "bubble": (1.2, 2), "sprinkle": (1, 1.5), "sparkle": (.9, 1.5)}.get(kind, (.6, 1.2))
        tile(f"{theme}-b.svg", "mote" if kind in ("sparkle", "star", "ember") else kind, far, B, 30, *small, .3, .65, seed=2000 + i)
    # banner stars (style.css .pban[data-banner=cosmic|galaxy]): a near and a far layer each
    star_tile("ban-cosmic-a.svg", 360, 240, 26, ["#ffffff", "#ffd6f5", "#cfeeff", "#ffffff"], 4, seed=31)
    star_tile("ban-cosmic-b.svg", 280, 200, 46, ["#ffffff", "#e6d8ff", "#bfe8ff"], 0, seed=32, rmin=.3, rmax=.8)
    star_tile("ban-galaxy-a.svg", 340, 220, 22, ["#ffffff", "#e6d8ff", "#ffffff"], 3, seed=41)
    star_tile("ban-galaxy-b.svg", 260, 200, 36, ["#ffffff", "#d9c2ff"], 0, seed=42, rmin=.3, rmax=.8)
    shooting_stars("ban-cosmic-shoot.svg")
    print("wrote", len(THEMES) * 2 + 5, "files to", os.path.normpath(OUT))


if __name__ == "__main__":
    main()

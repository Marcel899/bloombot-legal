"""Builds data/inv-refs.json: the icon fingerprints the screenshot importer
(js/inv-scan.js) compares inventory tiles against.

Pictures in scripts/inv-extra/ (cut from real screenshots, named after the item) are added
too, for items whose GTDCDN art is not what the game shows.

Run again when new units come out:
    git clone --depth 1 https://github.com/andero2003/GTDCDN /tmp/GTDCDN
    python scripts/build-inv-refs.py /tmp/GTDCDN [path/to/Bloombot/assets/unit_icons]

Each icon becomes a G x G grid of cells. A cell holds the colour already
multiplied by its opacity, plus the opacity, so the page can lay it over the
tile's own background colour (purple for units, gold for gifts) before comparing.
"""
import base64
import json
import os
import sys

from PIL import Image

G = 16
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# GTDCDN gift pictures -> the name the value list uses
GIFTS = {
    "dp_gd_sandbox": "Sandbox Mode",
    "dp_gd_double_seeds": "x2 Seeds Gift",
    "dp_gd_double_candycorns": "x2 Candy Corn",
    "dp_gd_double_christmasgifts": "x2 Presents",
    "dp_gd_gamespeed_3": "x3 Game Speed Gift",
    "dp_gd_vip": "VIP Gift",
    "dp_gd_units_equipped_1": "+1 Equipped Unit Gift",
    "dp_gd_more_storage": "Extra Unit Storage Gift",
    "dp_gd_double_tickets": "x2 Golden Tickets Gift",
    "dp_gd_unit_golem": "Golem Gift",
    "dp_gd_double_eastereggs": "x2 Easter Eggs Gift",
    "dp_gd_double_luckyblocks": "x2 Lucky Blocks Gift",
    "dp_gd_double_spacegems": "x2 Space Gems Gift",
    "dp_gd_double_traittokens": "x2 Trait Tokens Gift",
    "dp_gd_auto_trait_roll": "Auto Trait Roll Gift",
}
# what the game writes on a gift tile, when it differs from the value-list name
GIFT_LABELS = {
    "Sandbox Mode": "Sandbox Mode GIFT",
    "x2 Seeds Gift": "x2 Seeds GIFT",
    "x2 Candy Corn": "x2 Candy GIFT",
    "x2 Presents": "x2 Presents GIFT",
    "x3 Game Speed Gift": "x3 Game Speed GIFT",
}

# names the game shows on a tile that differ from GTDCDN's: the same picture under that name too,
# so the label reads. js/inv-import.js maps them back to the value-list name (NAME_ALIASES there).
GAME_NAMES = {
    "Luminabell": ["Luminalily"],   # the tester build (2026-12-04) labels it Luminalily
}


def cells(path):
    im = Image.open(path).convert("RGBA")
    # premultiply, then area-average down to G x G
    r, g, b, a = im.split()
    from PIL import ImageChops
    pm = Image.merge("RGBA", (ImageChops.multiply(r, a), ImageChops.multiply(g, a), ImageChops.multiply(b, a), a))
    small = pm.resize((G, G), Image.BOX)
    return bytes(small.tobytes())


def main():
    cdn = sys.argv[1] if len(sys.argv) > 1 else "/tmp/GTDCDN"
    local = sys.argv[2] if len(sys.argv) > 2 else None
    units = json.load(open(os.path.join(cdn, "units.json"), encoding="utf-8"))
    items, data = [], bytearray()
    seen = set()

    def add(name, kind, path, label=None):
        px = cells(path)
        key = (name, px)
        if key in seen:
            return
        seen.add(key)
        it = {"n": name, "k": kind}
        if label:
            it["l"] = label
        items.append(it)
        data.extend(px)

    for u in units:
        name, uid = (u.get("Name") or "").strip(), u.get("ID") or ""
        path = os.path.join(cdn, "images", uid + ".png")
        if name and os.path.exists(path):
            add(name, "u", path)
    for stem, name in GIFTS.items():
        path = os.path.join(cdn, "images", stem + ".png")
        if os.path.exists(path):
            add(name, "g", path, GIFT_LABELS.get(name, name.replace(" Gift", " GIFT")))
    # in-game pictures for items whose GTDCDN art differs from what the game shows
    extra = os.path.join(ROOT, "scripts", "inv-extra")
    gift_names = set(GIFTS.values())
    if os.path.isdir(extra):
        import re
        for f in sorted(os.listdir(extra)):
            if f.lower().endswith(".png"):
                name = re.sub(r"_\d+$", "", f[:-4])
                kind = "g" if name in gift_names else "u"
                add(name, kind, os.path.join(extra, f), GIFT_LABELS.get(name, name.replace(" Gift", " GIFT")) if kind == "g" else None)
    if local and os.path.isdir(local):
        import re
        for f in sorted(os.listdir(local)):
            if f.lower().endswith(".png"):
                name = re.sub(r"_V\d+$", "", f[:-4], flags=re.I).replace("_", " ")
                add(name, "u", os.path.join(local, f))

    for name, alts in GAME_NAMES.items():
        for i, it in enumerate(list(items)):
            if it["n"] == name and it["k"] == "u":
                px = bytes(data[i * G * G * 4:(i + 1) * G * G * 4])
                for alt in alts:
                    if (alt, px) not in seen:
                        seen.add((alt, px))
                        items.append({"n": alt, "k": "u"})
                        data.extend(px)

    out = {"v": 1, "g": G, "items": items, "px": base64.b64encode(bytes(data)).decode()}
    path = os.path.join(ROOT, "data", "inv-refs.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, separators=(",", ":"))
    print(len(items), "icons,", os.path.getsize(path) // 1024, "KB ->", path)


if __name__ == "__main__":
    main()

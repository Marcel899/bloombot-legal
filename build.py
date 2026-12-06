"""Builds the site pages from src/*.html. Run: python3 build.py"""
import hashlib
import re

VER = hashlib.md5(open("style.css", "rb").read()).hexdigest()[:8]
SUPPORT = "https://discord.gg/tGuXfcJxwf"
BASE = "https://bloombot-gtd.vercel.app/"
UPDATED = "4 December 2026"
CLIENT_ID = "1510660385517211820"
# Bot permissions: view/send/history, embeds, files, reactions, external emojis, manage messages,
# manage webhooks (trade ads), manage server (invite tracking), threads, timeout members.
INVITE = f"https://discord.com/oauth2/authorize?client_id={CLIENT_ID}&permissions=1374926793824&integration_type=0&scope=bot+applications.commands"
SUPABASE_URL = "https://rkzgsndfzzgezoltddvx.supabase.co"
SUPABASE_KEY = "sb_publishable_CfTjHiYYCGqLZMlgpiKN-Q_m7JNITb5"  # public key, reads are limited by row level security
import json as _json
HOME_LD = '<script type="application/ld+json">' + _json.dumps([
    {"@context": "https://schema.org", "@type": "WebSite", "name": "Bloombot", "url": BASE,
     "description": "Garden Tower Defense trading bot: trade ads, live values, trade calculator and strategies."},
    {"@context": "https://schema.org", "@type": "SoftwareApplication", "name": "Bloombot",
     "applicationCategory": "GameApplication", "operatingSystem": "Discord", "url": BASE,
     "image": BASE + "img/logo.png", "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
     "description": "Discord bot for Roblox Garden Tower Defense traders: global trade ads, live unit values, trade checks and wishlists."},
]).replace("<", "\\u003c") + "</script>\n"
KEYWORDS = ("Garden Tower Defense, GTD, Roblox, Discord bot, GTD Discord, Garden Tower Defense Discord, "
            "GTD values, Garden Tower Defense values, GTD trading, GTD trade ads, value list, Bloombot")
PAGE_KW = {
    "values.html": "GTD value list, Garden Tower Defense value list, unit values, gamepass values, demand, value trends",
    "calculator.html": "GTD trade calculator, Garden Tower Defense trade calculator, win or loss, WFL, fair trade",
    "levels.html": "Bloombot levels, GTD Discord bot XP, rank perks, XP tasks, Garden Tower Defense trading rank",
    "farm.html": "GTD seeds per hour, Garden Tower Defense fertilizer per hour, farm calculator, best farming, seeds calculator, fertilizer calculator, grind time",
    "crates.html": "GTD crate calculator, Garden Tower Defense summon calculator, drop chance, summon odds, pity, luck, how many summons, Skull Summon, Classic Summon",
    "trades.html": "GTD trade ads, Garden Tower Defense trading server, trade ads, LF NLF",
    "strategies.html": "GTD strategies, Garden Tower Defense strategy, best units, meta units, loadouts, map guides",
    "features.html": "Discord trading bot, Roblox trading bot, slash commands, wishlist, trade check",
}
# Pages Google should list (profile, dashboard and 404 are noindex).
SITEMAP = ["", "features.html", "trades.html", "values.html", "dps.html", "calculator.html", "crates.html", "farm.html", "levels.html", "strategies.html", "news.html", "gtd-news.html", "privacy.html", "terms.html", "intents.html"]
DISCORD_SVG = '<img class="dc" src="img/discord_stud_white.png" alt="">'

HEAD = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="{base}img/og-v2.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:image" content="{base}img/og-v2.jpg">
<meta property="og:url" content="{base}{path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Bloombot">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="{base}{path}">
<meta name="robots" content="{robots}">
<meta name="keywords" content="{keywords}">
<meta name="google-site-verification" content="wgEfTTw4ymFeGxytFVhbK6OwL639P6QfcPRBa0BeqMo">
<meta name="theme-color" content="#13151b">
<meta name="color-scheme" content="dark">
<meta name="darkreader-lock">
<link rel="icon" href="img/favicon.png">
<link rel="preconnect" href="https://rkzgsndfzzgezoltddvx.supabase.co" crossorigin>
<link rel="preload" href="/fonts/nunito-latin-166202.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/fredoka-latin-9591ef.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css?v={ver}">
<script src="js/theme.js?v={themever}"></script>
<script defer src="js/supabase.js?v=2.45.4"></script>
<script defer src="js/captcha.js?v={capver}"></script>
<script defer src="js/app.js?v={appver}"></script>
<script defer src="js/site.js?v={sitever}"></script>
<script defer src="js/giveaway.js?v={gwver}"></script>
<script defer src="js/consent.js?v={ckver}"></script>
<script defer src="js/track.js?v={trver}"></script>
{ld}</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="progress" aria-hidden="true"></div>
<header class="topbar">
<div class="wrap bar">
<a class="mini" href="./"><img class="flower" src="img/flower.png" alt=""><img src="img/logo-sm.webp" alt="Bloombot home" width="126" height="20"></a>
<nav class="links" id="links">{nav}</nav>
<div class="right">
<button class="qs-btn" id="qs" type="button" aria-label="Search the site (Ctrl+K)"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Zm5.4-2.1L21 21"/></svg><span>Search</span><kbd>Ctrl K</kbd></button>
<button class="theme-btn" id="themebtn" type="button" aria-label="Switch to light mode" aria-pressed="false"><img class="i-sun" src="img/sun.png" alt=""><img class="i-moon" src="img/moon.png" alt=""></button>
<a class="brick nb discord add" href="{invite}">{dsvg}<span>Add<span class="wide"> to Discord</span></span></a>
<div class="acct" id="acct"><button class="brick nb dark login-btn" type="button" data-login><img class="dc" src="img/login.png" alt=""><span>Log in</span></button></div>
<button class="burger" id="burger" type="button" aria-label="Menu" aria-expanded="false"><span></span><span></span><span></span></button>
</div>
</div>
</header>
"""

FOOT = """<footer>
<div class="wrap foot">
<div class="foot-top">
<div class="foot-brand">
<a class="foot-mark" href="./"><img class="flower" src="img/flower.png" alt=""><img src="img/logo-sm.webp" alt="Bloombot home" width="126" height="20"></a>
<p>The trading bot for Roblox Garden Tower Defense. Trade ads, live values, calculators and strategies, free in every server.</p>
<div class="foot-cta"><a class="brick discord sm" href="{invite}">{dsvg}Add to Discord</a><a class="brick dark sm" href="{support}"><img src="img/envelope.png" alt="">Support</a></div>
</div>
<nav class="foot-cols" aria-label="Footer">
<div><h2>Tools</h2><a href="values.html">Values</a><a href="dps.html">DPS list</a><a href="calculator.html">Trade calculator</a><a href="crates.html">Crate calculator</a><a href="farm.html">Farm calculator</a><a href="trades.html">Trade ads</a><a href="strategies.html">Strategies</a><a href="levels.html">Levels &amp; perks</a></div>
<div><h2>Bot</h2><a href="./">Home</a><a href="features.html">Features &amp; commands</a><a href="news.html">News</a><a href="gtd-news.html">GTD news</a><a href="dashboard.html">Server dashboard</a><a href="{invite}">Add to Discord</a><a href="{support}">Support server</a></div>
<div><h2>Legal</h2><a href="privacy.html">Privacy Policy</a><a href="terms.html">Terms of Service</a><a href="privacy.html#cookies" data-cookies>Cookie settings</a></div>
</nav>
</div>
<div class="foot-bottom">
<p>Unit values come from the <a href="https://sites.google.com/view/garden-td-values/main-page" target="_blank" rel="noopener">official Garden TD value list</a>. Thanks to its team!</p>
<p>&copy; 2026 Bloombot. A fan-made bot, not affiliated with Discord, Roblox, or the developers of Garden Tower Defense.</p>
</div>
</div>
</footer>
<a class="totop brick dark" href="#" aria-label="Back to top"><img src="img/up.png" alt=""></a>
</body>
</html>
"""


# Text Google can read without running the page's JS: the lists on these pages load
# from the database (or need a login), so without this they look nearly empty.
GUIDES = {
    "values": ("About the GTD value list", [
        ("What is the GTD value list?", "It says what each Garden Tower Defense unit and gamepass is worth in trades. Bloombot copies the official Garden TD value list and adds demand, status and a 30-day trend chart to every unit."),
        ("How often do values change?", "The value list team updates it about every 2 days. Bloombot checks for changes every few minutes, so new prices show up here soon after."),
        ("What do demand and status mean?", "Demand, out of 10, is how much traders want a unit. Status says whether its value is rising, falling or stable."),
        ("Can I check values in Discord?", "Yes. Add Bloombot to your server and use /value with a unit name to see its price, demand and chart."),
    ]),
    "calculator": ("How the trade calculator works", [
        ("How do I check a trade?", "Add units to You give and You get. The calculator adds up both sides with live values from the official Garden TD value list."),
        ("When is a trade fair?", "When both sides are within 5% of each other. A bigger gap makes it a win or a loss for you."),
        ("Can I type a value instead of a unit?", "Yes. Type a number like 4k or 1.5m and it counts as that much value."),
        ("Can I share a trade?", "Copy link saves the exact trade in a link. Copy for Discord gives you text to paste in chat. In Discord, /value-calculator does the same check."),
    ]),
    "trades": ("About Bloombot trade ads", [
        ("What are Bloombot trade ads?", "Garden Tower Defense trade ads posted in any server running Bloombot. Each ad shows up in every other Bloombot server and on this page."),
        ("Why do I need to log in?", "Trade ads are only shown to logged-in users, so traders can see who they are dealing with and reach them."),
        ("How do I post a trade ad?", "Log in and press New trade ad, or use /trade ad in a server with Bloombot. Unit names turn into icons."),
        ("What do LF and NLF mean?", "LF means looking for: the units someone wants. NLF means not looking for: units they will not take."),
    ]),
    "strategies": ("About GTD strategies", [
        ("What strategies are here?", "Garden Tower Defense loadouts, map guides and tips written by players, sorted into meta units, map-specific and general."),
        ("How do I share a strategy?", "Log in, press Share a strategy and fill in four short steps: basics, units, how to play, then share."),
    ]),
    "dps": ("How the DPS list works", [
        ("Where does the DPS come from?", "From the game's own unit stats. Most units come with their base and max DPS from the game. For the rest, Bloombot works it out from damage, attack speed, projectiles, targets and damage over time, with every upgrade applied."),
        ("What do base and max DPS mean?", "Base DPS is the unit just placed, with no upgrades. Max DPS is the unit fully upgraded. The list is ranked by max DPS."),
        ("What is DPS per 1k cash?", "Max DPS for every 1,000 cash spent placing and fully upgrading the unit. A high number means a lot of damage for its price."),
        ("How often does it change?", "Every Saturday night. The ranking then stays the same for the week, and the arrows show how far each unit moved since last week. In Discord, /dps shows the same list."),
    ]),
    "levels": ("About Bloombot levels", [
        ("How do I earn XP?", "Use any Bloombot command (+20 XP, once every 20 seconds, and +100 XP for your first one each day), post trade ads (+50 XP for your first 5 each day) and finish the one-time tasks on this page."),
        ("What do ranks unlock?", "Each rank adds perks in Discord and on this website. You keep every perk from the ranks below yours."),
    ]),
}


def guide(key):
    title, qs = GUIDES[key]
    items = "".join(f'<div class="guide-q"><h3>{q}</h3><p>{a}</p></div>' for q, a in qs)
    return f'<section class="panel guide" aria-labelledby="guide-h"><h2 id="guide-h">{title}</h2><div class="guide-list">{items}</div></section>\n'


def faq_ld(key):
    return '<script type="application/ld+json">' + _json.dumps({
        "@context": "https://schema.org", "@type": "FAQPage",
        "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                       for q, a in GUIDES[key][1]],
    }).replace("<", "\\u003c") + "</script>\n"


NAV = [
    ("v", "values.html", "dollar", "Values", "blue"),
    ("c", "calculator.html", "calculator", "Calculator", "green"),
    ("a", "trades.html", "trading", "Trade ads", "purple"),
    ("s", "strategies.html", "bullseye", "Strategies", "orange"),
    ("f", "features.html", "gem", "Features", "yellow"),
    ("m", "collection.html", "collection", "Collection", "red"),
]
APPVER = hashlib.md5(open("js/app.js", "rb").read()).hexdigest()[:8]
SITEVER = hashlib.md5(open("js/site.js", "rb").read()).hexdigest()[:8]
THEMEVER = hashlib.md5(open("js/theme.js", "rb").read()).hexdigest()[:8]
GWVER = hashlib.md5(open("js/giveaway.js", "rb").read()).hexdigest()[:8]
CKVER = hashlib.md5(open("js/consent.js", "rb").read()).hexdigest()[:8]
TRVER = hashlib.md5(open("js/track.js", "rb").read()).hexdigest()[:8]
CAPVER = hashlib.md5(open("js/captcha.js", "rb").read()).hexdigest()[:8]


def _news_attr():
    posts = globals().get("POSTS")
    return f' data-new="{posts[0]["date"].isoformat()}"' if posts else ""


def page(title, desc, body, cur="", path="", index=True, ld="", kw=""):
    nav = "".join(
        f'<a class="nl{" on g-" + color if key == cur else ""}" data-g="{color}" href="{href}"><img src="img/{icon}.png" alt=""><span>{label}</span></a>'
        for key, href, icon, label, color in NAV)
    kw = kw or PAGE_KW.get(path, "")
    return (HEAD.format(title=title, desc=desc, support=SUPPORT, ver=VER, base=BASE, path=path,
                        invite=INVITE, dsvg=DISCORD_SVG, nav=nav, sburl=SUPABASE_URL, sbkey=SUPABASE_KEY,
                        appver=APPVER, themever=THEMEVER, sitever=SITEVER, gwver=GWVER, ckver=CKVER, trver=TRVER, capver=CAPVER,
                        robots="index, follow, max-image-preview:large" if index else "noindex, follow",
                        ld=ld, keywords=(kw + ", " if kw else "") + KEYWORDS)
            + body + FOOT.replace('<a href="news.html">News</a>', f'<a href="news.html"{_news_attr()}>News</a>', 1).replace("{support}", SUPPORT).replace("{invite}", INVITE).replace("{dsvg}", DISCORD_SVG))


# ── News: blog posts from posts/*.md ─────────────────────────────────────
# To add a post, drop a file named YYYY-MM-DD-slug.md into posts/ with this header:
#   ---
#   title: Post title
#   date: 2026-11-27
#   tag: Update            (Launch, Update, Feature, Event…)
#   icon: gem              (any img/<icon>.png)
#   color: purple          (green, blue, yellow, purple, red, orange)
#   summary: One or two sentences for the cards and link previews.
#   image: img/news/x.webp (optional cover picture for the post, cards and link previews)
#   ---
# Body is Markdown: ## headings, - lists, **bold**, *italic*, `code`, [links](url),
# ![pictures](img/...), > quotes, -# small print, and :icon: for any img/<icon>.png.
# Then run python3 build.py: it writes news.html, news/<slug>.html, news/feed.xml and the home cards.
import html as _html
import os
import glob as _glob
import datetime as _dt


def _md_inline(t):
    t = _html.escape(t, quote=False)
    codes = []
    t = re.sub(r"`([^`]+)`", lambda m: codes.append(m.group(1)) or f"\x00{len(codes) - 1}\x00", t)
    t = re.sub(r"!\[([^\]]*)\]\(([^)\s]+)\)", lambda m: f'<img class="nw-pic" src="{m.group(2)}" alt="{m.group(1)}" loading="lazy" decoding="async">', t)
    t = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: f'<a href="{m.group(2)}"' + (' target="_blank" rel="noopener"' if m.group(2).startswith("http") else "") + f">{m.group(1)}</a>", t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    t = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", t)

    def ico(m):
        n = m.group(1)
        if n == "trading" or os.path.exists(f"img/{n}.png"):
            return f'<img class="nw-ico" src="img/{n}.png" alt="">'
        # also the site's webp emojis: :luck: (img/luck.webp), :tickets: (img/cur/tickets-2.webp), :drop: (img/e/drop.webp)
        for f in (f"img/{n}.webp", f"img/cur/{n}.webp", f"img/cur/{n}-2.webp", f"img/e/{n}.webp"):
            if os.path.exists(f):
                return f'<img class="nw-ico" src="{f}" alt="">'
        return m.group(0)
    t = re.sub(r":([a-z0-9_]+):", ico, t)
    return re.sub(r"\x00(\d+)\x00", lambda m: f"<code>{codes[int(m.group(1))]}</code>", t)


def _md(src):
    out, para, items, quote = [], [], [], []

    def flush():
        if para:
            out.append("<p>" + _md_inline(" ".join(para)) + "</p>")
            para.clear()
        if items:
            out.append("<ul>" + "".join(f"<li>{_md_inline(i)}</li>" for i in items) + "</ul>")
            items.clear()
        if quote:
            out.append("<blockquote><p>" + _md_inline(" ".join(quote)) + "</p></blockquote>")
            quote.clear()
    for line in src.splitlines():
        s = line.strip()
        if not s:
            flush()
        elif s.startswith("-# "):
            flush()
            out.append(f'<p class="nw-small">{_md_inline(s[3:])}</p>')
        elif m := re.match(r"(#{2,3}) (.+)", s):
            flush()
            lvl = len(m.group(1))
            hid = re.sub(r"[^a-z0-9]+", "-", m.group(2).lower()).strip("-")
            out.append(f'<h{lvl} id="{hid}">{_md_inline(m.group(2))}</h{lvl}>')
        elif s.startswith(("- ", "* ")):
            if para or quote:
                flush()
            items.append(s[2:])
        elif s.startswith("> "):
            if para or items:
                flush()
            quote.append(s[2:])
        elif items and line.startswith("  "):
            items[-1] += " " + s
        else:
            if items or quote:
                flush()
            para.append(s)
    flush()
    return "\n".join(out)


def _load_posts():
    posts = []
    for f in sorted(_glob.glob("posts/*.md")):
        raw = open(f, encoding="utf-8").read()
        m = re.match(r"---\n(.*?)\n---\n(.*)", raw, re.S)
        if not m:
            raise SystemExit(f"{f}: missing the --- header")
        meta = {}
        for ln in m.group(1).splitlines():
            k, _, v = ln.partition(":")
            v = v.strip()
            if len(v) > 1 and v[0] == v[-1] and v[0] in "\"'":
                v = v[1:-1]
            meta[k.strip()] = v
        name = os.path.basename(f)[:-3]
        slug = re.sub(r"^\d{4}-\d{2}-\d{2}-", "", name)
        date = _dt.date.fromisoformat(meta.get("date") or name[:10])
        if meta.get("draft", "").lower() in ("yes", "true"):
            continue
        body = m.group(2)
        words = len(re.findall(r"\w+", body))
        posts.append({
            "slug": slug, "title": meta["title"], "date": date, "tag": meta.get("tag", "News"),
            "icon": meta.get("icon", "news"), "color": meta.get("color", "green"),
            "summary": meta.get("summary", ""), "html": _md(body), "mins": max(1, round(words / 200)),
            "image": meta.get("image", ""),
            "sec": "gtd" if meta.get("section", "").lower() == "gtd" else "bloombot",
            "url": f"news/{slug}.html",
        })
    posts.sort(key=lambda p: (p["date"], p["slug"]), reverse=True)
    return posts


POSTS = _load_posts()


TAG_ICONS = {"codes": "gem", "event": "gift", "notice": "warning", "launch": "tag_rocket", "update": "tag_refresh", "feature": "tag_feature"}


# The two news pages: Bloombot's own news and Garden Tower Defense (game) news.
NEWS_SECS = {
    "bloombot": ("news.html", "Bloombot news", "Updates, new features and announcements from the Bloombot team.",
                 "News · Bloombot", "Bloombot news: website updates, new features and announcements for the Garden Tower Defense trading bot.",
                 "Bloombot news, Bloombot updates, patch notes"),
    "gtd": ("gtd-news.html", "GTD news", "Garden Tower Defense updates, events and codes, in one place.",
            "GTD news · Garden Tower Defense updates and codes · Bloombot", "Garden Tower Defense news: game updates, events, new units and codes for Roblox GTD.",
            "GTD news, Garden Tower Defense news, GTD update, Garden Tower Defense update, GTD codes, Garden Tower Defense codes"),
}


# GTD update posts look like the in-game Update Log: each "## Heading" + list is a coloured
# section bar with beige rows. The colour follows what the section is about.
UL_KINDS = [
    (r"code", "purple", "news_codes"), (r"new units?|limited", "pink", "wish_star"), (r"boost", "orange", "lightning"),
    (r"coming|next week|soon", "teal", "clock"), (r"fix", "brown", "report"), (r"quality", "brown", "gear"), (r"gameplay", "brown", "dollar"), (r"ui improve", "brown", "calculator"),
    (r"balanc", "brown", "scale"), (r"other|changes?$|heads up|what (?:happened|the team)", "brown", "gear"),
]


def _ulog(html):
    parts = re.split(r'(<h2 id="[^"]+">.*?</h2>)', html)
    out = []
    if parts[0].strip():
        out.append(f'<div class="ul-intro">{parts[0]}</div>')
    for i in range(1, len(parts), 2):
        head, rest = parts[i], parts[i + 1] if i + 1 < len(parts) else ""
        text = re.sub(r"<[^>]+>", "", head).lower()
        color, icon = "blue", "tag_rocket"
        for pat, c, ic in UL_KINDS:
            if re.search(pat, text):
                color, icon = c, ic
                break
        tail = ""
        m = re.search(r'\n?<p class="nw-small">.*$', rest, re.S)   # the "From the official notes" line ends the log
        if m:
            rest, tail = rest[:m.start()], rest[m.start():]
        if color == "purple":   # codes as purple chips
            rest = re.sub(r"<li><code>([^<]+)</code>:?\s*(.*?)</li>", r'<li class="ul-code"><code>\1</code><span>\2</span></li>', rest)
        head = head.replace('">', f'"><img src="img/{icon}.png" alt="">', 1)
        out.append(f'<section class="ul-sec ul-{color}">{head}<div class="ul-rows">{rest}</div></section>{tail}')
    return "\n".join(out)


def _tag(p):
    t = TAG_ICONS.get(p["tag"].lower(), "news")
    return f'<span class="nw-tag"><img src="img/{t}.png" alt="">{_html.escape(p["tag"])}</span>'


def _nice_date(d):
    return f"{d.day} {d.strftime('%B %Y')}"


def news_card(p, big=False, covers=True):
    e = _html.escape
    cover = (f'<img class="nw-cover" src="{e(p["image"])}" alt="" loading="lazy" decoding="async">' if p["image"] and covers else "")
    return (f'<a class="tile nw-card{" big" if big else ""}{" has-cover" if cover else ""}" href="{p["url"]}" data-tag="{e(p["tag"].lower())}">'
            f'{cover}<span class="nw-band weld g-{p["color"]}"><img src="img/{p["icon"]}.png" alt="">{_tag(p)}</span>'
            f'<span class="nw-cb"><span class="nw-when"><time datetime="{p["date"].isoformat()}">{_nice_date(p["date"])}</time><span aria-hidden="true">·</span><span>{p["mins"]} min read</span></span>'
            f'<strong class="nw-ct">{e(p["title"])}</strong><span class="nw-cs">{e(p["summary"])}</span>'
            f'<span class="more">Read{" the post" if big else ""} &rarr;</span></span></a>')


def news_row(p):
    e = _html.escape
    t = TAG_ICONS.get(p["tag"].lower(), "news")
    return (f'<a class="tile nw-card nw-row" href="{p["url"]}" data-tag="{e(p["tag"].lower())}">'
            f'<span class="nw-band weld g-{p["color"]}"><img src="img/{p["icon"]}.png" alt=""></span>'
            f'<span class="nw-cb"><strong class="nw-ct">{e(p["title"])}</strong>'
            f'<span class="nw-when"><img src="img/{t}.png" alt="">{e(p["tag"])}<span aria-hidden="true">·</span><time datetime="{p["date"].isoformat()}">{_nice_date(p["date"])}</time></span></span>'
            f'<svg class="nw-go" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="m9 5 7 7-7 7"/></svg></a>')


SPY = ""


def hero(icon, h1, sub, art):
    from PIL import Image as _Img
    aw, ah = _Img.open(f"img/{art}.webp").size   # reserves the title's space while it loads
    return f"""<section class="hero">
<div class="wrap hero-in">
<h1 class="stud-title"><img class="hero-icon" src="img/{icon}.png" alt=""><img class="title-art" src="img/{art}.webp" alt="{h1}" width="{aw}" height="{ah}" decoding="async"></h1>
<p class="sub">{sub}</p>
</div>
</section>
"""


COLORS = ["green", "blue", "yellow", "purple", "red", "orange"]


def doc(src, icon, h1, sub, title, desc, cur, art):
    body = open(f"src/{src}.html").read()
    if src == "intents":
        items = re.findall(r'<article class="panel" id="([^"]+)">\s*<h2 class="sec[^"]*"><img[^>]*>(.*?)</h2>', body)
        main = body
    else:
        items = []

        def rep(m):
            text = m.group(2)
            items.append((m.group(1), re.sub(r"^\d+\.\s*", "", text)))
            num, _, rest = text.partition(". ")
            return f'<h2 id="{m.group(1)}" class="weld g-{COLORS[(int(num) - 1) % len(COLORS)]}"><span class="num">{num}</span><span>{rest}</span><a class="anchor" href="#{m.group(1)}" aria-label="Link to this section">#</a></h2>'
        body = re.sub(r'<h2 id="([^"]+)">(.*?)</h2>', rep, body)
        main = f'<article class="panel">\n{body}</article>\n'
    toc = "".join(f'<li><a href="#{i}">{t}</a></li>' for i, t in items)
    out = (hero(icon, h1, sub, art)
           + f'<main class="wrap doc" id="main">\n<details class="mtoc"><summary class="weld g-yellow">On this page</summary><ul>{toc}</ul></details>\n<aside class="side"><div class="toc-box"><p class="weld g-yellow">On this page</p><ul>{toc}</ul></div></aside>\n'
           + f'<div class="content">\n{main}</div>\n</main>\n' + SPY)
    open(f"{src}.html", "w").write(page(title, desc, out, cur, f"{src}.html"))


doc("privacy", "shield", "Privacy Policy", f"Last updated {UPDATED}",
    "Bloombot Privacy Policy", "What data the Bloombot Discord bot collects and how it is used.", "p", "t_privacy")
doc("terms", "scale", "Terms of Service", f"Last updated {UPDATED}",
    "Bloombot Terms of Service", "The rules for using the Bloombot Discord bot.", "t", "t_terms")
doc("intents", "gear", "How Bloombot uses intents", "How Bloombot uses the Message Content and Server Members intents, with screenshots",
    "Bloombot Intent Use Cases", "Screenshots showing how Bloombot uses the Message Content and Server Members intents.", "", "t_intents")

# Home tools grid: icon, title, short label (phones), one line, page, icon colour
TOOLS = [
    ("trading", "Trade ads", "Trade ads", "Post once, reach every server.", "trades.html", "green"),
    ("dollar", "Values", "Values", "Live value, demand and trend.", "values.html", "blue"),
    ("calculator", "Trade calculator", "Calculator", "Win, fair or loss in seconds.", "calculator.html", "yellow"),
    ("collection", "My collection", "Collection", "Track your units and their worth.", "collection.html", "red"),
    ("bullseye", "Strategies", "Strategies", "Loadouts and map guides.", "strategies.html", "purple"),
    ("crate", "Crate calculator", "Crates", "Your real odds per crate.", "crates.html", "orange"),
    ("lightning", "DPS list", "DPS list", "Every unit ranked by damage.", "dps.html", "blue"),
    ("medal_gold", "Levels & perks", "Levels", "Earn XP, unlock ranks and banners.", "levels.html", "green"),
]
TILE_GO = '<svg class="tgo" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" d="m9 5 7 7-7 7"/></svg>'
tiles = "".join(f'<a class="tile tool" href="{u}"><span class="tl-ic g-{c}"><img src="img/{i}.png" alt="" width="28" height="28"></span>'
                f'<span class="tl-b"><strong class="tl-h">{h.replace("&", "&amp;")}{TILE_GO}</strong><span class="tl-s" aria-hidden="true">{sh}</span><span class="tl-p">{p}</span></span></a>'
                for i, h, sh, p, u, c in TOOLS)


def dc_msg(body, time="Today at 17:13"):
    return (f'<div class="dmsg"><img class="dav" src="img/flower.png" alt=""><div class="dbody">'
            f'<div class="dname"><strong>Bloombot</strong><span class="dapp">APP</span><span class="dtime">{time}</span></div>{body}</div></div>')


def unit(n, label):
    return f'<span class="dunit"><img src="img/units/{n}.webp" alt="">{label}</span>'


DEMOS = [
    ("post", "Post once", "img/trading.png",
     dc_msg('<div class="demb g-bar-purple"><p class="dtitle"><img src="img/trading.png" alt="">Trade Ad</p>'
            f'<p>{unit("grim_gardener", "Grim Gardener")} for {unit("coffinroot", "Coffinroot")} + add</p>'
            '<p class="dmeta"><b>Trader:</b> <span class="dping">@you</span><br><b>Roblox:</b> <span class="dlink">your_name</span></p></div>'
            '<p class="dok"><img src="img/win.png" alt=""><span>Your trade ad was posted to <b>26 servers</b>.</span></p>', "Today at 16:58")),
    ("wish", "Wishlist DMs", "img/wish_star.png",
     dc_msg('<div class="demb g-bar-yellow"><p class="dtitle"><img src="img/wish_star.png" alt="">Wishlist match</p>'
            f'<p>{unit("grim_gardener", "Grim Gardener")} is offered in a new trade ad.</p>'
            f'<p class="dquote">{unit("witchleaf", "Witchleaf")} and {unit("ghost_pepper", "Ghost Pepper")} for offers</p>'
            '<p class="dmeta"><b>Trader:</b> <span class="dping">@gardenpro</span></p>'
            '<span class="dbtn"><img src="img/wish_star.png" alt="">Remove Grim Gardener</span></div>')),
    ("check", "Trade checks", "img/scale.png",
     dc_msg('<div class="demb g-bar-green"><p class="dtitle"><img src="img/scale.png" alt="">Trade check</p>'
            f'<div class="dsides"><div><em>You give</em>{unit("witchleaf", "Witchleaf")}{unit("ghost_pepper", "Ghost Pepper")}</div>'
            f'<div><em>You get</em>{unit("grim_gardener", "Grim Gardener")}</div></div>'
            '<p class="dverdict"><img src="img/win.png" alt=""><b>Win</b> &middot; you get about 18% more value</p></div>', "Today at 17:20")),
]
demo_tabs = "".join(f'<button type="button" role="tab" class="dtab{" on" if i == 0 else ""}" data-d="{k}" aria-selected="{"true" if i == 0 else "false"}"><img src="{ic}" alt="">{t}</button>' for i, (k, t, ic, _) in enumerate(DEMOS))
demo_panes = "".join(f'<div class="dpane" data-d="{k}" role="tabpanel"{"" if i == 0 else " hidden"}>{m}</div>' for i, (k, t, ic, m) in enumerate(DEMOS))

# ── Advent calendar card (home). Self-contained: one section + js/xmas-card.js + the .xmc CSS block,
#    so it can move into any home layout. It stays hidden outside November and December.
def xmas_card():
    v = hashlib.md5(open("js/xmas-card.js", "rb").read()).hexdigest()[:8]
    dots = "".join(f'<i data-d="{d}"></i>' for d in range(1, 25))
    return f"""<section class="xmc" id="xmc" hidden aria-labelledby="xmc-h">
<div class="xmc-in">
<span class="xmc-lights" aria-hidden="true">{"".join("<i></i>" for _ in range(28))}</span>
<a class="xmc-art" href="advent.html" tabindex="-1" aria-hidden="true"><span class="xmc-behind"><img src="img/gift.png" alt="" loading="lazy"></span><span class="xmc-door c-red"><i class="xmc-knob"></i><b id="xmc-n">1</b></span></a>
<div class="xmc-main">
<p class="xmc-kick"><img src="img/wish_star.png" alt="">Advent calendar</p>
<h2 class="xmc-h" id="xmc-h">Door 1 opens in</h2>
<p class="xmc-sub" id="xmc-sub">24 doors of XP, banners and 13 free units, including an Infectia.</p>
<span class="xmc-dots" id="xmc-dots" hidden>{dots}</span>
</div>
<div class="xmc-cd" id="xmc-cd" role="timer" aria-live="off"><i class="xmc-cdl" id="xmc-cdl" hidden></i><span id="xmc-dw"><b id="xmc-d">0</b><em id="xmc-dl">days</em></span><span><b id="xmc-hh">00</b><em>hrs</em></span><span><b id="xmc-mm">00</b><em>mins</em></span></div>
<a class="brick red xmc-go" href="advent.html"><img src="img/gift.png" alt=""><span id="xmc-go">See the calendar</span></a>
</div>
</section>
<script defer src="js/xmas-card.js?v={v}"></script>
"""


home_news = ('<section class="hnews"><div class="sec-head"><h2>Latest news</h2><a href="news.html">All news &rarr;</a></div><div class="nw-rows">' + "".join(news_row(p) for p in POSTS[:3]) + "</div></section>\n") if POSTS else ""
HS_SKEL = "".join('<span class="tile nw-row hsk" aria-hidden="true"></span>' for _ in range(3))
home = f"""<section class="hero big">
<div class="wrap hero-in">
<h1 class="hero-mark"><img class="hero-flower shine" id="hflower" src="img/flower-hero.webp" data-shine="img/flower-shine.webp" alt="" width="240" height="240" fetchpriority="high"><img class="hero-logo" src="img/logo.webp" alt="Bloombot, the Garden Tower Defense trading bot"></h1>
<p class="sub">The free trading bot for Roblox Garden Tower Defense.<br class="br-wide"> Trade ads, live values and trade checks in every server.</p>
<button type="button" class="hsearch" id="hsearch" aria-label="Search units, values and pages (Ctrl+K)"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Zm5.4-2.1L21 21"/></svg><span>Search any unit<span class="hs-eg">, like Grim Gardener</span></span><kbd>Ctrl K</kbd></button>
<div class="ctas">
<a class="brick discord big-cta" href="{INVITE}">{DISCORD_SVG}Add to Discord</a>
<a class="brick purple big-cta" href="trades.html"><img src="img/trading.png" alt="">Browse trade ads</a>
</div>
<div class="hstats" id="stats">
<span hidden><img src="img/shield.png" alt=""><strong id="st-servers">–</strong><em>servers</em></span>
<span hidden><img src="img/medal_gold.png" alt=""><strong id="st-users">–</strong><em>users</em></span>
<span><i class="live" aria-hidden="true"></i><strong id="st-ads">–</strong><em>live trade ads</em></span>
<span><img src="img/dollar.png" alt=""><strong id="st-values">–</strong><em>units tracked</em></span>
<span><img src="img/bullseye.png" alt=""><strong id="st-strats">–</strong><em>strategies</em></span>
</div>
</div>
</section>
<main class="wrap home" id="main">
{xmas_card()}<section class="tools" aria-label="Tools">{tiles}</section>
<section class="watch" id="watch" hidden>
<div class="sec-head"><h2>Your wishlist</h2><a href="values.html#watchlist">Edit &rarr;</a></div>
<div class="panel wl" id="wl"></div>
</section>
<section class="now" id="now" hidden>
<div class="sec-head"><h2><i class="live" aria-hidden="true"></i>Happening now</h2><a href="trades.html">All trade ads &rarr;</a></div>
<div class="now-grid">
<div class="panel now-ads" id="hads-box" hidden><h3><img src="img/trading.png" alt="">Newest trade ads</h3><div id="hads"></div></div>
<div class="panel mv-col" id="mv-box" hidden><div class="mv-head"><h3><img src="img/chart_up.png" alt="">Biggest moves</h3><div class="mv-tabs" role="tablist"><button type="button" class="on" data-m="up" aria-selected="true">Up</button><button type="button" data-m="down" aria-selected="false">Down</button></div></div><div id="mv-up"></div><div id="mv-down" hidden></div><a class="mv-all" href="values.html">All values &rarr;</a></div>
</div>
</section>
<div class="hduo">
{home_news}<section class="hnews hstrats" id="hstrats">
<div class="sec-head"><h2>New strategies</h2><a href="strategies.html">All strategies &rarr;</a></div>
<div class="nw-rows" id="hs-list">{HS_SKEL}</div>
</section>
</div>
<section class="demo">
<div class="demo-text">
<h2>Right inside your Discord</h2>
<p>Bloombot does the busy work, so you can focus on the trade.</p>
<div class="dtabs" role="tablist">{demo_tabs}</div>
<p class="demo-hint" id="demo-hint">Your ad goes to every server running Bloombot, not just one.</p>
</div>
<div class="demo-shot" aria-label="Example Bloombot messages in Discord">{demo_panes}</div>
<div class="dsteps">
<h3 class="dsteps-h">How it works <a href="features.html">All features &rarr;</a></h3>
<ol>
<li><img src="img/num_1.png" alt="" width="34" height="34"><div><b>Make your account</b><span>Log in with Discord or Google, then link Roblox here or with <code>/link</code>.</span></div></li>
<li><img src="img/num_2.png" alt="" width="34" height="34"><div><b>Post a trade ad</b><span>Here or in a Global Trade Ad Channel. It reaches every server.</span></div></li>
<li><img src="img/num_3.png" alt="" width="34" height="34"><div><b>Get offers</b><span>Traders DM you, and Bloombot DMs you when a wishlist unit shows up.</span></div></li>
</ol>
</div>
</section>
</main>
<script defer src="js/home.js?v={hashlib.md5(open('js/home.js', 'rb').read()).hexdigest()[:8]}"></script>
"""
open("index.html", "w").write(page("Bloombot · Garden Tower Defense Trading Bot, Values and Trade Ads", "Bloombot is the trading bot for Roblox Garden Tower Defense: global trade ads, live values, trade checks and wishlists. Add it to your Discord server.", home, ld=HOME_LD))

# ── Features & commands ──────────────────────────────────────────────────
ALL_FEATURES = [
    # (icon, title, text, commands, (site link, label) or None)
    ("trading", "Global trade ads", "Post one ad in your server's trade channel and it shows up in every server running Bloombot. Unit names turn into icons, and you can post, bump and delete ads from the website too.", ["/trade ad", "/trade bump"], ("trades.html", "Trade ads")),
    ("dollar", "Live values", "Every unit and gamepass with its value, demand and a price chart, updated from the community value list.", ["/value"], ("values.html", "Value list")),
    ("chart_up", "Value hub", "What's going up, what's going down, our guess for the next 30 days and the best cheap units for your budget.", ["/value-hub"], None),
    ("calculator", "Trade checker", "Type what you give and what you get and see if it's a win, fair or a loss, with a picture you can share.", ["/value-calculator"], ("calculator.html", "Calculator")),
    ("wish_star", "Wishlist", "Add the units you want. Bloombot DMs you the moment a new trade ad offers one. Edit it here or on the website.", ["/wishlist"], None),
    ("bell", "Value alerts", "Follow a unit and get a DM when its price moves 20% or more.", ["/value"], None),
    ("lightning", "DPS ranking", "Every unit ranked by damage, refreshed each week, plus full unit and enemy stats.", ["/dps", "/search"], ("dps.html", "DPS list")),
    ("medal_gold", "Levels and ranks", "Earn XP for using Bloombot. Higher ranks keep their trade ads up longer and auto-bump them.", ["/level", "/ranks"], ("levels.html", "Perks")),
    ("gift", "Giveaways", "Run giveaways with entry rules like a role, a linked Roblox account, invites or a level.", ["/giveaway create"], None),
    ("bullseye", "Team finder and strategies", "Find teammates across servers, plus meta loadouts and community guides.", ["/home"], ("strategies.html", "Strategies")),
    ("clock", "Weekly recap", "Every Sunday: the biggest value moves, new units and balance changes.", ["/config"], None),
    ("shield", "Safe trading", "Ads are screened for scams, bad words and NSFW images, and anyone can report a user.", ["Report user"], ("terms.html", "Rules")),
]
F_COLORS = ["green", "blue", "yellow", "purple", "red", "orange"]

WEB_FEATURES = [
    ("trading", "Trade ads on the web", "Browse every ad from every server, filter by unit, and post your own with unit pickers. Bump, auto-bump and delete your ads.", [], ("trades.html", "Trade ads")),
    ("dollar", "Value list and unit pages", "Sort by value, demand or 30-day change, switch to list view, star units for your watchlist and open any unit for its price chart.", [], ("values.html", "Values")),
    ("calculator", "Three calculators", "Check if a trade is fair, see your real odds per crate with luck and pity, and work out Seeds and Fertilizer per hour.", [], ("calculator.html", "Calculators")),
    ("collection", "Collection tracker", "Add the units you own, or import them from game screenshots. See a graph of your value, climb value and collector ranks that give XP, and the collection leaderboard.", [], ("collection.html", "My collection")),
    ("bell", "Price alerts", "Pick a unit and a price. Get a Discord DM or an email when its value goes past it.", [], ("alerts.html", "Alerts")),
    ("bullseye", "Strategies", "Community guides for every map. Like the best ones, sort by most liked and post your own.", [], ("strategies.html", "Strategies")),
    ("gift", "Advent calendar", "One door a day from 1 to 24 December: XP, two profile banners, 12 hidden units and an Infectia draw.", [], ("advent.html", "Calendar")),
    ("news", "News", "Bloombot updates and Garden Tower Defense news with codes and events. Open it from your account menu or the footer. A dot shows what's new.", [], ("news.html", "News")),
    ("medal_gold", "Levels and weekly quests", "Your level, every rank perk, one-time XP tasks and new quests every week. XP is shared with the bot.", [], ("levels.html", "Levels")),
    ("envelope", "Messages", "Talk to other traders in private. Get an email if a message sits unread.", [], None),
    ("gear", "Server dashboard", "Server admins change Bloombot's channels, pings and features from the website, no commands needed.", [], ("dashboard.html", "Dashboard")),
    ("login", "Profiles and login", "Log in with Discord or Google. Your profile shows your Roblox account, level banner, live ads and strategies.", [], None),
]

COMMANDS = [
    ("Getting started", "green", [
        ("/help", "See what Bloombot can do, by topic."),
        ("/link", "Connect your Roblox account and private server link."),
        ("/home", "Your hub: trade ads, team finder, strategies and settings."),
        ("/ping", "Check the bot is online."),
    ]),
    ("Trading", "blue", [
        ("/trade ad", "Post a global trade ad."),
        ("/trade banner", "Make a trading card picture, then post it as an ad."),
        ("/trade bump", "Move your ad back to the bottom (every 5 minutes)."),
        ("/wishlist", "Units you want. Get a DM when an ad offers one."),
        ("Apps → Check trade", "Right-click a trade ad to check if it's fair."),
    ]),
    ("Values", "yellow", [
        ("/value", "A unit's value, demand, price chart, stats and advanced value."),
        ("/value-hub", "Price moves, what to hold, 30-day guesses and cheap units."),
        ("/value-calculator", "What units are worth, or whether a trade is fair."),
    ]),
    ("Stats", "purple", [
        ("/search", "Unit or enemy stats. Partial names work."),
        ("/dps", "This week's DPS ranking of every unit."),
    ]),
    ("Levels", "orange", [
        ("/level", "Your level, XP and rank perks."),
        ("/leaderboard", "The top Bloombot levels."),
        ("/ranks", "Every rank and what it unlocks."),
    ]),
    ("Server admins", "red", [
        ("/setup", "First-time setup of Bloombot's channels. Run this first."),
        ("/config", "Change channels, turn features on or off, set the value-update ping role."),
        ("/giveaway create", "Create a giveaway with optional entry rules."),
        ("Apps → Report user", "Right-click a user to report them to the Bloombot team."),
    ]),
]


import json
import os
os.makedirs("data", exist_ok=True)
with open("data/commands.json", "w") as f:
    json.dump([[c, d, g] for g, _, cmds in COMMANDS for c, d in cmds], f, separators=(",", ":"))


def _esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _ftile(n, i, h, p, cmds, link):
    chips = "".join(f'<a class="fcmd" href="#cmd={_esc(c)}">{_esc(c)}</a>' for c in cmds)
    more = f'<a class="fgo" href="{link[0]}">{link[1]} &rarr;</a>' if link else ""
    return (f'<div class="tile ftile"><div class="weld g-{F_COLORS[n % len(F_COLORS)]}"><img src="img/{i}.png" alt=""><h3>{h}</h3></div>'
            f'<p>{p}</p><div class="ffoot">{chips}{more}</div></div>')


ftiles = "".join(_ftile(n, *f) for n, f in enumerate(ALL_FEATURES))
wtiles = "".join(_ftile(n + 1, *f) for n, f in enumerate(WEB_FEATURES))
groups = ""
gchips = '<button class="chip on" type="button" data-cg="all">All<i>%d</i></button>' % sum(len(c) for _, _, c in COMMANDS)
for name, color, cmds in COMMANDS:
    gid = name.lower().replace(" ", "-")
    rows = "".join(
        f'<li class="cmd" data-q="{_esc((c + " " + d).lower())}"><button type="button" class="cmd-copy"{"" if c.startswith("/") else " disabled"} title="{"Copy" if c.startswith("/") else "Right-click menu in Discord"}"><code>{_esc(c)}</code></button><span>{_esc(d)}</span></li>'
        for c, d in cmds)
    groups += f'<div class="cmd-group" data-cg="{gid}"><h3 class="weld g-{color}">{name}</h3><ul>{rows}</ul></div>'
    gchips += f'<button class="chip" type="button" data-cg="{gid}">{name}<i>{len(cmds)}</i></button>'
features_body = hero("gem", "Features", "Everything Bloombot can do in Discord and on the website, and every command.", "t_features") + f"""<main class="wrap" id="main">
<nav class="chips fjump" aria-label="Jump to"><a class="chip" href="#in-discord">In Discord</a><a class="chip" href="#on-the-web">On the website</a><a class="chip" href="#commands">Commands</a></nav>
<div class="sec-head" id="in-discord"><h2>In Discord</h2><a href="{INVITE}">Add to Discord &rarr;</a></div>
<section class="tiles ftiles">{ftiles}</section>
<div class="sec-head" id="on-the-web"><h2>On the website</h2><a href="trades.html">Open trade ads &rarr;</a></div>
<section class="tiles ftiles">{wtiles}</section>
<section class="panel cmds" id="commands">
<div class="cmds-head"><h2 class="sec weld g-yellow"><img src="img/bell.png" alt="">Commands</h2>
<input class="search" id="cmdq" type="search" placeholder="Search commands…" aria-label="Search commands"></div>
<div class="chips cmd-chips" role="group" aria-label="Command groups">{gchips}</div>
<p class="hint cmd-hint">Click a command to copy it, then paste it in Discord.</p>
<div class="cmd-grid">{groups}</div>
<div class="empty" id="cmdnone" hidden><p>No command matches that.</p><button class="brick sm" type="button" id="cmdclear">Clear search</button></div>
</section>
<section class="cta-panel">
<img src="img/gem.png" alt="">
<div><h2>Want Bloombot in your server?</h2><p>Add it, then run <code>/setup</code>. It takes about a minute.</p></div>
<a class="brick discord" href="{INVITE}">{DISCORD_SVG}Add to Discord</a>
</section>
</main>
"""
open("features.html", "w").write(page("Bloombot Features and Commands · Garden Tower Defense Discord Bot", "Everything Bloombot can do for Garden Tower Defense traders in Discord and on the website: trade ads, values, calculators, alerts, advent calendar and every slash command.", features_body, "f", "features.html"))

# ── Trade ads (Discord login through Supabase) ───────────────────────────
JSVER = {n: hashlib.md5(open(f"js/{n}.js", "rb").read()).hexdigest()[:8] for n in ("trades", "values", "calc", "strategies", "home", "profile", "alerts")}
trades_body = hero("trading", "Trade ads", "Every live Bloombot trade ad, from every server. Post your own right here.", "t_trades") + f"""<main class="wrap trades" id="main">
<section class="panel login" id="login" hidden>
<img class="login-icon" src="img/trading.png" alt="">
<h2>Log in to see trade ads</h2>
<p>Trade ads are only shown to Discord users. We use your Discord account only to log you in.</p>
<button class="brick green" type="button" data-login>Log in</button>
<p class="err" id="loginerr" hidden></p>
</section>
<section id="board" hidden>
<form class="panel post cz czg" id="postform">
<div class="cz-head"><img id="meav" alt=""><div class="cz-who"><strong>New Trade Ad</strong><span>as <b id="mename"></b> · shows in every Bloombot server</span></div><span class="cz-slots" id="slots" title="You can have 3 live trade ads at once"><i></i><i></i><i></i><b>0/3 live</b></span></div>
<div class="cz-grid" id="post">
<section class="cz-side give" aria-label="You give">
<div class="cz-band"><strong>You Give</strong><em id="hworth"></em></div>
<div class="cz-units" id="hchips"></div>
<div class="picker cz-find"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15ZM16 16l5 5"/></svg><input id="hq" type="search" autocomplete="off" placeholder="Search a unit to give…" aria-label="Add a unit you give"><div class="sugs" id="hsug" hidden></div></div>
<div class="cz-extras"><button class="tagb" type="button" data-tag="have-small" data-group="have-add"><img src="img/tiny_add.png" alt="">Small add</button><button class="tagb" type="button" data-tag="have-add" data-group="have-add"><img src="img/add.png" alt="">Add</button><button class="tagb" type="button" data-tag="have-big" data-group="have-add"><img src="img/big_add.png" alt="">Big add</button></div>
</section>
<div class="cz-swap" aria-hidden="true"><img src="img/swap.png" alt=""></div>
<section class="cz-side get" aria-label="You want">
<div class="cz-band"><strong>You Want</strong><em id="wworth"></em></div>
<div class="cz-units" id="wchips"></div>
<div class="picker cz-find"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15ZM16 16l5 5"/></svg><input id="wq" type="search" autocomplete="off" placeholder="Search a unit you want…" aria-label="Add a unit you want"><div class="sugs" id="wsug" hidden></div></div>
<div class="cz-extras"><button class="tagb" type="button" data-tag="want-offers" data-group="want-kind"><img src="img/offer.png" alt="">Offers</button><button class="tagb" type="button" data-tag="want-any" data-group="want-kind"><img src="img/any.png" alt="">Any</button><button class="tagb" type="button" data-tag="want-add"><img src="img/add.png" alt="">Add</button><button class="tagb" type="button" data-tag="want-overpay"><img src="img/win.png" alt="">Overpay</button></div>
</section>
</div>
<div class="cz-out">
<div class="cz-out-top"><strong>Preview</strong><span class="cz-sub">how it shows in All trades</span><button class="cz-edit" id="adedit" type="button" aria-expanded="false">Edit text</button><span id="adcount" class="count">0/200</span></div>
<textarea id="adtext" rows="2" maxlength="220" placeholder="e.g. tesla + 2x peashooter for beehive" aria-label="Your trade ad" hidden></textarea>
<div class="cz-prev" id="adprev"><div id="adprevbody"></div><p class="cz-empty" id="adempty">Pick units above, or <button type="button" id="adwrite">write it yourself</button>.</p></div>

<p class="cz-hint" id="adhint" aria-live="polite"></p>
</div>
<div class="cz-foot">
<ul class="cz-rules" aria-label="Rules"><li>7–200 characters</li><li>No links</li><li>No Robux or money</li><li>1 ad per 5 min</li><li>Needs <code>/link</code></li></ul>
<div class="post-actions"><button class="gbtn gb-gray" id="adclear" type="button">Clear</button><button class="gbtn gb-green cz-postb" id="postbtn" type="submit" disabled><img src="img/plus.png" alt="">Post Trade Ad</button></div>
</div>
<p class="post-status" id="poststatus" hidden></p>
</form>
<section class="panel tboard" aria-labelledby="tb-h">
<div class="tb-head"><h2 id="tb-h">All trades</h2><span class="count-pill" id="count"></span>
<div class="tb-acts"><button class="gbtn gb-navy tb-btn" id="trefresh" type="button" title="Load the newest trade ads"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg><span>Refresh</span></button><button class="gbtn gb-blue tb-btn tb-filter" id="tfilter" type="button" aria-expanded="false" aria-controls="tfilters"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 5.5C3 4.7 3.7 4 4.5 4h15c.8 0 1.5.7 1.5 1.5 0 .4-.1.7-.4 1L15 13v5.4c0 .6-.3 1.1-.8 1.3l-3 1.4c-.7.3-1.2-.2-1.2-.9V13L3.4 6.5c-.3-.3-.4-.6-.4-1Z"/></svg><span>Filter</span><i class="tb-dot" hidden></i></button></div></div>
<div class="tb-filters" id="tfilters" hidden>
<input class="search" id="adq" type="search" placeholder="Search units or traders…" aria-label="Search trade ads">
<select id="adsort" aria-label="Sort"><option value="new">Newest first</option><option value="old">Oldest first</option><option value="ending">Ending soon</option></select>
<label class="mine"><input type="checkbox" id="mine"> Only my ads</label>
<label class="mine wants" id="wants-l" title="Ads offering a unit on your wishlist"><input type="checkbox" id="wants"> <img class="ico-star" src="img/wish_star.png" alt="">Wishlist matches</label>
<div class="quick"><span>Quick search:</span><button class="chip" type="button" data-q="LF">LF</button><button class="chip" type="button" data-q="offers">Offers</button><button class="chip" type="button" data-q="gold">Gold</button><button class="chip" type="button" data-q="rainbow">Rainbow</button><button class="chip" type="button" data-q="">Clear</button></div>
</div>
<div class="trows" id="tlist"></div>
<p class="empty" id="tnone" hidden>No trade ads right now.</p>
</section>
<div class="more-wrap"><button class="brick dark" id="more" type="button" hidden>Show more</button></div>
</section>
<div class="skel-grid sk-ads" id="loading" aria-busy="true" aria-label="Loading"><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div></div>
{guide('trades')}</main>
<script defer src="js/offer.js?v={hashlib.md5(open("js/offer.js", "rb").read()).hexdigest()[:8]}"></script>
<script defer src="js/trades.js?v={JSVER['trades']}"></script>
"""
open("trades.html", "w").write(page("Bloombot Trade Ads · Garden Tower Defense", "Browse and post Garden Tower Defense trade ads from every Bloombot server. Log in with Discord or Google.", trades_body, "a", "trades.html", ld=faq_ld("trades")))

# ── Values ───────────────────────────────────────────────────────────────
values_body = hero("dollar", "Values", "Every Garden Tower Defense unit and gamepass, with demand and 30-day trends.", "t_values") + f"""<main class="wrap vals" id="main">
<section class="panel filters">
<input class="search" id="vq" type="search" placeholder="Search a unit…" aria-label="Search units">
<div class="chips"><button class="chip on" type="button" data-cat="all">All</button><button class="chip" type="button" data-cat="units">Units</button><button class="chip" type="button" data-cat="gamepasses">Gamepasses</button><button class="chip star-chip" type="button" data-cat="fav"><img class="ico-star" src="img/wish_star.png" alt="">Wishlist</button></div>
<select id="vrar" aria-label="Rarity" data-pills="1"><option value="">All rarities</option></select>
<select id="vsort" aria-label="Sort"><option value="value">Highest value</option><option value="low">Lowest value</option><option value="demand">Most demand</option><option value="up">Rising most</option><option value="down">Falling most</option><option value="name">A to Z</option></select>
<div class="chips vview" role="group" aria-label="Layout"><button class="chip on" type="button" data-view="grid" aria-label="Cards" title="Cards"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/></svg><span class="vv-t">Cards</span></button><button class="chip" type="button" data-view="list" aria-label="List" title="List"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v3H4zM4 10.5h16v3H4zM4 16h16v3H4z"/></svg><span class="vv-t">List</span></button></div>
</section>
<div class="vinfo"><span id="vcount"></span><span id="vupdated"></span></div>
<p class="credit"><img src="img/dollar.png" alt="">Values come from the <a href="https://sites.google.com/view/garden-td-values/main-page" target="_blank" rel="noopener">official Garden TD value list</a>. Bloombot copies them every few minutes and adds trend charts.</p>
<div class="skel-grid sk-vals" id="vloading" aria-busy="true" aria-label="Loading"><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div></div>
<div class="vgrid" id="vgrid"></div>
<button class="brick dark more-btn" type="button" id="vmore" hidden>Show more</button>
<p class="empty" id="vnone" hidden>No unit matches that.</p>
<p class="note">Values come from the community value list and update about every 2 days. They are estimates, not guarantees.</p>
{guide('values')}</main>
<div class="modal" id="vmodal" hidden><div class="modal-box panel" role="dialog" aria-modal="true"><button class="modal-x" id="vmclose" type="button" aria-label="Close">×</button><div id="vmbody"></div></div></div>
<script defer src="js/values.js?v={JSVER['values']}"></script>
<script defer src="js/alerts.js?v={JSVER['alerts']}"></script>
"""
open("values.html", "w").write(page("Bloombot Values · Garden Tower Defense", "GTD value list: live Garden Tower Defense unit and gamepass values with demand, status and 30-day trends.", values_body, "v", "values.html", ld=faq_ld("values")))

# ── DPS list ─────────────────────────────────────────────────────────────
JSVER["dps"] = hashlib.md5(open("js/dps.js", "rb").read()).hexdigest()[:8]
dps_body = hero("lightning", "DPS list", "Every Garden Tower Defense unit ranked by damage. A new ranking every Saturday.", "t_dps") + f"""<main class="wrap dps" id="main">
<section class="dps-top" id="dtop" aria-label="Top 3" hidden></section>
<section class="panel filters dps-filters">
<input class="search" id="dq" type="search" placeholder="Search a unit…" aria-label="Search units">
<select id="drar" aria-label="Rarity"><option value="">All rarities</option></select>
<select id="dsort" aria-label="Sort"><option value="max">Highest max DPS</option><option value="per1k">Best DPS per 1k cash</option><option value="base">Highest base DPS</option><option value="cheap">Cheapest to max</option><option value="up">Climbed most</option><option value="name">A to Z</option></select>
</section>
<div class="vinfo dps-info"><span id="dcount"></span><span id="dweek"></span></div>
<div class="skel-grid sk-dps" id="dloading" aria-busy="true" aria-label="Loading"><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div></div>
<div class="dps-list" id="dlist" role="list"></div>
<button class="brick dark more-btn" type="button" id="dmore" hidden>Show more</button>
<p class="empty" id="dnone" hidden>No unit matches that.</p>
<p class="note">DPS comes from the game's unit stats, worked out the same way as <code>/dps</code> in Discord. It's damage against one target, so it doesn't show support, slows or stuns.</p>
{guide('dps')}</main>
<script defer src="js/dps.js?v={JSVER['dps']}"></script>
"""
open("dps.html", "w").write(page("Bloombot DPS List · Garden Tower Defense", "GTD DPS list: every Garden Tower Defense unit ranked by base DPS, max DPS and DPS per 1k cash, updated every week.", dps_body, "", "dps.html", ld=faq_ld("dps"), kw="GTD DPS list, Garden Tower Defense DPS ranking, best GTD units, GTD tier list"))

# ── Trade calculator ─────────────────────────────────────────────────────
def side(key, title, color):
    return f"""<section class="panel cside">
<h2 class="weld g-{color} cs-title">{title}<span class="cs-count" id="{key}count"></span><span class="cs-total" id="{key}total">0</span></h2>
<div class="picker"><input class="search" id="{key}q" type="search" autocomplete="off" placeholder="Add a unit or a value like 4k" aria-label="Add to {title}"><div class="sugs" id="{key}sug" hidden></div></div>
<div class="clist" id="{key}list"></div>
<p class="cempty" id="{key}empty">Nothing here yet.</p>
</section>"""


def calc_tabs(cur):
    tabs = [("trade", "calculator.html", "calculator", "Trade", "Win, fair or loss"), ("crate", "crates.html", "crate", "Crate", "Summon odds"), ("farm", "farm.html", "seeds", "Farm", "Seeds per hour")]
    i = [k for k, *_ in tabs].index(cur)
    return f'<nav class="ctabs" aria-label="Calculators" data-tab="{i}"><span class="ctab-ind weld" aria-hidden="true"></span>' + "".join(
        f'<a class="ctab{" on" if k == cur else ""}" href="{h}" data-i="{n}"{" aria-current=\"page\"" if k == cur else ""}><img src="img/{ic}.png" alt=""><span class="ct-t"><b>{t}<span class="ct-l"> calculator</span></b><small>{sub}</small></span></a>'
        for n, (k, h, ic, t, sub) in enumerate(tabs)) + "</nav>\n"


calc_body = hero("calculator", "Trade calculator", "Is it a win, fair or a loss? Add both sides and find out.", "t_calc") + f"""<main class="wrap calc" id="main">
{calc_tabs("trade")}<p class="loading" id="cloading">Loading values…</p>
<div class="cgrid">
{side("give", "You give", "red")}
<div class="cmid">
<div class="verdict" id="verdict"><img id="vicon" class="vicon" alt="" hidden><strong>Add units to both sides</strong><span>Search a unit or type a value like 4k.</span></div>
<div class="meter" id="meter"><i></i></div>
<div class="cbtns"><button class="brick dark sm" id="swap" type="button">⇄ Swap sides</button><button class="brick dark sm" id="clear" type="button">Clear</button></div>
<div class="cbtns share-btns"><button class="brick blue sm" id="copylink" type="button">Copy link</button><button class="brick discord sm" id="copytext" type="button">Copy for Discord</button></div>
<button class="brick green sm post-from-calc" id="postad" type="button"><img src="img/plus.png" alt="">Post as trade ad</button>
<div class="fairadds" id="fairadds"></div>
</div>
{side("get", "You get", "green")}
</div>
<p class="note">Fair means both sides are within 5%, the same rule as Bloombot's <code>/value-calculator</code>. Use Copy link to share this exact trade. Values from the <a href="https://sites.google.com/view/garden-td-values/main-page" target="_blank" rel="noopener">official Garden TD value list</a>.</p>
{guide('calculator')}</main>
<script defer src="js/calc.js?v={JSVER['calc']}"></script>
"""
open("calculator.html", "w").write(page("Bloombot Trade Calculator · Garden Tower Defense", "GTD trade calculator: check if a Garden Tower Defense trade is a win, fair or a loss with live values.", calc_body, "c", "calculator.html", ld=faq_ld("calculator")))



# ── Crate calculator ─────────────────────────────────────────────────────
JSVER["crates"] = hashlib.md5(open("js/crates.js", "rb").read()).hexdigest()[:8]
CRATESVER = hashlib.md5(open("data/crates.json", "rb").read()).hexdigest()[:8]
crates_body = hero("crate", "Crate calculator", "Your real chance to pull a unit, and how much to save before you spend.", "t_crates") + f"""
<main class="wrap calc crates" id="main" data-crates="data/crates.json?v={CRATESVER}">
{calc_tabs("crate")}
<section class="panel kpick">
<h2 class="weld g-orange kh"><img src="img/num_1.png" alt="1">Pick a crate, then the unit you want</h2>
<div class="kcrates" id="kcrates"></div>
<section class="smw" id="sw" aria-label="Summon window">
<div class="sw-top"><h3 class="sw-title" id="swtitle">Skull Summon</h3><span class="sw-sub" id="swsub" hidden></span></div>
<button class="sw-x" id="swx" type="button" aria-label="Reset pretend pulls" title="Reset pretend pulls">X</button>
<div class="sw-grid" id="kunits"></div>
<div class="sw-buy"><kbd class="sw-key">E</kbd><button class="sw-btn" id="buy1" type="button"><span id="buy1n">Buy 1 -</span><img src="img/candy.png" alt=""><span id="buy1p">666</span></button><button class="sw-btn" id="buyn" type="button"><span id="buynn">Buy 13 -</span><img src="img/candy.png" alt=""><span id="buynp">6666</span></button><kbd class="sw-key">T</kbd></div>
</section>
<div class="sw-under">
<p class="khint"><b>Tap a unit</b> to calculate it. <b>Buy</b> (or E and T) opens pretend crates for fun, nothing is spent.</p>
<p class="sw-stat" id="swstat" hidden>Opened <b id="swopened">0</b> · Spent <b id="swspent">0</b> · <b id="swmine"></b> <button class="linkbtn" id="swreset" type="button">Reset</button></p>
</div>
<div class="sw-pull" id="swpull" hidden></div>
<p class="khint knote" id="knote" hidden></p>
</section>
<div class="kgrid">
<section class="panel kform">
<h2 class="weld g-blue kh"><img src="img/num_2.png" alt="2">How much do you have?</h2>
<label class="kf kmain">
<span class="kin"><img data-curimg alt=""><input class="search" id="kb" inputmode="decimal" autocomplete="off" placeholder="Like 250k or 1.5m"><b data-cur>Candy</b></span>
<span>Or what you plan to spend. 1.5m and 20k work too.</span></label>
<div class="kf"><span class="kluck-h"><img src="img/luck.webp" alt="">Luck boost</span><span>Only if you have one.</span>
<div class="kluck"><button class="chip" type="button" data-luck="1">None</button><button class="chip" type="button" data-luck="1.5"><img src="img/luck.webp" alt="">1.5x</button><button class="chip" type="button" data-luck="2"><img src="img/luck.webp" alt="">2x</button><button class="chip" type="button" data-luck="3"><img src="img/luck.webp" alt="">3x</button></div></div>
<details class="kmore" id="kmore"><summary>Change the crate's numbers</summary>
<div class="kmore-in">
<p class="khint">Already filled in from the crate. Only change them if the game shows something else.</p>
<label class="kf">Drop chance <span>The unit's chance per crate, like 0.005% or 1/20000</span>
<span class="kin"><input class="search" id="kd" inputmode="decimal" autocomplete="off" value="0.005"><b>%</b></span></label>
<label class="kf">Exact luck <span>If your boost isn't 1.5x, 2x or 3x</span>
<span class="kin"><input class="search" id="kl" inputmode="decimal" autocomplete="off" value="1" aria-label="Luck multiplier"><b>x</b></span></label>
<label class="kf">Price per crate
<span class="kin"><img data-curimg alt=""><input class="search" id="kp" inputmode="decimal" autocomplete="off" value="666"><b data-cur>Candy</b></span></label>
<div class="kf">Pack deal <span>Like "Buy 13 for 6666".</span>
<div class="kpack"><label class="ktog"><input type="checkbox" id="kpk" checked><i></i></label><input class="search" id="kpn" inputmode="numeric" autocomplete="off" value="13" aria-label="Crates in a pack"><span>for</span><input class="search" id="kpp" inputmode="decimal" autocomplete="off" value="6666" aria-label="Pack price"></div></div>
<div class="kf kpyf"><label class="ktog-line"><span class="ktog"><input type="checkbox" id="kpy"><i></i></span><span><strong>This crate has pity</strong><span>A guaranteed drop after a set number of crates.</span></span></label>
<div class="kpity" id="kpity" hidden>
<label class="kf">Pity at <span>Crates until the guarantee, like the 50 in "Pity 10/50"</span><input class="search" id="kyn" inputmode="numeric" autocomplete="off" value="50000"></label>
<label class="kf">Your pity now <span>Like the 10 in "Pity 10/50"</span><input class="search" id="kyk" inputmode="numeric" autocomplete="off" value="0"></label>
<label class="kf">Pity gives <select id="kyt"><option value="exact">This exact unit</option><option value="tier">A random unit of this rarity</option></select></label>
<label class="kf" id="kyr-wrap">Chance of the whole rarity <span>All units with the same stars added up</span><span class="kin"><input class="search" id="kyr" inputmode="decimal" autocomplete="off"><b>%</b></span></label>
</div></div>
</div>
</details>
</section>
<section class="kout" id="kout">
<h2 class="weld g-green kh kout-h"><img src="img/num_3.png" alt="3">Your answer</h2>
<p class="kerr" id="kerr" hidden></p>
<div class="kres">
<div class="kr-head"><img class="kr-img" id="krimg" src="img/crate.png" alt=""><div><strong id="kunitname">Grim Gardener</strong><span id="krsub"></span></div></div>
<div class="kr-you" id="kryou"><span>Your chance to get it</span><strong id="kt3">?</strong></div>
<div class="kr-meter" id="krmeter"><i id="krbar"></i></div>
<p class="kr-line" id="krline"></p>
</div>
<section class="panel kneed">
<h3>How much do you need?</h3>
<div class="kn-cards" id="kneed"></div>
<p class="kr-note" id="krnote"></p>
<button class="kshow" id="kshow" type="button" aria-expanded="false" aria-controls="kextra"><span>Show more</span><i></i></button>
<div class="kextra" id="kextra" hidden>
<div class="kx-stats"><div><span>Chance per crate</span><strong id="kx1"></strong></div><div><span>Crates on average</span><strong id="kx2"></strong></div><div><span>Cost on average</span><strong id="kx3"></strong></div></div>
<h4>Every chance, step by step</h4>
<div class="kx-table" id="kxtable"></div>
</div>
</section>
</section>
</div>
<section class="panel khow">
<h2 class="weld g-green kh"><img src="img/bell.png" alt="">How it works</h2>
<div class="khow-grid">
<div><h3>Every crate is a fresh roll</h3><p>Opening crates doesn't make the next one luckier. At 1% you don't get the unit after 100 crates for sure: your chance is <b>1 - 0.99<sup>100</sup> = 63%</b>. That's why we never just multiply the chance by the crates.</p></div>
<div><h3>Average is not guaranteed</h3><p>The average is what it takes across many players. About 63% get the unit by then, and 37% don't. Without pity there is no number of crates that guarantees it.</p></div>
<div><h3>Luck</h3><p>We multiply the drop chance by your luck, up to 100%. 2x luck halves the average crates. Check in game which units your luck boost works on.</p></div>
<div><h3>Pity</h3><p>With pity, the crate at the pity count always drops that rarity. If the rarity has more than one unit, it can still be a different one. Pity counts are per rarity and reset when you pull one.</p></div>
</div>
</section>
<div class="cbtns kbtns"><button class="brick blue sm" id="kcopy" type="button">Copy link</button><button class="brick dark sm" id="kreset" type="button">Reset</button></div>
<p class="note">Drop chances and prices are from the in-game shop and can change with updates. Got different numbers? Just type them in. More crates on the <a href="https://gtd.fandom.com/wiki/Crates" target="_blank" rel="noopener">Garden Tower Defense wiki</a>.</p>
</main>
<script defer src="js/crates.js?v={JSVER['crates']}"></script>
"""
open("crates.html", "w").write(page("Bloombot Crate Calculator · Garden Tower Defense Summon Odds", "GTD crate calculator: your real chance to pull a Garden Tower Defense unit, average summons, currency needed, luck and pity.", crates_body, "c", "crates.html"))


# ── Farm calculator ──────────────────────────────────────────────────────
JSVER["farm"] = hashlib.md5(open("js/farm.js", "rb").read()).hexdigest()[:8]
farm_body = hero("seeds", "Farm calculator", "How many Seeds and Fertilizer you really earn per hour, and how long until your goal.", "t_farm") + f"""
<main class="wrap calc crates farm" id="main">
{calc_tabs("farm")}
<div class="kgrid">
<section class="panel kform">
<h2 class="weld g-orange kh"><img src="img/num_1.png" alt="1">Your run</h2>
<label class="kf kmain">Run time <span>From the start to the win screen. 12:30, 12m 30s and 12 all work.</span>
<span class="kin"><img src="img/clock.png" alt=""><input class="search" id="ft" inputmode="text" autocomplete="off" placeholder="12:00"><b>min:sec</b></span></label>
<label class="kf">Seeds per run <span>What the win screen shows. 70.9k works too.</span>
<span class="kin"><img src="img/cur/seeds.webp" alt=""><input class="search" id="fs" inputmode="decimal" autocomplete="off" placeholder="70950"><b>Seeds</b></span></label>
<label class="kf">Fertilizer per run
<span class="kin"><img src="img/cur/fertilizer.webp" alt=""><input class="search" id="ff" inputmode="decimal" autocomplete="off" placeholder="38"><b>Fertilizer</b></span></label>
<div class="kf">Time between runs <span>Loading, voting and the lobby. Most calculators forget this.</span>
<div class="kluck fgap"><button class="chip" type="button" data-gap="0">None</button><button class="chip" type="button" data-gap="10">10s</button><button class="chip" type="button" data-gap="30">30s</button><button class="chip" type="button" data-gap="60">1 min</button><span class="kin sm"><input class="search" id="fg" inputmode="text" autocomplete="off" aria-label="Seconds between runs"><b>s</b></span></div></div>
<details class="kmore"><summary>Try a x2 gamepass</summary>
<div class="kmore-in">
<p class="khint">Only turn these on if the numbers above are <b>without</b> the gamepass. It shows what you'd earn with it.</p>
<label class="ktog-line"><span class="ktog"><input type="checkbox" id="fx2s"><i></i></span><span><strong>x2 Seeds</strong><span>Doubles the Seeds you typed.</span></span></label>
<label class="ktog-line"><span class="ktog"><input type="checkbox" id="fx2f"><i></i></span><span><strong>x2 Fertilizer</strong><span>Doubles the Fertilizer you typed.</span></span></label>
</div>
</details>
</section>
<section class="kout" id="fout">
<h2 class="weld g-green kh kout-h"><img src="img/num_2.png" alt="2">Your farming rate</h2>
<p class="kerr" id="ferr" hidden></p>
<div class="kres">
<p class="fex" id="fex" hidden>Example numbers. Type your own run on the left.</p>
<div class="fstats" id="fstats"></div>
<div class="fcycle" id="fline"></div>
</div>
<section class="panel kneed">
<h3>How long do you play?</h3>
<div class="kluck fplay"><button class="chip" type="button" data-play="1800">30 min</button><button class="chip" type="button" data-play="3600">1h</button><button class="chip" type="button" data-play="7200">2h</button><button class="chip" type="button" data-play="18000">5h</button><span class="kin sm"><input class="search" id="fp" inputmode="text" autocomplete="off" placeholder="1h" aria-label="Play time"></span></div>
<div class="kn-cards" id="fplay"></div>
<p class="kr-note">Rewards come at the end of a run, so we only count runs you finish.</p>
</section>
<section class="panel kneed">
<h3>Saving up for something?</h3>
<div class="kf fgoal"><span class="kin"><input class="search" id="fgoal" inputmode="decimal" autocomplete="off" placeholder="Like 500k" aria-label="Goal amount"><select id="fgc" aria-label="Currency"><option value="s">Seeds</option><option value="f">Fertilizer</option></select></span></div>
<div class="kn-cards" id="fgoalout"></div>
<button class="kshow" id="fshow" type="button" aria-expanded="false" aria-controls="fextra"><span>Show more</span><i></i></button>
<div class="kextra" id="fextra" hidden>
<div class="kx-stats"><div><span>One run gives</span><strong id="fx1"></strong></div><div><span>Farming 24 hours</span><strong id="fx2"></strong></div><div><span>Time spent waiting</span><strong id="fx3"></strong></div></div>
<h4>If your runs were faster</h4>
<div class="fx-table" id="fxfast"></div>
</div>
</section>
</section>
</div>
<section class="panel khow">
<h2 class="weld g-green kh"><img src="img/bell.png" alt="">How it works</h2>
<div class="khow-grid">
<div><h3>Waiting counts too</h3><p>A 12 minute run with 10 seconds of loading is really 12:10. We add the time between runs, so <b>3600 ÷ 730 = 4.9 runs</b> an hour, not 5.</p></div>
<div><h3>No rounding</h3><p>Per hour is the real average, so 12:30 runs give 4.8 runs an hour instead of being rounded down to 4.</p></div>
<div><h3>Only finished runs pay</h3><p>For your play time and goals we count whole runs, because you get nothing for a run you stop halfway.</p></div>
<div><h3>Find your best farm</h3><p>Try your different maps and modes. A shorter run with fewer Seeds can still win per hour. Copy link saves your numbers.</p></div>
</div>
</section>
<div class="cbtns kbtns"><button class="brick blue sm" id="fcopy" type="button">Copy link</button><button class="brick dark sm" id="freset" type="button">Reset</button></div>
<p class="note">Rewards change with the map, mode and difficulty, so time a few of your own runs for the best answer.</p>
</main>
<script defer src="js/farm.js?v={JSVER['farm']}"></script>
"""
open("farm.html", "w").write(page("Bloombot Farm Calculator · Garden Tower Defense Seeds per Hour", "GTD farm calculator: Garden Tower Defense Seeds and Fertilizer per hour, play time totals and how long until your goal.", farm_body, "c", "farm.html"))


# ── Strategies ───────────────────────────────────────────────────────────
strat_body = hero("bullseye", "Strategies", "Community strategies for Garden Tower Defense. Share yours and it shows up in /home in Discord too.", "t_strategies") + f"""<main class="wrap strats" id="main">
<section class="panel share" id="share">
<div class="share-login"><img class="share-ico" src="img/bullseye.png" alt=""><div><strong>Got a good strategy?</strong><span id="shint">Log in to share it with every Bloombot server.</span></div>
<button class="brick green" type="button" data-login id="slogbtn">Log in to share</button>
<button class="brick green" type="button" id="sopen" aria-expanded="false" aria-controls="sform" hidden>Share a strategy</button></div>
<form id="sform" hidden novalidate><span id="sname" hidden></span>
<ol class="ssteps" id="ssteps"><li data-step="0"><button type="button"><b>1</b><span>Basics</span></button></li><li data-step="1"><button type="button"><b>2</b><span>Units</span></button></li><li data-step="2"><button type="button"><b>3</b><span>How to play</span></button></li><li data-step="3"><button type="button"><b>4</b><span>Share</span></button></li></ol>

<div class="spane" data-step="0">
<label class="sfl"><span>Title</span><input class="search" id="st" maxlength="80" placeholder="e.g. Solo Volcano level 5"><small class="serr" id="st-err" hidden>Give it a title (5 to 80 characters).</small></label>
<div class="sfl"><span>Type</span><input type="hidden" id="sc" value="general"><div class="seg" data-for="sc" role="radiogroup"><button type="button" data-v="general">General</button><button type="button" data-v="meta-units">Meta units</button><button type="button" data-v="map-specific">Map-specific</button></div></div>
<div class="sf-grid">
<label class="sfl"><span>Gamemode <em>optional</em></span><select id="f-mode"><option value="">Any</option><option>Story</option><option>Hard Mode</option><option>Endless</option><option>Survival</option><option>PvP</option><option>Event</option><option>Raid</option><option>Challenge</option></select></label>
<label class="sfl"><span>Map or level <em>optional</em></span><input class="search" id="f-map" maxlength="40" placeholder="e.g. Volcano 5"></label>
</div>
<div class="sfl"><span>Players <em>optional</em></span><input type="hidden" id="f-team" value=""><div class="seg" data-for="f-team" role="radiogroup"><button type="button" data-v="1 player">Solo</button><button type="button" data-v="2 players">2</button><button type="button" data-v="3 players">3</button><button type="button" data-v="4 players">4</button></div></div>
<div class="sfl"><span>Difficulty <em>optional</em></span><input type="hidden" id="f-diff" value=""><div class="seg" data-for="f-diff" role="radiogroup"><button type="button" data-v="Easy">Easy</button><button type="button" data-v="Medium">Medium</button><button type="button" data-v="Hard">Hard</button><button type="button" data-v="Extreme">Extreme</button></div></div>
</div>

<div class="spane" data-step="1" hidden>
<div class="sfl"><span>Units you need <em id="f-ucount">0/10</em></span>
<div class="picker"><input class="search" id="f-uq" type="search" autocomplete="off" placeholder="Type a unit name…" aria-label="Add a unit"><div class="sugs" id="f-usug" hidden></div></div>
<div class="f-units" id="f-units"><p class="hint f-empty">No units yet. Search above and press Enter.</p></div></div>
<div class="sfl"><span>Swaps <em>optional · for players who don't have a unit</em></span>
<div class="f-swap"><div class="picker"><input class="search" id="f-aq1" type="search" autocomplete="off" placeholder="Instead of…" aria-label="Unit to replace"><div class="sugs" id="f-asug1" hidden></div></div><span class="f-arrow">→</span><div class="picker"><input class="search" id="f-aq2" type="search" autocomplete="off" placeholder="use…" aria-label="Replacement unit"><div class="sugs" id="f-asug2" hidden></div></div><button class="brick dark" type="button" id="f-aadd">Add</button></div>
<div class="f-alts" id="f-alts"></div></div>
</div>

<div class="spane" data-step="2" hidden>
<label class="sfl"><span>How does it work?</span><textarea id="sd" rows="3" maxlength="1000" placeholder="e.g. Stall the first waves, then burst the boss with Glowthorn."></textarea><small class="serr" id="sd-err" hidden>Write at least a sentence here.</small></label>
<div class="sfl"><span>Steps <em>optional · one step per line</em></span>
<div class="sf-phases">
<label><i>Start</i><textarea id="f-early" rows="3" maxlength="500" placeholder="Place Glowthorn at the back"></textarea></label>
<label><i>Middle</i><textarea id="f-mid" rows="3" maxlength="500" placeholder="Max 2 Shockolateflora"></textarea></label>
<label><i>End</i><textarea id="f-late" rows="3" maxlength="500" placeholder="Use Reverse Time on the boss"></textarea></label>
</div></div>
<label class="sfl"><span>Tips <em>optional</em></span><textarea id="f-tips" rows="2" maxlength="500" placeholder="One tip per line"></textarea></label>
</div>

<div class="spane" data-step="3" hidden>
<label class="sfl"><span>One-line summary <em>optional</em></span><input class="search" id="f-tag" maxlength="100" placeholder="e.g. Cheap stall loadout for PvP"></label>
<div class="sf-grid">
<div class="sfl"><span>Cost <em>optional</em></span><input type="hidden" id="f-cost" value=""><div class="seg" data-for="f-cost" role="radiogroup"><button type="button" data-v="Cheap">Cheap</button><button type="button" data-v="Medium">Medium</button><button type="button" data-v="Expensive">Expensive</button></div></div>
<div class="sfl"><span>Speed <em>optional</em></span><input type="hidden" id="f-speed" value=""><div class="seg" data-for="f-speed" role="radiogroup"><button type="button" data-v="Slow">Slow</button><button type="button" data-v="Medium">Medium</button><button type="button" data-v="Fast">Fast</button></div></div>
</div>
<p class="sfl-h">This is how it will look</p>
<div class="sd-prev" id="sdprev"></div>
</div>

<div class="snav"><button class="brick dark" type="button" id="sback">Back</button><span class="hint" id="sinfo"><span id="stc" hidden></span><span id="sdc">0/1500</span></span><button class="brick green" type="button" id="snext">Next</button><button class="brick green" id="sbtn" type="submit" hidden>Share strategy</button></div>
<p class="hint snote">No links. One strategy every 10 minutes (<a href="levels.html">faster at higher levels</a>). Needs a linked account (<code>/link</code>).</p>
<p class="post-status" id="sstatus" hidden></p>
</form>
</section>
<div class="panel board-bar">
<input class="search" id="sq" type="search" placeholder="Search strategies…" aria-label="Search strategies">
<div class="chips"><button class="chip on" type="button" data-scat="all">All<i></i></button><button class="chip" type="button" data-scat="meta-units">Meta units<i></i></button><button class="chip" type="button" data-scat="map-specific">Map-specific<i></i></button><button class="chip" type="button" data-scat="general">General<i></i></button><button class="chip" type="button" data-scat="mine" hidden>Mine<i></i></button></div>
<select id="smap" aria-label="Map" hidden><option value="">All maps</option></select>
<select id="ssort" aria-label="Sort strategies"><option value="top">Most liked</option><option value="new">Newest</option><option value="old">Oldest</option><option value="az">A to Z</option><option value="long">Most detailed</option></select>
<span class="count-pill" id="scount"></span>
</div>
<div class="skel-grid sk-strats" id="sloading" aria-busy="true" aria-label="Loading"><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div><div class="skel"><i></i><i></i><i></i></div></div>
<div class="slist" id="slist"></div>
<div class="empty" id="snone" hidden><p id="snonet">No strategies match that.</p><button class="brick sm" type="button" id="sclear">Show all strategies</button></div>
{guide('strategies')}</main>
<script defer src="js/strategies.js?v={JSVER['strategies']}"></script>
"""
open("strategies.html", "w").write(page("Bloombot Strategies · Garden Tower Defense", "Community Garden Tower Defense strategies: meta units, map-specific guides and general tips.", strat_body, "s", "strategies.html", ld=faq_ld("strategies")))

# ── Levels & perks ───────────────────────────────────────────────────────
JSVER["levels"] = hashlib.md5(open("js/levels.js", "rb").read()).hexdigest()[:8]
levels_body = hero("medal_gold", "Levels", "Earn XP in Discord and on the website, climb the ranks and unlock perks.", "t_levels") + f"""<main class="wrap lv" id="main">
<div class="skel-grid sk-prof" id="lvloading" aria-busy="true" aria-label="Loading"><div class="skel"><i></i><i></i><i></i></div></div>
<section class="panel lv-card" id="lvcard" hidden aria-live="polite"></section>
<nav class="lv-road" id="lvroad" aria-label="Ranks"></nav>
<section class="lv-sec" id="wqsec" hidden>
<div class="lv-sh"><h2><img src="img/bullseye.png" alt="">Weekly quests</h2><span class="count-pill" id="wqreset"></span></div>
<p class="hint lv-sub">Three new quests every Monday. Finish one, press <b>Claim</b>, and the XP goes to your level in Discord too.</p>
<div class="wq-list" id="wqlist"></div>
</section>
<section class="lv-sec" id="tasks">
<div class="lv-sh"><h2><img src="img/lightning.png" alt="">XP tasks</h2><span class="count-pill" id="lvtsum"></span></div>
<p class="hint lv-sub">One-time bonuses. Do the task, then press <b>Claim</b>. Bloombot checks it and adds the XP to your level in Discord too.</p>
<div class="lv-tasks" id="lvtasks"></div>
</section>
<section class="lv-sec" id="earn">
<div class="lv-sh"><h2><img src="img/chart_up.png" alt="">How to earn XP</h2></div>
<div class="lv-earn">
<div class="weld g-blue"><img src="img/gem.png" alt=""><strong>+20 XP</strong><span>for a command in any Bloombot server, once every 20 seconds</span></div>
<div class="weld g-yellow"><img src="img/gift.png" alt=""><strong>+100 XP</strong><span>daily bonus for your first command each day</span></div>
<div class="weld g-purple"><img src="img/swap.png" alt=""><strong>+50 XP</strong><span>for a trade ad, your first 5 each day</span></div>
<div class="weld g-green"><img src="img/lightning.png" alt=""><strong>Bonus XP</strong><span>from the tasks above, and from XP boosts during events</span></div>
</div>
</section>
<section class="lv-sec" id="perks">
<div class="lv-sh"><h2><img src="img/medal_gold.png" alt="">Every perk</h2></div>
<p class="hint lv-sub">Perks stack: you keep everything from the ranks below yours. <span class="pk-where pk-k">Discord</span> perks work in every server, <span class="pk-where pk-k web">Website</span> perks work here.</p>
<div class="lv-perks" id="lvperks"></div>
</section>
{guide('levels')}</main>
<script defer src="js/levels.js?v={JSVER['levels']}"></script>
<script defer src="js/quests.js?v={hashlib.md5(open("js/quests.js", "rb").read()).hexdigest()[:8]}"></script>
"""
open("levels.html", "w").write(page("Bloombot Levels & Perks · Garden Tower Defense", "Your Bloombot level, every rank perk in Discord and on the website, and one-time tasks for bonus XP.", levels_body, "", "levels.html", ld=faq_ld("levels")))

# ── Profiles ─────────────────────────────────────────────────────────────
JSVER["profile"] = hashlib.md5(open("js/profile.js", "rb").read()).hexdigest()[:8]
profile_body = f"""<main class="wrap prof" id="main">
<section class="panel login" id="plogin" hidden>
<img class="login-icon" src="img/medal_gold.png" alt="">
<h2>Log in to see profiles</h2>
<p>Profiles are only shown to Discord users. We use your Discord account only to log you in.</p>
<button class="brick green" type="button" data-login>Log in</button>
</section>
<div class="skel-grid sk-prof" id="ploading" aria-busy="true" aria-label="Loading"><div class="skel"><i></i><i></i><i></i></div></div>
<section class="panel pcard" id="pcard" hidden></section>
<form class="panel pedit" id="pedit" hidden novalidate>
<div class="pe-head"><span class="pe-ico"><img src="img/gear.png" alt=""></span><div><h2 id="pedit-h">Profile settings</h2><p class="hint" id="pedit-sub">Changes are saved to your Bloombot account, the same as /home → Settings in Discord.</p></div><button class="pe-x" type="button" id="pclose" aria-label="Close settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M7 7l10 10M17 7 7 17"/></svg></button></div>
<section class="pe-sec" aria-labelledby="ps-rbx"><h3 class="pe-st" id="ps-rbx">Roblox</h3>
<div class="pfields">
<div class="pe-field" id="fu-f"><label for="fu">Username</label><div class="pe-in"><span class="pe-pre" aria-hidden="true">@</span><input id="fu" maxlength="20" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="CoolGardener123" aria-describedby="fu-m"><span class="pe-ok" aria-hidden="true"></span></div><p class="pe-msg" id="fu-m">Your exact Roblox name, not your display name. Verify it below to get the verified tag.</p></div>
<div class="pe-field" id="fl-f"><label for="fl">Private server link <em>optional</em></label><div class="pe-in"><input id="fl" maxlength="300" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" placeholder="https://www.roblox.com/share?code=…&amp;type=Server" aria-describedby="fl-m"><button class="pe-paste" type="button" id="fpaste" hidden>Paste</button><span class="pe-ok" aria-hidden="true"></span></div><p class="pe-msg" id="fl-m">Garden Tower Defense → ··· → Share → Copy Private Server Link. Only you can see it.</p></div>
</div>
</section>
<section class="pe-sec" id="pacc-sec" aria-labelledby="ps-acc"><h3 class="pe-st" id="ps-acc">Connected accounts</h3>
<div class="pacc" id="pacc">
<div class="pacc-row" id="pa-dc"><span class="pacc-ic st-ic"><img src="img/discord_stud.png" alt=""></span><div class="pacc-t"><strong>Discord</strong><span id="pa-dc-s">Connected</span></div><span class="pacc-ok">Connected</span></div>
<div class="pacc-row" id="pa-go" hidden><span class="pacc-ic st-ic"><img src="img/google_stud.png" alt=""></span><div class="pacc-t"><strong>Google</strong><span id="pa-go-s">Log in with Google too</span></div><button class="brick dark sm" type="button" id="pa-go-b">Connect</button></div>
<div class="pacc-row rv-row" id="fv-row"><span class="pacc-ic st-ic"><img src="img/rbx_stud.png" alt=""></span><div class="pacc-t"><strong>Roblox</strong><span id="fv-s"></span></div><button class="brick blue sm" type="button" id="fverify">Verify</button></div>
</div>
</section>
<section class="pe-sec" aria-labelledby="ps-look"><h3 class="pe-st" id="ps-look">Your profile</h3>
<div class="pe-field pe-ban" id="fb-f"><div class="pe-lrow"><label id="fb-l">Profile banner</label><span class="pe-bs" id="fb-s" role="status"></span></div><div class="ban-grid" id="fban" role="radiogroup" aria-labelledby="fb-l"></div><p class="pe-msg">Shown at the top of your profile. Saves as soon as you pick one.</p></div>
<div class="pe-field" id="fd-f"><div class="pe-lrow"><label for="fd">About me <em>optional</em></label><div class="pe-tabs" role="tablist"><button type="button" role="tab" class="on" id="fdw" aria-selected="true">Write</button><button type="button" role="tab" id="fdp" aria-selected="false">Preview</button></div></div>
<div class="pe-ta"><textarea id="fd" rows="4" maxlength="300" placeholder="How you play, what you collect, when you're online…"></textarea><div class="pe-prev" id="fdprev" hidden></div></div>
<div class="pe-foot"><span><b>**bold**</b> <i>*italic*</i> and emojis work</span><span class="count" id="fdc">0/300</span></div></div>
</section>
<section class="pe-sec" id="plook-sec" aria-labelledby="ps-site"><h3 class="pe-st" id="ps-site">Website look</h3>
<div class="pe-look">
<div class="pe-look-row"><span class="pe-look-t"><strong>Mode</strong><span>Dark or light, on this device.</span></span><div class="pe-mode" id="fmode" role="radiogroup" aria-label="Mode"><button type="button" role="radio" data-mode="dark"><img src="img/moon.png" alt="">Dark</button><button type="button" role="radio" data-mode="light"><img src="img/sun.png" alt="">Light</button></div></div>
<label class="pe-look-row pe-bt" id="fbt-row"><span class="pe-bt-sw pban" id="fbt-sw" aria-hidden="true"></span><span class="pe-look-t"><strong>Match my banner</strong><span>The whole site takes your profile banner's colours, on this device. Pick a banner above to see it change.</span></span><span class="ktog"><input type="checkbox" id="fbt"><i></i></span></label>
</div>
</section>
<section class="pe-sec" id="fab-sec" aria-labelledby="ps-ads" hidden><h3 class="pe-st" id="ps-ads">Trade ads</h3>
<label class="ktog-line pe-tog"><span class="ktog"><input type="checkbox" id="fab" aria-describedby="fab-m"><i></i></span><span><strong>Auto-bump my trade ads</strong><span id="fab-m"></span></span></label>
</section>
<div class="pe-bar"><span class="pe-dirty" id="pdirty" hidden>Unsaved changes<kbd class="pe-kbd">Ctrl + Enter to save</kbd></span><span class="pe-sp"></span><button class="brick dark sm" type="button" id="pcancel">Cancel</button><button class="brick green" id="psave" type="submit">Save changes</button></div>
<p class="post-status" id="pstatus" hidden role="status"></p>
<details class="pe-danger" id="pdanger" hidden><summary><span class="pe-dz-t"><strong>Delete account</strong><span>Remove your account and everything on it</span></span><i class="pe-dz-c" aria-hidden="true"></i></summary><div class="pdanger"><div><p class="hint">Removes your Bloombot account, trade ads, strategies, wishlist and website login. This can't be undone.</p></div><button class="brick red sm" type="button" id="pdel">Delete account</button></div></details>
</form>
<div class="pcols">
<section class="panel psec" id="pads-sec" hidden><div class="upop-sh"><h3 class="upop-h">Live trade ads</h3><a href="trades.html" id="pads-all">All trade ads &rarr;</a></div><div class="plist" id="pads"></div></section>
<section class="panel psec" id="pstr-sec" hidden><div class="upop-sh"><h3 class="upop-h">Strategies</h3><a href="strategies.html">All strategies &rarr;</a></div><div class="plist" id="pstrs"></div></section>
</div>
<p class="panel pempty hint" id="pempty" hidden>No live trade ads or strategies yet.</p>
</main>
<script defer src="js/profile.js?v={JSVER['profile']}"></script>
"""
open("profile.html", "w").write(page("Bloombot Profile", "A Bloombot trader's profile: Roblox account, live trade ads and strategies.", profile_body, "", "profile.html", index=False))

# ── Messages ─────────────────────────────────────────────────────────────
JSVER["messages"] = hashlib.md5(open("js/messages.js", "rb").read()).hexdigest()[:8]
JSVER["dmcrypto"] = hashlib.md5(open("js/dm-crypto.js", "rb").read()).hexdigest()[:8]
# The message filter's patterns for the browser (js/dm-crypto.js filters before encrypting).
def _dm_filter_json():
    import json as _json
    import re as _re
    src = open("sql/dm-filter.sql", encoding="utf-8").read()
    rows = _re.findall(r"\((\d+), '(text|collapsed|legacy|mask)', \$f\$(.*?)\$f\$\)", src, _re.S)
    out = [[k, p] for _i, k, p in rows]
    # The normalising tables (look-alike letters, invisible characters...).
    norm = _re.search(r"^-- norm: (\{.*\})$", src, _re.M)
    if norm:
        out.append(["norm", _json.loads(norm.group(1))])
    data = _json.dumps(out, separators=(",", ":"))
    path = "data/dm-filter.json"
    if not os.path.exists(path) or open(path, encoding="utf-8").read() != data:
        open(path, "w", encoding="utf-8").write(data)
_dm_filter_json()
SEND_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z"/></svg>'
CLIP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M4 16.5V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7.5M4 16.5 8.5 12l3.5 3.5 2.5-2.5L20 18.5M4 16.5V20h3.5"/><circle cx="15.5" cy="8.5" r="1.6" fill="currentColor"/></svg>'
BACK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="m15 5-7 7 7 7"/></svg>'
DOTS_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>'
messages_body = f"""<main class="wrap dmw" id="main">
<section class="panel login" id="dlogin" hidden>
<img class="login-icon" src="img/envelope.png" alt="">
<h2>Log in to see your messages</h2>
<p>Message other traders right here on Bloombot.</p>
<button class="brick green" type="button" data-login>Log in</button>
</section>
<div class="dm" id="dm" hidden>
<aside class="dm-side" aria-label="Conversations">
<div class="dm-sh"><h1><img src="img/envelope.png" alt="">Messages</h1><button class="dm-ib" type="button" id="dset" aria-label="Message settings" title="Settings"><img src="img/gear.png" alt=""></button></div>
<div class="dm-search"><input id="dq" type="search" placeholder="Search chats" aria-label="Search chats" maxlength="40" autocomplete="off"></div>
<div class="dm-list" id="dlist" role="list"></div>
<div class="dm-none" id="dnone" hidden><img src="img/envelope.png" alt=""><strong>No messages yet</strong><span>Open a trader's profile and press Message.</span></div>
</aside>
<section class="dm-main" id="dmain" aria-live="off">
<div class="dm-empty" id="dempty"><img src="img/envelope.png" alt=""><h2>Your messages</h2><p>Pick a chat, or press <b>Message</b> on any trader's profile or trade ad.</p><a class="brick purple sm" href="trades.html"><img src="img/trading.png" alt="">Browse trade ads</a></div>
<div class="dm-chat" id="dchat" hidden>
<header class="dm-head">
<button class="dm-ib dm-back" type="button" id="dback" aria-label="Back to chats">{BACK_SVG}</button>
<a class="dm-who" id="dwho" href="#"><img class="dm-hav" id="dhav" alt=""><span class="dm-hn"><strong id="dname"></strong><span id="dsub"></span></span></a>
<button class="dm-ib" type="button" id="dmore" aria-label="Chat options" aria-haspopup="menu" aria-expanded="false">{DOTS_SVG}</button>
</header>
<div class="dm-body">
<div class="dm-msgs" id="dmsgs" role="log" aria-label="Messages" tabindex="0"></div>
<button class="dm-jump" type="button" id="djump" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/></svg><span id="djumpn"></span></button>
</div>
<p class="dm-note" id="dnote" hidden></p>
<form class="dm-comp" id="dform" autocomplete="off">
<div class="dm-att" id="datt" hidden><img id="dattimg" alt="Picture to send"><button type="button" class="dm-attx" id="dattx" aria-label="Remove picture">&times;</button><span class="dm-attp" id="dattp"></span></div>
<p class="dm-warn" id="dwarn" hidden role="status">Only Bloombot links can be sent.</p>
<div class="dm-row">
<label class="dm-ib dm-clip" id="dclip" title="Add a picture"><input type="file" id="dfile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>{CLIP_SVG}<span class="sr">Add a picture</span></label>
<textarea id="dtext" rows="1" maxlength="2000" placeholder="Message" aria-label="Message"></textarea>
<button class="dm-ib dm-emo" type="button" id="demo" aria-label="Emojis" aria-haspopup="dialog" aria-expanded="false" title="Emojis"><img src="img/e/bloombot.webp" alt=""></button>
<button class="dm-send" type="submit" id="dsend" aria-label="Send" disabled>{SEND_SVG}</button>
</div>
<div class="dm-foot"><span>Enter to send · Shift+Enter for a new line</span><span class="count" id="dcount" hidden></span></div>
</form>
</div>
</section>
</div>
</main>
<script defer src="js/offer.js?v={hashlib.md5(open("js/offer.js", "rb").read()).hexdigest()[:8]}"></script>
<script defer src="js/dm-crypto.js?v={JSVER['dmcrypto']}"></script>
<script defer src="js/messages.js?v={JSVER['messages']}"></script>
"""
open("messages.html", "w").write(page("Bloombot Messages", "Private messages between Bloombot traders.", messages_body, "", "messages.html", index=False))

# ── Server dashboard ─────────────────────────────────────────────────────
JSVER["dashboard"] = hashlib.md5(open("js/dashboard.js", "rb").read()).hexdigest()[:8]
dash_body = hero("gear", "Server dashboard", "Change Bloombot's settings for your server without typing a command. For server owners and anyone with Manage Server.", "t_dash") + f"""<main class="wrap dash" id="main">
<section class="panel login" id="dlogin" hidden>
<img class="login-icon" src="img/shield.png" alt="">
<h2>Log in to manage your servers</h2>
<p>We check you're the owner of a server, or have Administrator or Manage Server there, before showing its settings.</p>
<button class="brick green" type="button" data-login>Log in</button>
</section>
<div class="skel-grid sk-prof" id="dloading" aria-busy="true" aria-label="Loading"><div class="skel"><i></i><i></i><i></i></div></div>
<section class="panel login" id="dempty" hidden>
<img class="login-icon" src="img/envelope.png" alt="">
<h2 id="dempty-t">No servers to manage yet</h2>
<p>You'll see every server where Bloombot is a member and you're the owner or have Administrator or Manage Server. New servers show up within a few minutes.</p>
<a class="brick discord" href="{INVITE}">{DISCORD_SVG}Add Bloombot to a server</a>
</section>
<div class="dgrid" id="dmain" hidden>
<section class="dbar" aria-label="Your servers"><div class="dbar-row">
<button type="button" class="dcur" id="dcur" aria-haspopup="listbox" aria-expanded="false" aria-controls="dpop"><span class="dcur-ic" id="dcur-ic"></span><span class="dg-t"><small>Managing</small><strong id="dcur-n">Pick a server</strong><em id="dcur-s"></em></span><span class="dcur-r"><i id="dcount"></i><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/></svg></span></button>
<a class="brick dark sm dadd" href="{INVITE}" aria-label="Add Bloombot to another server"><b>+</b><span>Add server</span></a></div>
<div class="dpop" id="dpop" hidden><div class="dpop-q"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Zm5.4-2.1L21 21"/></svg><input class="dgq" id="dgq" placeholder="Find a server…" autocomplete="off" spellcheck="false" aria-label="Find a server" aria-controls="dglist"></div><div id="dglist" role="listbox" aria-label="Your servers"></div><p class="dnone" id="dnone" hidden>No server matches that.</p></div></section>
<p class="panel dpick" id="dpick" hidden>Pick a server above to change its settings.</p><section class="panel dpanel" id="dpanel" hidden></section>
</div>
</main>
<script defer src="js/dashboard.js?v={JSVER['dashboard']}"></script>
"""
open("dashboard.html", "w").write(page("Bloombot Server Dashboard", "Change Bloombot's channels, pings and features for your Discord server from the website.", dash_body, "", "dashboard.html", index=False))

# ── Giveaway page: a link to share. Not in the menu, footer, search or sitemap on purpose ──
giveaway_body = hero("gift", "Giveaway", "Join in one click. Tasks give you extra entries.", "t_giveaway") + """<main class="wrap gwp" id="main">
<div id="gwpage" aria-busy="true" aria-label="Loading"><div class="skel-grid sk-prof"><div class="skel"><i></i><i></i><i></i></div></div></div>
<div class="gwp-share"><button class="brick blue sm" type="button" id="gwshare">Copy link</button></div>
</main>
"""
open("giveaway.html", "w").write(page("Bloombot Giveaway · Garden Tower Defense", "Join the live Bloombot giveaway for Garden Tower Defense. Do tasks for extra entries.", giveaway_body, "", "giveaway.html", index=False))

# ── Giveaway manager moved into the admin panel (admin.html#giveaways); old links still work ──
open("giveaway-admin.html", "w").write("""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Giveaways · Bloombot Admin</title>
<meta name="robots" content="noindex, nofollow">
<meta http-equiv="refresh" content="0; url=admin.html#giveaways">
<link rel="icon" href="img/favicon.png">
</head>
<body>
<p><a href="admin.html#giveaways">The giveaway manager is in the admin panel now.</a></p>
</body>
</html>
""")

notfound = hero("warning", "Page not found", "That page doesn't exist. It may have moved.", "t_404") + """<main class="wrap" id="main"><section class="cta-panel nf">
<img src="img/trading.png" alt="">
<div><h2>Let's get you back</h2><p>Head home, or open the Privacy Policy or Terms of Service.</p></div>
<a class="brick green" href="./">Go home</a>
</section></main>
"""
open("404.html", "w").write(re.sub(r'href="([a-z]+\.html)"', r'href="/\1"', page("Page not found · Bloombot", "This page does not exist.", index=False, body=notfound.replace('href="./"', 'href="/"')).replace('src="img/', 'src="/img/').replace('src="js/', 'src="/js/').replace('href="style.css', 'href="/style.css').replace('href="img/', 'href="/img/').replace('<a class="mini" href="./">', '<a class="mini" href="/">').replace('<a href="./">Home</a>', '<a href="/">Home</a>').replace('<a class="foot-mark" href="./">', '<a class="foot-mark" href="/">')))

# Admin dashboard. Owner only: the data comes from owner-checked Supabase functions (sql/site-admin.sql).
# Own layout, linked only from the owner menu, noindex.
ADMVER = {n: hashlib.md5(open(f, "rb").read()).hexdigest()[:8] for n, f in (("css", "admin.css"), ("charts", "js/admin-charts.js"), ("app", "js/admin.js"))}
ADMIN_HTML = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bloombot Admin</title>
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#14171d">
<meta name="color-scheme" content="dark">
<meta name="darkreader-lock">
<link rel="icon" href="img/favicon.png">
<script src="js/theme.js?v={THEMEVER}"></script>
<link rel="stylesheet" href="fonts/fonts.css?v=1">
<link rel="stylesheet" href="admin.css?v={ADMVER['css']}">
<script defer src="js/supabase.js?v=2.45.4"></script>
<script defer src="js/captcha.js?v={CAPVER}"></script>
<script defer src="js/admin-charts.js?v={ADMVER['charts']}"></script>
<script defer src="js/admin.js?v={ADMVER['app']}"></script>
</head>
<body class="booting">
<div class="gate" id="gate"><div class="gbox"><img class="gflower" src="img/flower.png" alt=""><h1 id="gtitle">Bloombot Admin</h1><p id="gtext">Checking your login…</p><div class="gload" id="gloading"><i></i><i></i><i></i></div><form class="gmfa" id="gmfa" hidden autocomplete="off"><img class="gqr" id="gqr" alt="QR code to scan with your authenticator app" width="180" height="180" hidden><p class="gsecret" id="gsecret" hidden></p><label class="gcode-l" for="gcode">6-digit code from your authenticator app</label><input class="gcode" id="gcode" inputmode="numeric" autocomplete="one-time-code" maxlength="9" required><p class="gerr" id="gerr" role="alert" hidden></p><div class="gacts"><button class="brick" type="submit" id="gok">Verify</button><button class="gskip" type="button" id="gskip" hidden>Skip for now</button></div></form><button class="brick" id="glogin" type="button" hidden>Log in with Discord</button><a class="gback" href="./">Back to the website</a></div></div>
<div class="app">
<aside class="side" aria-label="Admin menu">
<a class="brand" href="#overview"><img class="flower" src="img/flower.png" alt=""><img class="word" src="img/logo.webp" alt="Bloombot"><span class="tag weld g-red">Admin</span></a>
<nav class="snav" id="snav"></nav>
<div class="side-foot"><a class="si back" href="./" title="Back to the website"><img src="img/flower.png" alt=""><span>Back to the website</span></a><div class="botcard"><img src="img/favicon.png" alt=""><div><b>Bloombot</b><small><span class="st" id="bstat"><i></i>Loading…</span></small></div></div></div>
</aside>
<div class="sideshade"></div>
<div class="main">
<header class="top">
<button class="ibtn burger" id="burger" type="button" aria-label="Open menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
<button class="ibtn collapse-btn" id="collapse" type="button" aria-label="Collapse menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM9 5v14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg></button>
<div class="crumb" id="crumb"></div>
<div class="gsearch"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Zm5.4-2.1L21 21"/></svg><label class="sr" for="gs">Search users, units, commands and pages</label><input id="gs" type="search" placeholder="Search users, units, pages…" autocomplete="off" role="combobox" aria-controls="gres" aria-expanded="false"><kbd>Ctrl K</kbd><div class="pop sres" id="gres" role="listbox"></div></div>
<button class="ibtn" id="tref" type="button" aria-label="Refresh data" title="Refresh data"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
<button class="ibtn theme-b" id="themebtn" type="button" aria-label="Switch to light mode" aria-pressed="false"><img class="i-sun" src="img/sun.png" alt=""><img class="i-moon" src="img/moon.png" alt=""></button>
<div class="wrapr"><button class="ibtn" id="nbtn" type="button" aria-label="Notifications" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/></svg><span class="dot" id="ndot" hidden></span></button><div class="pop notes" id="npop"></div></div>
<div class="wrapr"><button class="me" id="mebtn" type="button" aria-label="Account menu" aria-expanded="false"><img id="meav" src="img/task_user.png" alt="" referrerpolicy="no-referrer"><div><b id="mename">Owner</b><small>Owner</small></div></button>
<div class="pop" id="mepop"><div class="ph"><b>Owner</b> <span class="pill purple">Owner</span></div><a class="pi" href="./"><img src="img/flower.png" alt="">Back to website</a><a class="pi" href="profile.html"><img src="img/task_user.png" alt="">My profile</a><a class="pi" href="#giveaways"><img src="img/gift.png" alt="">Giveaway manager</a><button class="pi" type="button" id="mref"><img src="img/clock.png" alt="">Refresh data</button><div class="lastload" id="lastload"></div><hr><button class="pi" type="button" id="mout"><img src="img/login.png" alt="">Log out</button></div></div>
</header>
<div class="loadbar" id="loadbar" aria-hidden="true"></div>
<main class="content" id="main"><div id="view" class="view"><div class="phead"><div><i class="skel sk-h"></i><i class="skel sk-p"></i></div></div><div class="kpis"><div class="kpi"><i class="skel"></i><i class="skel sk-big"></i><i class="skel"></i></div><div class="kpi"><i class="skel"></i><i class="skel sk-big"></i><i class="skel"></i></div><div class="kpi"><i class="skel"></i><i class="skel sk-big"></i><i class="skel"></i></div><div class="kpi"><i class="skel"></i><i class="skel sk-big"></i><i class="skel"></i></div><div class="kpi"><i class="skel"></i><i class="skel sk-big"></i><i class="skel"></i></div><div class="kpi"><i class="skel"></i><i class="skel sk-big"></i><i class="skel"></i></div><div class="kpi"><i class="skel"></i><i class="skel sk-big"></i><i class="skel"></i></div><div class="kpi"><i class="skel"></i><i class="skel sk-big"></i><i class="skel"></i></div></div><div class="grid g-21 mt"><div class="card"><i class="skel sk-chart"></i></div><div class="card"><i class="skel sk-chart"></i></div></div></div></main>
</div>
</div>
<div class="scrim" id="scrim"></div>
<aside class="drawer" id="drawer" aria-label="User details"></aside>
<div class="modal" id="modal" role="dialog" aria-modal="true"></div>
<div class="toasts" id="toasts" aria-live="polite"></div>
</body>
</html>
"""
open("admin.html", "w").write(ADMIN_HTML)

open("robots.txt", "w").write(f"User-agent: *\nAllow: /\nDisallow: /admin.html\n\nSitemap: {BASE}sitemap.xml\n")
# Sitemap: every page whose robots meta says "index" (noindex pages such as the
# dashboard, profile and admin pages stay out on their own). A page's lastmod only
# moves when its HTML changed since the last commit, so Google sees real updates.
# ── One unit's page (/units/<slug>) ──────────────────────────────────────
# A template: scripts/build-dist.mjs copies it once per unit at deploy time with the
# unit's name, value and description baked in (those copies are indexed). This file
# itself is the fallback for units added since the last deploy, so it stays noindex.
JSVER["unit"] = hashlib.md5(open("js/unit.js", "rb").read()).hexdigest()[:8]
unit_body = f"""<main class="wrap unitp" id="main">
<nav class="u-crumbs" aria-label="Breadcrumb"><a href="values.html">Values</a><span aria-hidden="true">›</span><span id="ucrumb">Unit</span></nav>
<article class="panel u-card" id="ucard"><div class="u-seed" id="useed"><h1 id="uname">Garden Tower Defense unit value</h1><p id="uline">Loading the latest value…</p></div></article>
<section class="u-grid" id="usec">
<div class="panel u-chartp"><div class="u-chh"><h2 class="u-h">Price history</h2><div class="u-range" id="urange"></div></div><div class="vm-chart u-chart" id="uchart"></div><div id="uchanges"></div></div>
<div class="u-side">
<div class="panel u-readp" id="uread-sec" hidden><h2 class="u-h">Quick read</h2><ul class="u-read" id="uread"></ul><p class="u-read-f">From the value list's own numbers, updated live.</p></div>
<div class="panel u-adsp"><div class="upop-sh"><h2 class="u-h">Live trade ads with <span id="uadsn"></span></h2><a href="trades.html" id="uadsall">All trade ads &rarr;</a></div><div class="u-ads" id="uads"><p class="hint">Loading…</p></div></div>
</div>
</section>
<section class="panel u-simp" id="usim-sec"><h2 class="u-h">Worth about the same</h2><div class="u-sim" id="usim"></div></section>
<section class="panel guide" id="uabout"></section>
</main>
<script defer src="js/unit.js?v={JSVER['unit']}"></script>
<script defer src="js/alerts.js?v={JSVER['alerts']}"></script>
"""
open("unit.html", "w").write(page("Unit value · Garden Tower Defense · Bloombot", "Garden Tower Defense unit value, demand and 30-day trend on Bloombot.", unit_body, "v", "unit.html", index=False)
                              .replace('<meta charset="utf-8">\n', '<meta charset="utf-8">\n<base href="/">\n', 1))

# ── Collection: the units you own ───────────────────────────────────────
JSVER["collection"] = hashlib.md5(open("js/collection.js", "rb").read()).hexdigest()[:8]
JSVER["inv"] = hashlib.md5(b"".join(open(f, "rb").read() for f in ("js/inv-scan.js", "js/inv-import.js", "data/inv-refs.json"))).hexdigest()[:8]
collection_body = f"""<main class="wrap colp" id="main">
<section class="panel login" id="clogin" hidden>
<img class="login-icon" src="img/collection.png" alt="">
<h2>Log in to track your collection</h2>
<p>Add the units you own, import them from game screenshots, and watch what they're worth. Reach value and collector ranks for XP, and climb the leaderboard.</p>
<button class="brick green" type="button" data-login>Log in</button>
</section>
<div class="skel-grid" id="cload" hidden aria-busy="true" aria-label="Loading"><div class="skel"><i></i><i></i><i></i></div></div>
<section class="panel col-msg" id="cmsg" hidden></section>
<div class="col-wrap" id="cmain" hidden>
<section class="panel col-head">
<div class="col-ht"><span class="col-ico"><img src="img/collection.png" alt=""></span><div><h1 id="ch">My collection</h1><p class="hint" id="csub">What you own and what it's worth today.</p></div><a class="brick dark sm col-who" id="cwho" href="profile.html" hidden>Profile</a><button class="brick dark sm col-rep" type="button" id="crep" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M5 21V4m0 0h11l-2 4 2 4H5"/></svg>Report</button><span class="col-save" id="csave" role="status" aria-live="polite"></span></div>
<div class="col-strip" id="cstats">
<div class="col-big"><span>Total value</span><strong id="ctotal">0</strong><em class="chg flat" id="cchange" title="Last 30 days">–</em></div>
<div class="col-mini"><span>Units</span><strong id="ccount">0</strong><small id="ckinds"></small></div>
<button class="col-rk" type="button" id="crk-v" data-tab="ranks" aria-label="Value rank"><img alt="" src="img/crank_v0.png"><span><small>Value<span class="rk-w"> rank</span></small><b>–</b></span></button>
<button class="col-rk" type="button" id="crk-c" data-tab="ranks" aria-label="Collector rank"><img alt="" src="img/crank_c0.png"><span><small>Collector<span class="rk-w"> rank</span></small><b>–</b></span></button>
</div>
</section>
<nav class="ctabs col-tabs" role="tablist" aria-label="Collection" data-tab="0"><span class="ctab-ind weld" aria-hidden="true"></span>
<button class="ctab on" type="button" role="tab" id="ctab-inv" data-tab="inventory" aria-controls="cp-inv" aria-selected="true"><img src="img/crate.png" alt=""><span class="ct-t"><b>Inventory</b><small id="ctab-n">What you own</small></span></button>
<button class="ctab" type="button" role="tab" id="ctab-stats" data-tab="stats" aria-controls="cp-stats" aria-selected="false" tabindex="-1"><img src="img/chart_up.png" alt=""><span class="ct-t"><b>Stats</b><small>Value over time</small></span></button>
<button class="ctab" type="button" role="tab" id="ctab-ranks" data-tab="ranks" aria-controls="cp-ranks" aria-selected="false" tabindex="-1"><img src="img/medal_gold.png" alt=""><span class="ct-t"><b>Ranks</b><small>Earn XP</small></span><i class="col-claim" id="ctab-xp" hidden>+XP</i></button>
<button class="ctab" type="button" role="tab" id="ctab-lb" data-tab="leaderboard" aria-controls="cp-lb" aria-selected="false" tabindex="-1"><img src="img/trophy.png" alt=""><span class="ct-t"><b>Leaderboard</b><small>Top collections</small></span></button>
</nav>
<section class="panel col-body col-pane" id="cp-inv" role="tabpanel" aria-labelledby="ctab-inv">
<div class="col-mod" id="cmod" role="status" hidden></div>
<div class="col-tools">
<div class="picker col-add" id="cadd" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Zm5.4-2.1L21 21"/></svg><input class="search" id="cq" type="search" placeholder="Add a unit you own…" aria-label="Add a unit you own" autocomplete="off"><div class="sugs" id="csug" hidden></div></div>
<button class="brick purple sm col-imp" type="button" id="cimp" data-v="{JSVER['inv']}" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" d="M4 5h16v14H4z"/><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" d="m4 16 5-5 4 4 2.5-2.5L20 17"/></svg>Import<span class="col-imp-l"> from game</span></button>
<input class="search col-filter" id="cfilter" type="search" placeholder="Filter…" aria-label="Filter your collection" hidden>
<select class="col-sort" id="csort" aria-label="Sort" hidden><option value="worth">Highest value</option><option value="change">Biggest 30-day gain</option><option value="drop">Biggest 30-day drop</option><option value="qty">Most owned</option><option value="rarity">Rarity</option><option value="name">Name A–Z</option></select>
<div class="col-acts" id="cacts" hidden><button class="brick dark sm" type="button" id="ccopy"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" d="M9 9h10v12H9zM5 15V3h10"/></svg>Copy list</button><button class="brick dark sm" type="button" id="cshare" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>Share</button></div>
</div>
<p class="col-rule" id="crule" hidden><img src="img/shield.png" alt=""><span><b>Only add units you really own.</b> Fake items aren't allowed. A moderator can take your collection off the leaderboard, clear it and stop its rank XP.</span></p>
<p class="col-tip" id="ctip" hidden>Tick units to put them in a trade ad.</p>
<div class="col-list" id="clist"></div>
<div class="col-empty" id="cempty" hidden><img src="img/crate.png" alt=""><strong id="cempty-own">Add the units you own</strong><strong id="cempty-other" hidden>Nothing here yet</strong><span>Search above to add one, or import them from the game. Values update on their own.</span><button class="brick purple sm col-imp2" type="button" id="cimp2" hidden>Import from screenshots or a video</button></div>
<p class="hint col-nomatch" id="cnomatch" hidden>No unit matches that.</p>
<label class="ktog-line col-pub" id="cpub-row" hidden><span class="ktog"><input type="checkbox" id="cpub"><i></i></span><span><strong>Show on my profile and the leaderboard</strong><span>Off: only you can see it.</span></span></label>
</section>
<div class="col-pane col-stats-p" id="cp-stats" role="tabpanel" aria-labelledby="ctab-stats" hidden>
<section class="panel col-graph">
<div class="cg-top"><div><span class="cg-k">Value over time</span><strong id="cg-now">0</strong><em class="chg flat" id="cg-chg">–</em><small id="cg-chg-v"></small></div>
<div class="cg-range" role="group" aria-label="Time range"><button type="button" data-r="30">1M</button><button type="button" data-r="90" class="on">3M</button><button type="button" data-r="180">6M</button><button type="button" data-r="365">1Y</button><button type="button" data-r="0">All</button></div></div>
<div class="cg-box" id="cg-box"></div>
<p class="hint cg-note">Today's amounts at each day's prices, from the value list history.</p>
</section>
<div class="col-cards" id="cs-cards"></div>
<section class="panel col-sec"><h2>Value by rarity</h2><div class="col-split" id="csplit" hidden><div class="col-sbar" id="csbar" aria-hidden="true"></div><ul class="col-legend" id="clegend" aria-label="Value by rarity"></ul></div><p class="hint" id="csplit-none" hidden>Add units with a value to see the split.</p></section>
<div class="col-tops"><section class="panel col-sec"><h2>Most valuable</h2><ol class="col-top" id="cs-top"></ol></section><section class="panel col-sec"><h2>Moving this month</h2><ol class="col-top" id="cs-move"></ol></section></div>
</div>
<div class="col-pane col-ranks-p" id="cp-ranks" role="tabpanel" aria-labelledby="ctab-ranks" hidden>
<div class="col-tracks" id="cr-tracks"></div>
<p class="note" id="cr-note"></p>
</div>
<div class="col-pane col-lb-p" id="cp-lb" role="tabpanel" aria-labelledby="ctab-lb" hidden>
<section class="panel lb-mod" id="lb-mod" hidden><h2>Reports to check</h2><ul class="lb-reps" id="lb-reps"></ul></section>
<section class="panel col-sec col-lb">
<div class="lb-top"><h2>Top collections</h2>
<div class="cg-range lb-kind" role="group" aria-label="Rank by"><button type="button" data-k="value" class="on">Total value</button><button type="button" data-k="kinds">Different units</button></div></div>
<div class="lb-me" id="lb-me" hidden></div>
<ol class="lb-list" id="lb-list"></ol>
<p class="hint lb-empty" id="lb-empty" hidden>No public collections yet.</p>
</section>
<p class="col-rule lb-rule"><img src="img/shield.png" alt=""><span><b>Fake items aren't allowed.</b> Only public collections are listed. If one lists units its owner doesn't have, report it and a moderator will check it.</span></p>
</div>
</div>
<div class="col-bar" id="cbar" hidden><span id="cbar-n"></span><a class="brick purple sm" id="cbar-go" href="trades.html">Post a trade ad</a><a class="brick dark sm" id="cbar-calc" href="calculator.html">Check value</a><button class="col-barx" type="button" id="cbar-x" aria-label="Clear selection">&times;</button></div>
</main>
<script defer src="js/collection.js?v={JSVER['collection']}"></script>
"""
open("collection.html", "w").write(page("My collection · Bloombot", "Track the Garden Tower Defense units you own and what they're worth together.", collection_body, "m", "collection.html", index=False))

# ── Price alerts ─────────────────────────────────────────────────────────
alerts_body = f"""<main class="wrap colp" id="main">
<section class="panel login" id="alogin" hidden>
<img class="login-icon" src="img/bell.png" alt="">
<h2>Log in to set price alerts</h2>
<p>Get a Discord DM or an email when a unit's value goes above or below a price you pick.</p>
<button class="brick green" type="button" data-login>Log in</button>
</section>
<div class="col-wrap" id="amain" hidden>
<section class="panel col-head">
<div class="col-ht"><span class="col-ico al-ico"><img src="img/bell.png" alt=""></span><div><h1>Price alerts</h1><p class="hint">Bloombot tells you by Discord DM or email when a value crosses your price.</p></div><span class="count-pill" id="acount"></span></div>
<div class="picker col-add"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Zm5.4-2.1L21 21"/></svg><input class="search" id="aq" type="search" placeholder="Add an alert for a unit…" aria-label="Add an alert for a unit" autocomplete="off"><div class="sugs" id="asug" hidden></div></div>
</section>
<section class="panel col-body"><div class="col-list" id="alist"><p class="hint">Loading…</p></div></section>
<p class="note">Alerts go out when the value list updates, about every 2 days.</p>
</div>
</main>
<script defer src="js/alerts.js?v={JSVER['alerts']}"></script>
"""
open("alerts.html", "w").write(page("Price alerts · Bloombot", "Get a Discord DM or email when a Garden Tower Defense unit's value crosses your price.", alerts_body, "", "alerts.html", index=False))

# ── Roblox OAuth callback (js/app.js robloxCallback does the work) ───────
rcb_body = """<main class="wrap colp" id="main">
<section class="panel rcb wait" id="rcb" aria-live="polite">
<img class="login-icon" src="img/rbx_stud.png" alt="">
<h1 id="rcb-h">Connecting Roblox…</h1>
<p class="hint" id="rcb-t">One moment.</p>
<div class="post-actions"><a class="brick dark sm" id="rcb-back" href="profile.html" hidden>Back</a><a class="brick blue sm" id="rcb-code" href="profile.html#verify-code" hidden>Use a code</a><button class="brick green" type="button" id="rcb-retry" hidden>Try again</button></div>
</section>
</main>
"""
open("roblox-callback.html", "w").write(page("Connect Roblox · Bloombot", "Finish connecting your Roblox account to Bloombot.", rcb_body, "", "roblox-callback.html", index=False))

# ── Advent calendar (design only: no doors open yet, nothing to claim) ───
def _advent():
    order = [7, 15, 2, 20, 11, 4, 18, 9, 24, 1, 13, 22, 6, 16, 3, 10, 19, 5, 12, 23, 8, 14, 21, 17]
    looks = [("red", "ribbon"), ("green", "cane"), ("gold", "stars"), ("snow", "ribbon"), ("ice", "flakes"),
             ("green", "ribbon"), ("red", "dots"), ("snow", "cane"), ("gold", "studs"), ("ice", "ribbon"),
             ("red", "flakes"), ("green", "stars")]
    peeks = ["units/christmas_tree", "gift", "units/snowballer", "candy", "units/rolling_wreath", "cookie",
             "units/snowblossom", "bell", "units/subzero_stem", "wish_star", "units/frozen_vinejaw", "units/snowspore"]
    cells = []
    for i, d in enumerate(order):
        if d == 24:
            cells.append('<li class="xm-cell big" data-day="24" tabindex="0" role="button" aria-label="December 24"><span class="xm-in"><i></i><i></i><i></i><img src="img/units/christmas_tree.webp" alt=""></span>'
                         '<span class="xm-door c-gold p-ribbon snowy"><i class="xm-weld"></i><img class="xm-star" src="img/wish_star.png" alt=""><span class="xm-tag">24</span><em>Christmas Eve</em><i class="xm-knob"></i></span></li>')
            continue
        col, pat = looks[(d * 5) % len(looks)]
        peek = peeks[d % len(peeks)]
        ext = "webp" if peek.startswith("units/") else "png"
        wide = " w" + (" w2" if d in (13, 19) else "") if d in (6, 13, 19) else ""   # w2: normal width on tablets, so 4 columns fill evenly
        snowy = " snowy" if d % 3 == 0 else ""
        bow = '<i class="xm-bow"></i>' if pat == "ribbon" else ""
        cells.append(f'<li class="xm-cell{wide}" data-day="{d}" tabindex="0" role="button" aria-label="December {d}"><span class="xm-in"><i></i><i></i><i></i><img src="img/{peek}.{ext}" alt=""></span>'
                     f'<span class="xm-door c-{col} p-{pat}{snowy}"><i class="xm-weld"></i>{bow}<span class="xm-tag">{d}</span><i class="xm-knob"></i></span></li>')
    lights = "".join("<b>" + "<i></i>" * 8 + "</b>" for _ in range(4))   # one twinkling group per colour
    flakes = "".join("<i></i>" for _ in range(36))
    stars = "".join("<i></i>" for _ in range(40))
    trees = "".join("<i></i>" for _ in range(9))
    return f"""<section class="xm-hero">
<div class="xm-sky" aria-hidden="true"><span class="xm-moon"></span><span class="xm-shoot"></span>{stars}</div>
<div class="xm-trees" aria-hidden="true">{trees}</div>
<div class="xm-lights" aria-hidden="true">{lights}</div>
<div class="xm-snow" aria-hidden="true">{flakes}</div>
<div class="wrap xm-hero-in">
<img class="xm-hero-gift" src="img/gift.png" alt="">
<h1 class="xm-title"><span>Advent</span> <span>Calendar</span></h1>
<p class="sub">Open a door every day until Christmas for XP, banners and 13 free units, including an Infectia.</p>
<div class="xm-cd" id="xmcd" role="timer" aria-live="off" hidden>
<p class="xm-cd-h"><img src="img/wish_star.png" alt=""><span id="xmcd-h">Door 1 opens in</span><img src="img/wish_star.png" alt=""></p>
<div class="xm-cd-row" id="xmcd-row">
<div class="xm-cd-t weld" id="xmcd-dt"><b id="xmcd-d">0</b><span id="xmcd-dl">days</span></div><i class="xm-cd-c" id="xmcd-dc"></i>
<div class="xm-cd-t weld"><b id="xmcd-hh">00</b><span>hours</span></div><i class="xm-cd-c"></i>
<div class="xm-cd-t weld"><b id="xmcd-mm">00</b><span>mins</span></div><i class="xm-cd-c"></i>
<div class="xm-cd-t weld"><b id="xmcd-ss">00</b><span>secs</span></div>
</div>
<p class="xm-cd-x weld g-red" id="xmcd-x" hidden></p>
</div>
</div>
</section>
<main class="wrap xm" id="main">
<section class="xm-board" aria-label="Advent calendar">
<i class="xm-holly l" aria-hidden="true"></i><i class="xm-holly r" aria-hidden="true"></i>
<div class="xm-banner"><span>Bloombot Advent 2026</span></div>
<ol class="xm-grid">{"".join(cells)}</ol>
<div class="xm-gifts" aria-hidden="true"><img src="img/cur/presents-2.webp" alt=""><img src="img/units/christmas_tree.webp" alt=""><img src="img/cur/candy-2.webp" alt=""><img src="img/units/rolling_wreath.webp" alt=""><img src="img/cur/presents-2.webp" alt=""></div>
</section>
<section class="xm-get" aria-labelledby="xmget-h">
<h2 class="xm-sh" id="xmget-h"><img src="img/gift.png" alt="">What you can get</h2>
<ul class="xm-gl">
<li class="xm-g g-xp"><span class="xm-gi"><img src="img/lightning.png" alt=""></span><div><strong>XP every day</strong><p>+50 XP for each door and +250 on Christmas Eve: up to 1,400 XP.</p></div></li>
<li class="xm-g g-ban"><span class="xm-gi xm-gb"><span class="pban" data-banner="xmas"></span><span class="pban" data-banner="xmasgold"></span></span><div><strong>Two profile banners</strong><p>Advent at 12 doors, Golden Advent when you open all 24.</p></div></li>
<li class="xm-g g-unit"><span class="xm-gi" id="xmg-units"><img src="img/gem.png" alt=""></span><div><strong>12 hidden units</strong><p>Each drops at a secret time on its day. The first trader to find it keeps it.</p></div></li>
<li class="xm-g g-inf"><span class="xm-gi" id="xmg-inf"><img src="img/cur/tickets-2.webp" alt=""></span><div><strong>An Infectia</strong><p>Every door you open is one ticket for the draw on 25 December.</p></div></li>
</ul>
</section>
<section class="xm-rew" aria-label="Advent prizes">
<div class="xm-rc xm-me weld" id="xmme"><h2><img src="img/gift.png" alt="">Your advent</h2><div id="xmme-b"><p class="xm-rs">Loading…</p></div><div id="xmhunt"></div></div>
<div class="xm-rc xm-grand"><h2><img src="img/wish_star.png" alt="">Christmas Eve prize</h2><div id="xmgrand"><p class="xm-rs">Loading…</p></div></div>
<div class="xm-rc xm-drops"><h2><img src="img/gem.png" alt="">12 hidden units</h2>
<p class="xm-rs">Each one drops at a <b>secret time</b> on its day. The first trader to open that day's door after the drop wins it. Opened today's door already? Press <b>Look for the drop</b> later on.</p>
<ol class="xm-ul" id="xmdrops"></ol></div>
</section>
<details class="xm-rules"><summary>How it works</summary><ol>
<li>Doors open at 00:00 UTC (<span id="xmtz">midnight UTC</span> for you), one a day from 1 to 24 December. You can only open today's door.</li>
<li>Every door gives XP: +50, and +250 on Christmas Eve. The bot adds it within a few seconds.</li>
<li>To win a unit you need a verified Roblox account, level 3 or higher and a Bloombot account that's at least 7 days old. One unit per person.</li>
<li>A unit nobody finds on its day stays hidden for the next days.</li>
<li>Every door you open is one ticket for the Infectia. It's drawn after door 24 closes (25 December, 00:00 UTC), with the same rules.</li>
<li>Open 12 doors for the Advent profile banner, all 24 for the Golden Advent banner.</li>
<li>Winners get a DM (and an email, if your account has one) from Bloombot with an 8-digit claim code. Join the <a href="https://discord.gg/bloombot-support-1510747115872325684" target="_blank" rel="noopener">Bloombot server</a>, open a ticket and show the DM. Claims can take up to 72 hours; no ticket within 7 days voids the prize. Staff check codes with <code>!claim</code>.</li>
<li>Alt accounts or cheating lose the prize.</li>
</ol></details>
<p class="xm-foot"><img src="img/wish_star.png" alt="">Happy holidays from the Bloombot team!</p>
</main>
<script defer src="js/advent.js?v={hashlib.md5(open("js/advent.js", "rb").read()).hexdigest()[:8]}"></script>
"""
open("advent.html", "w").write(page("Advent calendar · Bloombot", "The Bloombot advent calendar: 24 doors of Garden Tower Defense surprises in December.", _advent(), "", "advent.html", index=False))

# ── News pages ───────────────────────────────────────────────────────────
def _news():
    e = _html.escape
    NEWSVER = hashlib.md5(open("js/news.js", "rb").read()).hexdigest()[:8]
    rss = f'<link rel="alternate" type="application/rss+xml" title="Bloombot news" href="{BASE}news/feed.xml">\n'
    for sec, (spath, sname, ssub, stitle, sdesc, skw) in NEWS_SECS.items():
     SP = [q for q in POSTS if q["sec"] == sec]
     if SP:
        first, rest = SP[0], SP[1:]
        tags = {}
        for q in SP:
            tags.setdefault(q["tag"], 0)
            tags[q["tag"]] += 1
        chips = ""
        if len(tags) > 1:
            chips = (f'<div class="chips nw-chips" role="group" aria-label="Filter posts"><button class="chip on" type="button" data-t="all" aria-pressed="true">All</button>'
                     + "".join(f'<button class="chip" type="button" data-t="{e(t.lower())}" aria-pressed="false"><img src="img/{TAG_ICONS.get(t.lower(), 'news')}.png" alt="">{e(t)}<i>{n}</i></button>' for t, n in sorted(tags.items(), key=lambda x: (-x[1], x[0])))
                     + "</div>")
        n_rest = len(rest)
        lst = (f'<section class="nw-top">{news_card(first, True)}</section>\n'
               + (f'<div class="sec-head nw-head2"><h2 id="nw-h">Earlier posts</h2><span class="nw-n" id="nw-n">{n_rest} {"post" if n_rest == 1 else "posts"}</span></div>{chips}'
                  f'<section class="nw-grid" id="nw-grid" aria-labelledby="nw-h">{news_card(first).replace("<a ", "<a data-first hidden ", 1)}{"".join(news_card(p) for p in rest)}</section>'
                  '<p class="panel nw-none" id="nw-none" hidden>No posts with that tag yet.</p>\n' if rest else ""))
     else:
        lst = '<section class="panel nw-empty"><img src="img/news.png" alt=""><p>No news yet. Check back soon!</p></section>\n'
     tabs = '<nav class="nw-secs" aria-label="News sections">' + "".join(f'<a class="nw-sec{" on" if k == sec else ""}" href="{v[0]}"{" aria-current=\'page\'" if k == sec else ""}><img src="img/{"news" if k == "bloombot" else "news_gtd"}.png" alt="">{v[1]}<i>{sum(q["sec"] == k for q in POSTS)}</i></a>' for k, v in NEWS_SECS.items()) + "</nav>\n"
     body = hero("news", "News", ssub, "t_news") + f"""<main class="wrap nw" id="main">
{tabs}{lst}<section class="hband nw-band-cta">
<img class="hband-flower" src="img/flower.png" alt="">
<div class="hband-text"><h2>Get news first</h2><p>Join the support server for updates, giveaways and sneak peeks.</p></div>
<div class="hband-btns"><a class="brick discord" href="{SUPPORT}">{DISCORD_SVG}Join the server</a><a class="brick dark" href="news/feed.xml"><img src="img/news.png" alt="">RSS feed</a></div>
</section>
</main>
<script defer src="js/news.js?v={NEWSVER}"></script>
"""
     ld = '<script type="application/ld+json">' + _json.dumps({
        "@context": "https://schema.org", "@type": "Blog", "name": sname, "url": BASE + spath,
        "blogPost": [{"@type": "BlogPosting", "headline": p["title"], "url": BASE + p["url"], "datePublished": p["date"].isoformat()} for p in SP],
     }).replace("<", "\\u003c") + "</script>\n"
     open(spath, "w").write(page(stitle, sdesc, body, "n", spath, ld=rss + ld, kw=skw))

    os.makedirs("news", exist_ok=True)
    keep = set()
    for i, p in enumerate(POSTS):
        SP = [q for q in POSTS if q["sec"] == p["sec"]]
        k = SP.index(p)
        spath, sname = NEWS_SECS[p["sec"]][:2]
        newer = SP[k - 1] if k > 0 else None
        older = SP[k + 1] if k + 1 < len(SP) else None
        others = [q for q in SP if q is not p][:2]
        pn = "".join(
            f'<a class="nw-pn {cls}" href="{q["url"]}"><span>{lab}</span><strong>{e(q["title"])}</strong></a>'
            for q, cls, lab in ((older, "prev", "&larr; Older"), (newer, "next", "Newer &rarr;")) if q)
        heads = re.findall(r'<h2 id="([^"]+)">(.*?)</h2>', p["html"])
        toc = ('<nav class="nw-toc" aria-label="In this post"><span>In this post</span>'
               + "".join(f'<a href="{p["url"]}#{h}">{re.sub(r"<[^>]+>", "", t)}</a>' for h, t in heads) + "</nav>\n") if len(heads) >= 3 else ""
        # a # link next to each heading, to share one section
        ulog = p["sec"] == "gtd" and p["tag"].lower() in ("update", "event")
        body_html = re.sub(r'<(h[23]) id="([^"]+)">(.*?)</\1>', lambda m: f'<{m.group(1)} id="{m.group(2)}">{m.group(3)}<a class="nw-anchor" href="{p["url"]}#{m.group(2)}" aria-label="Link to this section">#</a></{m.group(1)}>', _ulog(p["html"]) if ulog else p["html"])
        body = f"""<main class="wrap nw nw-post" id="main">
<nav class="u-crumbs" aria-label="Breadcrumb"><a href="{spath}">{sname}</a><span aria-hidden="true">›</span><span>{e(p["title"])}</span></nav>
<article class="panel nw-art{" ulog" if ulog else ""}">
{'<div class="ul-top"><span>Update Log</span></div>' if ulog else ""}<header class="nw-head">
<span class="nw-band weld g-{p["color"]}"><img src="img/{p["icon"]}.png" alt="">{_tag(p)}</span>
<h1>{e(p["title"])}</h1>
<p class="nw-meta"><time datetime="{p["date"].isoformat()}">{_nice_date(p["date"])}</time><span aria-hidden="true">·</span><span>{p["mins"]} min read</span><span aria-hidden="true">·</span><span>{"Bloombot team" if p["sec"] == "bloombot" else "GTD update notes"}</span>
<button class="nw-share" type="button" id="nw-share" data-title="{e(p["title"])}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>Share</button></p>
</header>
{f'<img class="nw-hero-pic" src="{e(p["image"])}" alt="" decoding="async">' if p["image"] else ""}{toc}<div class="nw-body">
{body_html}
</div>
<div class="nw-end"><a class="brick dark sm" href="{spath}"><img src="img/{"news" if p["sec"] == "bloombot" else "news_gtd"}.png" alt="">All {sname}</a><a class="brick discord sm" href="{SUPPORT}">{DISCORD_SVG}Talk about it on Discord</a></div>
</article>
{f'<nav class="nw-pns" aria-label="More posts">{pn}</nav>' if pn else ""}
{f'<div class="sec-head"><h2>More {sname}</h2><a href="{spath}">All {sname} &rarr;</a></div><section class="nw-grid two">{"".join(news_card(q) for q in others)}</section>' if others else ""}
</main>
<script defer src="js/news.js?v={NEWSVER}"></script>
"""
        ld = '<script type="application/ld+json">' + _json.dumps([
            {"@context": "https://schema.org", "@type": "BlogPosting", "headline": p["title"], "description": p["summary"],
             "datePublished": p["date"].isoformat(), "url": BASE + p["url"], "image": BASE + (p["image"] or "img/og-v2.jpg"),
             "author": {"@type": "Organization", "name": "Bloombot"}, "publisher": {"@type": "Organization", "name": "Bloombot", "logo": {"@type": "ImageObject", "url": BASE + "img/logo.png"}}},
            {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": sname, "item": BASE + spath},
                {"@type": "ListItem", "position": 2, "name": p["title"], "item": BASE + p["url"]}]},
        ]).replace("<", "\\u003c") + "</script>\n"
        out = page(f'{e(p["title"])} · {sname}', e(p["summary"]), body, "n", p["url"], ld=rss + ld,
                   kw="Bloombot news, " + e(p["tag"]))
        out = (out.replace('<meta charset="utf-8">\n', '<meta charset="utf-8">\n<base href="/">\n', 1)
                  .replace("img/og-v2.jpg", p["image"] or "img/og-v2.jpg")
                  .replace('<meta property="og:type" content="website">', f'<meta property="og:type" content="article">\n<meta property="article:published_time" content="{p["date"].isoformat()}">', 1))
        if p["image"]:   # a cover picture has its own size
            out = re.sub(r'<meta property="og:image:(?:width|height)"[^>]*>\n', "", out)
        open(p["url"], "w").write(out)
        keep.add(p["url"])
    for f in _glob.glob("news/*.html"):   # a post that was renamed or removed
        if f.replace(os.sep, "/") not in keep:
            os.remove(f)

    items = "".join(
        f'<item><title>{e(p["title"])}</title><link>{BASE}{p["url"]}</link><guid>{BASE}{p["url"]}</guid>'
        f'<pubDate>{_dt.datetime.combine(p["date"], _dt.time(12)).strftime("%a, %d %b %Y %H:%M:%S +0000")}</pubDate><description>{e(p["summary"])}</description></item>\n'
        for p in POSTS[:20])
    open("news/feed.xml", "w").write(f'<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Bloombot news</title><link>{BASE}news.html</link>'
                                     f'<description>Updates and announcements from Bloombot, the Garden Tower Defense trading bot.</description><language>en</language>\n{items}</channel></rss>\n')


_news()

def _sitemap():
    import datetime, glob, subprocess
    today = datetime.date.today().isoformat()
    old = dict(re.findall(r"<loc>([^<]+)</loc><lastmod>([^<]+)</lastmod>", open("sitemap.xml").read())) if os.path.exists("sitemap.xml") else {}
    pages = [f.replace(os.sep, "/") for f in glob.glob("*.html") + glob.glob("news/*.html") if re.search(r'<meta name="robots" content="index', open(f).read())]
    order = {u or "index.html": i for i, u in enumerate(SITEMAP)}
    pages.sort(key=lambda f: (order.get(f, len(order)), f))
    rows = []
    for f in pages:
        loc = BASE + ("" if f == "index.html" else f)
        try:
            changed = subprocess.run(["git", "status", "--porcelain", "--", f], capture_output=True, text=True, check=True).stdout.strip()
        except Exception:
            changed = "?"
        mod = today if changed or loc not in old else old[loc]
        pri = "1.0" if f == "index.html" else "0.8"
        rows.append(f"<url><loc>{loc}</loc><lastmod>{mod}</lastmod><priority>{pri}</priority></url>\n")
    open("sitemap.xml", "w").write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(rows) + "</urlset>\n")
_sitemap()

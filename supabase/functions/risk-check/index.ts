// Records a browser check for the logged-in trader's session (sql/risk.sql), once per
// login. The site calls it after sign-in (js/captcha.js).
//
// POST { fp } with the trader's own Authorization: Bearer <access token>.
//   fp: a hash of stable browser traits (time zone, languages, platform, graphics...),
//       never the traits themselves. A change mid-session hints at a stolen login.
// Answers { ok, challenge }. challenge: true means the sign-in looked unusual, and the
// site shows one captcha now instead of in the middle of something else.
//
// The network type of the trader's IP (VPN, proxy, hosting, Tor) is looked up at
// proxycheck.io at most once a day per address. Only a salted hash of the IP is kept.
// Owners can switch the lookup off (Admin > Security). On its own the network never
// causes a check: the database caps it below every limit.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   RISK_IP_KEY  optional: a proxycheck.io API key (without one, 100 lookups a day)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deploy with "verify JWT" off: this function checks the login itself.

const SB_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const IP_KEY = Deno.env.get("RISK_IP_KEY") || "";
const ORIGINS = new Set(["https://bloombot-gtd.vercel.app"]);

function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.has(o) ? o : "https://bloombot-gtd.vercel.app",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// ── login token ─────────────────────────────────────────────────────────────
const enc = new TextEncoder();
function b64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
let jwks: { at: number; keys: Map<string, CryptoKey> } | null = null;
async function signingKey(kid: string): Promise<CryptoKey | null> {
  if (!jwks || Date.now() - jwks.at > 10 * 60e3 || (!jwks.keys.has(kid) && Date.now() - jwks.at > 30e3)) {
    try {
      const r = await fetch(SB_URL + "/auth/v1/.well-known/jwks.json", { signal: AbortSignal.timeout(5000) });
      const body = r.ok ? await r.json() : { keys: [] };
      const keys = new Map<string, CryptoKey>();
      for (const k of body.keys || []) {
        if (k.kty === "EC" && k.crv === "P-256" && typeof k.kid === "string") {
          keys.set(k.kid, await crypto.subtle.importKey("jwk", k, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]));
        }
      }
      jwks = { at: Date.now(), keys };
    } catch (e) {
      console.warn("jwks", e);
      if (!jwks) return null;
    }
  }
  return jwks.keys.get(kid) || null;
}
// The user and login session of a valid, unexpired login token, or null.
type Login = { user: string; session: string | null };
const sessionOf = (c: Record<string, unknown>) => typeof c.session_id === "string" ? c.session_id : null;
async function userOf(jwt: string): Promise<Login | null> {
  const parts = jwt.split(".");
  if (parts.length !== 3 || jwt.length > 8192) return null;
  let head: Record<string, unknown>, claims: Record<string, unknown>;
  try {
    head = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  } catch { return null; }
  if (head.alg === "ES256" && typeof head.kid === "string") {
    const key = await signingKey(head.kid);
    if (key) {
      const good = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, b64url(parts[2]),
        enc.encode(parts[0] + "." + parts[1])).catch(() => false);
      if (!good) return null;
      if (typeof claims.exp !== "number" || claims.exp * 1000 < Date.now()) return null;
      if (claims.role !== "authenticated" || typeof claims.sub !== "string") return null;
      if (typeof claims.iss === "string" && claims.iss !== SB_URL + "/auth/v1") return null;
      return { user: claims.sub, session: sessionOf(claims) };
    }
  }
  // Older (HS256) tokens or a key we don't know: ask Supabase Auth.
  try {
    const r = await fetch(SB_URL + "/auth/v1/user", {
      headers: { apikey: SERVICE, Authorization: "Bearer " + jwt }, signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const u = await r.json();
    // Auth accepted the token, so its claims can be read as they are.
    return typeof u?.id === "string" ? { user: u.id, session: sessionOf(claims) } : null;
  } catch { return null; }
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await fetch(SB_URL + "/rest/v1/rpc/" + fn, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(fn + " HTTP " + r.status + " " + (await r.text()).slice(0, 200));
  const out = await r.json();
  return out && typeof out === "object" ? out : {};
}

// ── network type ────────────────────────────────────────────────────────────
type Net = { kind: string; country: string; asn: string };
const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/, IPV6 = /^[0-9a-fA-F:]{2,39}$/;
async function lookup(ip: string): Promise<Net | null> {
  if (!IPV4.test(ip) && !IPV6.test(ip)) return null;
  try {
    const url = "https://proxycheck.io/v2/" + encodeURIComponent(ip) + "?vpn=1&asn=1" + (IP_KEY ? "&key=" + encodeURIComponent(IP_KEY) : "");
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const body = await r.json();
    const d = body?.[ip];
    if (!d || typeof d !== "object") { console.warn("ip lookup", body?.status, body?.message); return null; }
    const type = String(d.type || "").toLowerCase(), proxy = d.proxy === "yes";
    const kind = type === "tor" ? "tor" : type === "vpn" ? "vpn" : proxy ? "proxy"
      : type === "hosting" ? "hosting" : type === "business" ? "business" : type === "wireless" ? "mobile"
      : type === "residential" ? "residential" : "unknown";
    const asn = [d.asn, d.organisation || d.provider].filter((x) => typeof x === "string" && x).join(" ").slice(0, 80);
    return { kind, country: typeof d.isocode === "string" ? d.isocode.slice(0, 2) : "", asn };
  } catch (e) {
    console.warn("ip lookup failed", e);
    return null;
  }
}

Deno.serve(async (req) => {
  const head = { ...cors(req), "Content-Type": "application/json" };
  const reply = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: head });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return reply({ ok: false, error: "POST only" }, 405);

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  let fp = "";
  try {
    const body = await req.json();
    fp = typeof body?.fp === "string" && /^[0-9a-f]{16,64}$/.test(body.fp) ? body.fp : "";
  } catch { /* empty body */ }
  const login = jwt ? await userOf(jwt) : null;
  if (!login) return reply({ ok: false, error: "Log in again and retry." }, 401);
  if (!login.session) return reply({ ok: true, challenge: false });

  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 45);
  const ua = (req.headers.get("user-agent") || "").slice(0, 300);
  try {
    const seen = await rpc("risk_session_seen", { p_user: login.user, p_session: login.session, p_ip: ip || null, p_ua: ua || null, p_fp: fp || null });
    if (seen.ok !== true) return reply({ ok: true, challenge: false });
    let challenge = seen.challenge === true;
    if (seen.lookup === true) {
      const net = await lookup(ip);
      if (net) {
        const stored = await rpc("risk_ip_store", { p_user: login.user, p_session: login.session, p_ip: ip,
          p_kind: net.kind, p_country: net.country || null, p_asn: net.asn || null });
        challenge = challenge || stored.challenge === true;
      }
    }
    return reply({ ok: true, challenge });
  } catch (e) {
    console.error("risk check", e);
    return reply({ ok: false, error: "Couldn't check right now." }, 500);
  }
});

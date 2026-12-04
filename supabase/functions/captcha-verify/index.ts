// Checks a Cloudflare Turnstile answer for the logged-in trader and, when Cloudflare
// says it's good, lets them through for a while (captcha_passed in sql/captcha.sql).
//
// POST { token, action } with the trader's own Authorization: Bearer <access token>.
// Answers { ok: true } or { ok: false, error }.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   TURNSTILE_SECRET     required: the secret key of the Turnstile widget
//   TURNSTILE_HOSTNAMES  optional: comma-separated hostnames a token may come from
//                        (default bloombot-gtd.vercel.app)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Kept small on purpose (no supabase-js): it starts fast, checks the login token
// itself against the project's public signing keys, and asks Cloudflare at the
// same time. Deploy with "verify JWT" off: this function checks the login itself.

const SECRET = Deno.env.get("TURNSTILE_SECRET") || "";
const SB_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ORIGINS = new Set(["https://bloombot-gtd.vercel.app"]);
const HOSTS = new Set((Deno.env.get("TURNSTILE_HOSTNAMES") || "bloombot-gtd.vercel.app")
  .split(",").map((h) => h.trim().toLowerCase()).filter(Boolean));
// Actions the site asks for (js/captcha.js): a plain check, the owner's test, and the gated actions.
const ACTION = /^[A-Za-z0-9_-]{1,32}$/;

function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.has(o) ? o : "https://bloombot-gtd.vercel.app",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    // Let browsers cache the preflight, so the verify POST doesn't wait on an OPTIONS first.
    "Access-Control-Max-Age": "86400",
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

// ── Cloudflare ──────────────────────────────────────────────────────────────
// true / false, or null when Cloudflare couldn't be reached.
async function turnstileOk(token: string, action: string, ip: string): Promise<boolean | null> {
  try {
    const form = new URLSearchParams({ secret: SECRET, response: token });
    if (ip) form.set("remoteip", ip);
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body: form, signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error("siteverify HTTP " + r.status);
    const out = await r.json().catch(() => ({}));
    // Fail closed: the token must be good, from our site, and for the action the page asked for.
    // Cloudflare refuses a token used twice (timeout-or-duplicate).
    const ok = out.success === true
      && typeof out.hostname === "string" && HOSTS.has(out.hostname.toLowerCase())
      && out.action === action;
    if (!ok) console.warn("turnstile", out["error-codes"], out.hostname, out.action, action);
    return ok;
  } catch (e) {
    console.warn("turnstile unreachable", e);
    return null;
  }
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const r = await fetch(SB_URL + "/rest/v1/rpc/" + fn, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(fn + " HTTP " + r.status + " " + (await r.text()).slice(0, 200));
  return await r.json();
}

Deno.serve(async (req) => {
  const head = { ...cors(req), "Content-Type": "application/json" };
  const reply = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: head });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  // GET only wakes the function up (the site does this when a check opens).
  if (req.method === "GET") return reply({ ok: false, error: "POST only" });
  if (req.method !== "POST") return reply({ ok: false, error: "POST only" }, 405);
  if (!SECRET || !HOSTS.size) return reply({ ok: false, error: "The captcha isn't set up yet." }, 503);

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  let token = "", action = "";
  try {
    const body = await req.json();
    token = typeof body?.token === "string" ? body.token : "";
    action = typeof body?.action === "string" ? body.action : "";
  } catch { /* empty body */ }
  if (!jwt) return reply({ ok: false, error: "Log in again and retry." }, 401);
  if (!token || token.length > 2048 || !ACTION.test(action)) return reply({ ok: false, error: "No captcha answer." }, 400);

  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const [login, ok] = await Promise.all([userOf(jwt), turnstileOk(token, action, ip)]);
  if (!login) return reply({ ok: false, error: "Log in again and retry." }, 401);
  const user = login.user;
  if (ok === null) return reply({ ok: false, error: "Couldn't reach the captcha service. Try again." }, 502);

  let result: unknown = "";
  // A solved check also clears an "unusual login" flag on this session (sql/risk.sql); both at once.
  const cleared = ok && login.session
    ? rpc("risk_captcha_cleared", { p_user: user, p_session: login.session }).catch((e) => console.warn("risk_captcha_cleared", e))
    : null;
  try {
    result = await rpc("captcha_passed", { p_user: user, p_ok: ok });
  } catch (e) {
    console.error("captcha_passed", e);
    return reply({ ok: false, error: "Couldn't save that. Try again." }, 500);
  }
  await cleared;
  if (result === "throttled") return reply({ ok: false, error: "Too many tries. Wait an hour and try again." }, 429);
  return reply(result === "passed" ? { ok: true } : { ok: false, error: "That didn't work. Try again." });
});

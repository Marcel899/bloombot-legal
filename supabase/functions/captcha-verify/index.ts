// Checks a Cloudflare Turnstile answer for the logged-in trader and, when Cloudflare
// says it's good, lets them through for a while (captcha_passed in sql/captcha.sql).
//
// POST { token } with the trader's own Authorization: Bearer <access token>.
// Answers { ok: true } or { ok: false, error }.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   TURNSTILE_SECRET   required: the secret key of the Turnstile widget
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SECRET = Deno.env.get("TURNSTILE_SECRET") || "";
const ORIGINS = new Set(["https://bloombot-gtd.vercel.app"]);
const HOSTS = new Set(["bloombot-gtd.vercel.app"]);

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.has(o) ? o : "https://bloombot-gtd.vercel.app",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

Deno.serve(async (req) => {
  const head = { ...cors(req), "Content-Type": "application/json" };
  const reply = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: head });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return reply({ ok: false, error: "POST only" }, 405);
  if (!SECRET) return reply({ ok: false, error: "The captcha isn't set up yet." }, 503);

  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: who, error: authErr } = await sb.auth.getUser(jwt);
  if (authErr || !who?.user) return reply({ ok: false, error: "Log in again and retry." }, 401);

  let token = "";
  try {
    const body = await req.json();
    token = typeof body?.token === "string" ? body.token : "";
  } catch { /* empty body */ }
  if (!token || token.length > 4096) return reply({ ok: false, error: "No captcha answer." }, 400);

  let ok = false;
  try {
    const form = new URLSearchParams({ secret: SECRET, response: token });
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    if (ip) form.set("remoteip", ip);
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body: form, signal: AbortSignal.timeout(8000),
    });
    const out = await r.json().catch(() => ({}));
    // A token from another site using the same key isn't ours.
    ok = out.success === true && (!out.hostname || HOSTS.has(out.hostname));
    if (!ok) console.warn("turnstile", out["error-codes"], out.hostname);
  } catch (e) {
    console.warn("turnstile unreachable", e);
    return reply({ ok: false, error: "Couldn't reach the captcha service. Try again." }, 502);
  }

  const { data: result, error } = await sb.rpc("captcha_passed", { p_user: who.user.id, p_ok: ok });
  if (error) {
    console.error("captcha_passed", error.message);
    return reply({ ok: false, error: "Couldn't save that. Try again." }, 500);
  }
  if (result === "throttled") return reply({ ok: false, error: "Too many tries. Wait an hour and try again." }, 429);
  return reply(result === "passed" ? { ok: true } : { ok: false, error: "That didn't work. Try again." });
});

// Roblox OAuth 2.0. Swaps the one-time code from roblox-callback.html for a token and
// reads the player's Roblox id + username straight from Roblox. Then, by mode:
//   link  (logged in)  queue a roblox_verifications row (method 'oauth') for the bot,
//                      which links it like a verified About code.
//   login (logged out) sign in to the login that owns this Roblox id
//                      (roblox_login_user, never by username), or create a new login
//                      for it. Returns a one-time token_hash the site swaps for a session.
//   claim (logged in, no code) a login made with Roblox just connected Discord:
//                      queue the Roblox id saved on it (app_metadata, server-only).
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   ROBLOX_CLIENT_SECRET  required
//   ROBLOX_CLIENT_ID      optional (defaults to the Bloombot app)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from "jsr:@supabase/supabase-js@2";

const CLIENT_ID = Deno.env.get("ROBLOX_CLIENT_ID") || "5599238111365011302";
const CLIENT_SECRET = Deno.env.get("ROBLOX_CLIENT_SECRET") || "";
const REDIRECT = "https://bloombot-gtd.vercel.app/roblox-callback.html";
const ORIGINS = new Set(["https://bloombot-gtd.vercel.app"]);
const NAME = /^[A-Za-z0-9_]{3,20}$/;
const SIGNUP_DOMAIN = "bloombot-gtd.vercel.app";   // placeholder address, nothing is ever sent to it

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

async function roblox(path: string, body: Record<string, string>): Promise<Response> {
  return await fetch("https://apis.roblox.com/oauth/v1/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(8000),
  });
}

type Rbx = { id: string; name: string; picture: string };

// Code -> token -> user info. The token is revoked right after: we only need it once.
async function robloxUser(code: string, verifier: string): Promise<Rbx | string> {
  try {
    const tr = await roblox("token", {
      grant_type: "authorization_code", code, code_verifier: verifier,
      client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT,
    });
    const tok = await tr.json().catch(() => ({}));
    if (!tr.ok || !tok.access_token) {
      console.warn("roblox token", tr.status, tok.error, tok.error_description);
      return "Roblox said that login has run out. Try again.";
    }
    const ur = await fetch("https://apis.roblox.com/oauth/v1/userinfo", {
      headers: { Authorization: "Bearer " + tok.access_token }, signal: AbortSignal.timeout(8000),
    });
    const info = await ur.json().catch(() => ({}));
    roblox("token/revoke", { token: tok.refresh_token || tok.access_token, client_id: CLIENT_ID, client_secret: CLIENT_SECRET })
      .catch(() => {});
    if (!ur.ok) return "Roblox didn't answer. Try again in a minute.";
    const id = String(info.sub || ""), name = String(info.preferred_username || "");
    if (!/^\d{1,19}$/.test(id) || !NAME.test(name)) return "Roblox didn't send your username. Try again.";
    const pic = String(info.picture || "");
    return { id, name, picture: /^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//.test(pic) ? pic : "" };
  } catch (e) {
    console.warn("roblox oauth", e);
    return "Roblox didn't answer. Try again in a minute.";
  }
}

// Queue a Roblox link for the bot (same limits as the About-code flow).
async function queueLink(did: string, rbx: { id: string; name: string }): Promise<{ id?: number; error?: string; status?: number }> {
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await sb.from("roblox_verifications").select("id", { count: "exact", head: true })
    .eq("discord_id", did).gt("created_at", hourAgo);
  if ((count || 0) >= 6) return { error: "Too many tries. Wait an hour and try again.", status: 429 };
  const { data: busy } = await sb.from("roblox_verifications").select("id")
    .eq("discord_id", did).in("status", ["pending", "processing"]).limit(1);
  if (busy && busy.length) return { error: "Bloombot is still linking your last try. Give it a few seconds.", status: 409 };
  await sb.from("roblox_verifications").delete().eq("discord_id", did).in("status", ["waiting", "failed"]);
  const { data: row, error } = await sb.from("roblox_verifications")
    .insert({ discord_id: did, roblox_username: rbx.name, roblox_id: Number(rbx.id), code: "", method: "oauth", status: "pending" })
    .select("id").single();
  if (error || !row) {
    console.error("insert", error);
    return { error: /method/.test(error?.message || "") ? "Roblox login isn't switched on yet. Try again later." : "Couldn't save it. Try again.", status: 500 };
  }
  return { id: row.id };
}

const discordOf = (u: { identities?: { provider: string; id?: string; identity_data?: Record<string, unknown> }[] }) => {
  const dc = (u.identities || []).find((i) => i.provider === "discord");
  const did = String(dc?.identity_data?.provider_id || dc?.identity_data?.sub || dc?.id || "");
  return /^\d{5,25}$/.test(did) ? did : "";
};

Deno.serve(async (req) => {
  const h = cors(req);
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  if (!CLIENT_SECRET) return reply({ error: "Roblox login isn't switched on yet. Try again later." }, 503);

  let input: { code?: unknown; verifier?: unknown; mode?: unknown };
  try { input = await req.json(); } catch { return reply({ error: "Bad request." }, 400); }
  const mode = input.mode === "login" || input.mode === "claim" ? input.mode : "link";
  const code = typeof input.code === "string" ? input.code : "";
  const verifier = typeof input.verifier === "string" ? input.verifier : "";

  // ── login / sign up: no Bloombot session needed, the Roblox login is the proof ──
  if (mode === "login") {
    if (!code || code.length > 2048 || !/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return reply({ error: "That link ran out. Try again." }, 400);
    const rbx = await robloxUser(code, verifier);
    if (typeof rbx === "string") return reply({ error: rbx }, 400);
    let created = false;
    const look = await sb.rpc("roblox_login_user", { rid: Number(rbx.id) });
    if (look.error) { console.error("roblox_login_user", look.error); return reply({ error: "Roblox login isn't switched on yet. Try again later." }, 503); }
    let uid: string | null = look.data;
    if (!uid) {
      // New here: make a login for this Roblox account. The address is fixed per Roblox id,
      // so two tries at once can't make two logins.
      const { data: nu, error: ce } = await sb.auth.admin.createUser({
        email: `roblox-${rbx.id}@${SIGNUP_DOMAIN}`, email_confirm: true,
        user_metadata: { full_name: rbx.name, avatar_url: rbx.picture || undefined },
        app_metadata: { roblox_id: rbx.id, roblox_name: rbx.name, roblox_signup: true },
      });
      if (nu?.user) { uid = nu.user.id; created = true; }
      else {
        uid = (await sb.rpc("roblox_login_user", { rid: Number(rbx.id) })).data;
        if (!uid) { console.error("createUser", ce); return reply({ error: /function/.test(String(ce?.message)) ? "Roblox login isn't switched on yet. Try again later." : "Couldn't create your login. Try again." }, 500); }
      }
    }
    const { data: got } = await sb.auth.admin.getUserById(uid);
    const email = got?.user?.email;
    if (!email) return reply({ error: "This Bloombot account can't log in with Roblox. Log in with Discord instead." }, 400);
    const { data: link, error: le } = await sb.auth.admin.generateLink({ type: "magiclink", email });
    const token_hash = link?.properties?.hashed_token;
    if (le || !token_hash) { console.error("generateLink", le); return reply({ error: "Couldn't log you in. Try again." }, 500); }
    return reply({ token_hash, created, username: rbx.name });
  }

  // ── link / claim: the caller must be logged in with Discord ──
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: auth, error: authErr } = await sb.auth.getUser(jwt);
  if (authErr || !auth?.user) return reply({ error: "Log in again and retry." }, 401);
  const did = discordOf(auth.user);
  if (!did) return reply({ error: "Connect Discord first." }, 400);

  if (mode === "claim") {
    const am = auth.user.app_metadata || {};
    const rid = String(am.roblox_id || ""), name = String(am.roblox_name || "");
    if (!am.roblox_signup || !/^\d{1,19}$/.test(rid) || !NAME.test(name)) return reply({ error: "Nothing to link." }, 400);
    const { data: owner } = await sb.rpc("roblox_login_user", { rid: Number(rid) });
    // Someone else has since verified this Roblox account: never move it silently.
    if (owner && owner !== auth.user.id) return reply({ error: "That Roblox account is linked to another Bloombot account now." }, 409);
    if (owner === auth.user.id) {
      const { data: v } = await sb.from("roblox_verifications").select("status").eq("discord_id", did).eq("roblox_id", Number(rid))
        .eq("status", "verified").limit(1);
      if (v && v.length) return reply({ done: true });
    }
    const q = await queueLink(did, { id: rid, name });
    return q.error ? reply({ error: q.error }, q.status) : reply({ id: q.id, username: name });
  }

  if (!code || code.length > 2048 || !/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return reply({ error: "That link ran out. Try again." }, 400);
  const rbx = await robloxUser(code, verifier);
  if (typeof rbx === "string") return reply({ error: rbx }, 400);
  const q = await queueLink(did, rbx);
  if (q.error) return reply({ error: q.error }, q.status);
  return reply({ id: q.id, username: rbx.name });
});

/* Checks for risky actions (sql/captcha.sql, sql/risk.sql, supabase/functions/captcha-verify
   and risk-check). Supabase decides everything; this file only shows what it asked for.
   BBCaptcha.wrapFetch sees Supabase's answer and:
     captcha:required -> shows a Cloudflare Turnstile check, has the edge function verify it,
                         then sends the same request once more;
     reauth:required  -> asks the trader to log in again;
     rate:limited     -> says to wait.
   The stopped request is reported back (risk_report) so owners see it: a stop rolls back
   its own log entry. Error messages become plain words, so pages need no changes.
   BBCaptcha.checkSession runs once per login and tab: it sends a hash of stable browser
   traits to risk-check, and shows one check right away when the sign-in looked unusual.
   Cloudflare's script only loads when a check is actually needed. */
(function () {
  "use strict";
  var SB = "https://rkzgsndfzzgezoltddvx.supabase.co";
  var PERSON = "Show us you're a person to continue.";
  var REASONS = {
    new_account: "Your login is new, so we check once that you're a person.",
    new_login: "Your login is new, so we check once that you're a person.",
    new_discord: "Your Discord account is new, so we check once that you're a person.",
    young_discord: "Your Discord account is new, so we check once that you're a person.",
    too_fast: "You're doing that very quickly. Show us you're a person to keep going.",
    burst: "You're doing that very quickly. Show us you're a person to keep going.",
    unusual_login: "This sign-in looked a little unusual, so we check once that it's you.",
    new_device: "This is a new device for your account, so we check once that it's you.",
    device_changed: "Something about this browser changed, so we check that it's still you.",
    fingerprint_changed: "Something about this browser changed, so we check that it's still you.",
    recent_security_change: "You changed a security setting a moment ago, so we check once more.",
    ip_vpn: "Your connection looks like a VPN or shared network, so we check once that you're a person.",
    ip_proxy: "Your connection looks like a VPN or shared network, so we check once that you're a person.",
    ip_hosting: "Your connection looks like a VPN or shared network, so we check once that you're a person.",
    ip_tor: "Your connection looks like a VPN or shared network, so we check once that you're a person.",
    flagged: "Your account needs a quick check before this.",
    reported: "Your account needs a quick check before this.",
  };
  /* Plain words for what Supabase sends back. Pages show error.message as it is. */
  var MSG = {
    captcha: "Finish the quick check to do that.",
    reauth: "Log in again to do that. It keeps your account safe.",
    rate: "You've done that a lot in the last hour. Try again later.",
  };
  var scriptP = null, open = null;

  function loadScript() {
    if (window.turnstile) return Promise.resolve();
    if (!scriptP) {
      scriptP = new Promise(function (ok, bad) {
        var s = document.createElement("script");
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        s.async = true;
        s.onload = ok;
        s.onerror = function () { scriptP = null; bad(new Error("The captcha didn't load. Check your connection.")); };
        document.head.appendChild(s);
      });
    }
    return scriptP;
  }

  /* Wake the verify function while the user solves, so its cold start isn't waited on.
     The custom header makes the browser send (and cache, Access-Control-Max-Age) the CORS
     preflight now, so the real POST after solving goes out straight away. */
  var warmAt = 0;
  function warm() {
    if (Date.now() - warmAt < 60e3) return;
    warmAt = Date.now();
    try { fetch(SB + "/functions/v1/captcha-verify", { method: "GET", credentials: "omit", headers: { "x-client-info": "bb-warm" } }).catch(function () {}); } catch (e) { /* fine */ }
  }

  /* Logged in: connect to Cloudflare and fetch its script while the browser is idle, so a
     check that shows up later starts solving at once instead of downloading first. */
  function prefetch() {
    try {
      if (!document.querySelector('link[href="https://challenges.cloudflare.com"]')) {
        var l = document.createElement("link");
        l.rel = "preconnect"; l.href = "https://challenges.cloudflare.com"; l.crossOrigin = "";
        document.head.appendChild(l);
      }
    } catch (e) { /* fine */ }
    var go = function () { loadScript().catch(function () {}); };
    if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 5000 }); else setTimeout(go, 2000);
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  /* Show the check. Resolves true once the edge function accepted an answer, false if closed. */
  function solve(o) {
    if (open) return open;
    warm();
    var scriptReady = loadScript();
    open = new Promise(function (done) {
      var prev = document.activeElement;
      var wrap = el("div", "bbcap");
      var box = el("div", "bbcap-box");
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-labelledby", "bbcap-h");
      box.tabIndex = -1;
      var h = el("h2", null, o.test ? "Test the captcha" : "Quick check");
      h.id = "bbcap-h";
      var p = el("p", null, o.test ? "Solve it once to check the keys work. Nothing else happens." : (REASONS[o.reason] || PERSON));
      var slot = el("div", "bbcap-w");
      var err = el("p", "bbcap-err");
      err.setAttribute("role", "alert");
      err.hidden = true;
      var cancel = el("button", "bbcap-x", "Cancel");
      cancel.type = "button";
      box.append(h, p, slot, err, cancel);
      wrap.appendChild(box);
      document.body.appendChild(wrap);
      box.focus();
      var widget = null, finished = false;
      // Turnstile actions: 1-32 letters, digits, _ or -. The server checks the token was made for it.
      var act = o.test ? "test" : (/^[A-Za-z0-9_-]{1,32}$/.test(o.action || "") ? o.action : "check");
      function finish(ok) {
        if (finished) return;
        finished = true;
        try { if (widget != null && window.turnstile) window.turnstile.remove(widget); } catch (e) { /* gone */ }
        wrap.remove();
        document.removeEventListener("keydown", onKey, true);
        if (prev && prev.focus) try { prev.focus(); } catch (e) { /* fine */ }
        open = null;
        done(ok);
      }
      function fail(msg) { err.textContent = msg; err.hidden = false; }
      function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); finish(false); } }
      document.addEventListener("keydown", onKey, true);
      cancel.onclick = function () { finish(false); };
      wrap.addEventListener("click", function (e) { if (e.target === wrap) finish(false); });

      scriptReady.then(function () {
        if (finished) return;
        widget = window.turnstile.render(slot, {
          sitekey: o.siteKey,
          action: act,
          theme: document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark",
          callback: function (token) {
            err.hidden = true;
            fetch(SB + "/functions/v1/captcha-verify", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: "Bearer " + o.accessToken, apikey: o.apiKey },
              body: JSON.stringify({ token: token, action: act }),
            }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
              if (j && j.ok) finish(true);
              else { fail((j && j.error) || "That didn't work. Try again."); try { window.turnstile.reset(widget); } catch (e) { /* fine */ } }
            }, function () { fail("Couldn't reach the server. Try again."); try { window.turnstile.reset(widget); } catch (e) { /* fine */ } });
          },
          "error-callback": function () { fail("The captcha had a problem. Try again in a moment."); },
          "expired-callback": function () { try { window.turnstile.reset(widget); } catch (e) { /* fine */ } },
        });
      }, function (e) { fail(e.message); });
    });
    return open;
  }

  /* "Log in again" box. Resolves once closed. */
  var reauthOpen = null;
  function reauth(reasons) {
    if (reauthOpen) return reauthOpen;
    var why = reasons.indexOf("session_ended") >= 0 ? "This login was signed out, so changes need a fresh login."
      : reasons.indexOf("device_changed") >= 0 || reasons.indexOf("fingerprint_changed") >= 0
        ? "This login is being used from a browser that looks different from the one that signed in. To keep your account safe, log in again."
      : reasons.indexOf("recent_security_change") >= 0 ? "You changed a security setting a moment ago. Log in again to confirm it's you."
      : "This needs a fresh login. It keeps your account safe.";
    reauthOpen = new Promise(function (done) {
      var prev = document.activeElement;
      var wrap = el("div", "bbcap");
      var box = el("div", "bbcap-box");
      box.setAttribute("role", "alertdialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-labelledby", "bbcap-h");
      box.tabIndex = -1;
      var h = el("h2", null, "Log in again");
      h.id = "bbcap-h";
      var go = el("button", "bbcap-go", "Log in again");
      go.type = "button";
      var later = el("button", "bbcap-x", "Not now");
      later.type = "button";
      box.append(h, el("p", null, why), go, el("br"), later);
      wrap.appendChild(box);
      document.body.appendChild(wrap);
      go.focus();
      function close() {
        wrap.remove();
        document.removeEventListener("keydown", onKey, true);
        reauthOpen = null;
        if (prev && prev.focus) try { prev.focus(); } catch (e) { /* fine */ }
        done();
      }
      function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); close(); } }
      document.addEventListener("keydown", onKey, true);
      later.onclick = close;
      go.onclick = function () {
        close();
        if (window.BB && window.BB.login) window.BB.login(); else location.reload();
      };
    });
    return reauthOpen;
  }

  /* The same answer with a readable message (details and hint kept). */
  function plain(res, j, text) {
    if (!j) return res;
    j.message = text;
    return new Response(JSON.stringify(j), { status: res.status, statusText: res.statusText, headers: res.headers });
  }

  /* A fetch for supabase.createClient({ global: { fetch } }). getClient() returns the client. */
  function wrapFetch(getClient, apiKey) {
    var base = window.fetch.bind(window);
    var siteKey = null;
    function report(action) {
      var sb = getClient();
      if (sb && action) sb.rpc("risk_report", { p_action: action }).then(function () {}, function () {});
    }
    return function (input, init) {
      return base(input, init).then(function (res) {
        if (res.status !== 400 && res.status !== 500) return res;
        return res.clone().text().then(function (body) {
          var kind = /captcha:required/.test(body) ? "captcha" : /reauth:required/.test(body) ? "reauth" : /rate:limited/.test(body) ? "rate" : "";
          if (!kind) return res;
          var j = null, reason = "", action = "";
          try { j = JSON.parse(body); reason = j.details || ""; action = j.hint || ""; } catch (e) { /* plain text */ }
          // The server sends the site key with "captcha:required", so no extra round trip is needed.
          var sent = /captcha:required (0x[A-Za-z0-9_-]{10,100})/.exec(body);
          if (sent) siteKey = sent[1];
          report(action);
          if (kind === "rate") return plain(res, j, MSG.rate);
          if (kind === "reauth") { reauth(String(reason).split(",")); return plain(res, j, MSG.reauth); }
          warm(); loadScript().catch(function () {}); // both ready by the time the dialog shows
          var sb = getClient();
          if (!sb) return plain(res, j, MSG.captcha);
          return Promise.all([
            siteKey ? Promise.resolve(siteKey) : sb.rpc("captcha_site_key").then(function (r) { return r.data && r.data.enabled ? (siteKey = r.data.site_key) : null; }),
            sb.auth.getSession().then(function (r) { return r.data && r.data.session ? r.data.session.access_token : null; }),
          ]).then(function (v) {
            if (!v[0] || !v[1]) return plain(res, j, MSG.captcha);
            return solve({ siteKey: v[0], accessToken: v[1], apiKey: apiKey, reason: reason, action: action }).then(function (ok) {
              return ok ? base(input, init) : plain(res, j, MSG.captcha); // the first try was rolled back, so sending it again is safe
            });
          });
        }, function () { return res; });
      });
    };
  }

  /* ── once per login: browser check ─────────────────────────────────────
     A hash of traits that stay the same for a browser (time zone, languages, platform,
     cores, memory, touch). No canvas or screen size, and the traits never leave the page. */
  function fingerprint() {
    var n = navigator;
    var parts = [
      (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; } })(),
      (n.languages || [n.language || ""]).join(","), n.platform || "",
      n.hardwareConcurrency || 0, n.deviceMemory || 0, n.maxTouchPoints || 0,
    ].join("|");
    if (!window.crypto || !crypto.subtle) return Promise.resolve("");
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode("bb-fp1|" + parts)).then(function (d) {
      return Array.prototype.map.call(new Uint8Array(d).slice(0, 16), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    }, function () { return ""; });
  }
  function claims(jwt) {
    try {
      var p = String(jwt).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(atob(p + "===".slice((p.length + 3) % 4)));
    } catch (e) { return null; }
  }
  var checked = {};
  function checkSession(getClient, apiKey, session) {
    var tok = session && session.access_token, c = claims(tok), sid = c && c.session_id;
    if (!sid || checked[sid]) return;
    checked[sid] = true;
    prefetch();
    try {
      if (sessionStorage.getItem("bb-rc:" + sid)) return;
      sessionStorage.setItem("bb-rc:" + sid, "1");
    } catch (e) { /* private mode: once per page load */ }
    fingerprint().then(function (fp) {
      return fetch(SB + "/functions/v1/risk-check", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok, apikey: apiKey },
        body: JSON.stringify({ fp: fp }),
      });
    }).then(function (r) { return r.json(); }).then(function (j) {
      var sb = getClient();
      if (!j || !j.challenge || !sb) return;
      return sb.rpc("captcha_site_key").then(function (r) {
        if (r.data && r.data.enabled) return solve({ siteKey: r.data.site_key, accessToken: tok, apiKey: apiKey, reason: "unusual_login", action: "login" });
      });
    }).catch(function () { /* checked again at the next protected action */ });
  }

  window.BBCaptcha = { solve: solve, wrapFetch: wrapFetch, checkSession: checkSession };
})();

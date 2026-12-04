/* Captcha for suspect users and actions (sql/captcha.sql, supabase/functions/captcha-verify).
   Supabase stops a risky action with the error "captcha:required". BBCaptcha.wrapFetch
   sees that answer, shows a Cloudflare Turnstile check, has the edge function verify it,
   then sends the same request once more. Pages need no changes of their own.
   Cloudflare's script only loads when a check is actually needed. */
(function () {
  "use strict";
  var SB = "https://rkzgsndfzzgezoltddvx.supabase.co";
  var REASONS = {
    new_account: "Your login is new, so we check once that you're a person.",
    too_fast: "You're doing that very quickly. Show us you're a person to keep going.",
    flagged: "Your account needs a quick check before this.",
    reported: "Your account needs a quick check before this.",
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

  /* Wake the verify function while the user solves, so its cold start isn't waited on. */
  var warmAt = 0;
  function warm() {
    if (Date.now() - warmAt < 60e3) return;
    warmAt = Date.now();
    try { fetch(SB + "/functions/v1/captcha-verify", { method: "GET", credentials: "omit" }).catch(function () {}); } catch (e) { /* fine */ }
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
      var p = el("p", null, o.test ? "Solve it once to check the keys work. Nothing else happens." : (REASONS[o.reason] || "Show us you're a person to continue."));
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

  /* A fetch for supabase.createClient({ global: { fetch } }). getClient() returns the client. */
  function wrapFetch(getClient, apiKey) {
    var base = window.fetch.bind(window);
    var siteKey = null;
    return function (input, init) {
      return base(input, init).then(function (res) {
        if (res.status !== 400 && res.status !== 500) return res;
        return res.clone().text().then(function (body) {
          if (body.indexOf("captcha:required") < 0) return res;
          warm(); loadScript().catch(function () {}); // both ready by the time the dialog shows
          var reason = "", action = "";
          try { var j = JSON.parse(body); reason = j.details || ""; action = j.hint || ""; } catch (e) { /* plain text */ }
          var sb = getClient();
          if (!sb) return res;
          return Promise.all([
            siteKey ? Promise.resolve(siteKey) : sb.rpc("captcha_site_key").then(function (r) { return r.data && r.data.enabled ? (siteKey = r.data.site_key) : null; }),
            sb.auth.getSession().then(function (r) { return r.data && r.data.session ? r.data.session.access_token : null; }),
          ]).then(function (v) {
            if (!v[0] || !v[1]) return res;
            return solve({ siteKey: v[0], accessToken: v[1], apiKey: apiKey, reason: reason, action: action }).then(function (ok) {
              return ok ? base(input, init) : res; // the first try was rolled back, so sending it again is safe
            });
          });
        }, function () { return res; });
      });
    };
  }

  window.BBCaptcha = { solve: solve, wrapFetch: wrapFetch };
})();

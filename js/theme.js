/* Light / dark theme. Loaded in <head> without defer so the page never flashes the wrong theme. Dark is the default. */
(function () {
  var KEY = "bb_theme";
  var root = document.documentElement;
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(t) {
    root.setAttribute("data-theme", t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", t === "light" ? "#eef3f8" : "#13151b");
    var c = document.querySelector('meta[name="color-scheme"]');
    if (c) c.setAttribute("content", t);
    var b = document.getElementById("themebtn");
    if (b) {
      var next = t === "light" ? "dark" : "light";
      b.setAttribute("aria-label", "Switch to " + next + " mode");
      b.title = "Switch to " + next + " mode";
      b.setAttribute("aria-pressed", t === "light" ? "true" : "false");
    }
  }
  /* load the self-hosted web font without blocking the first paint (no Google request) */
  var f = document.createElement("link");
  f.rel = "stylesheet";
  f.href = "/fonts/fonts.css?v=1";
  document.head.appendChild(f);
  apply(saved() === "light" ? "light" : "dark");
  /* signed in or not, as far as this browser knows: pages size their loading
     state for it so nothing below jumps when the real answer arrives */
  try { root.setAttribute("data-auth", localStorage.getItem("sb-rkzgsndfzzgezoltddvx-auth-token") ? "in" : "out"); } catch (e) {}
  /* "Match my banner": the last banner colours, before the first paint (js/app.js checks them after sign-in) */
  try {
    var bt = localStorage.getItem("bb_bantheme") === "1" && localStorage.getItem("bb_bantheme_k");
    if (bt && /^[a-z]+$/.test(bt)) root.setAttribute("data-bt", bt);
  } catch (e) {}
  /* switch and remember (the top-bar button and Profile settings → Website look) */
  function set(t) {
    root.classList.add("theme-anim");
    apply(t);
    try { localStorage.setItem(KEY, t); } catch (e) {}
    setTimeout(function () { root.classList.remove("theme-anim"); }, 400);
    try { document.dispatchEvent(new CustomEvent("bb:theme", { detail: t })); } catch (e) {}
  }
  window.bbSetTheme = function (t) { set(t === "light" ? "light" : "dark"); };
  document.addEventListener("DOMContentLoaded", function () {
    apply(root.getAttribute("data-theme"));
    var b = document.getElementById("themebtn");
    if (!b) return;
    b.addEventListener("click", function () {
      set(root.getAttribute("data-theme") === "light" ? "dark" : "light");
    });
  });
})();
/* Prefetch same-site pages on hover / touch so clicks open instantly (works in Firefox too). */
(function () {
  var done = {};
  function go(e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a || a.origin !== location.origin || a.target === "_blank") return;
    var u = a.pathname;
    if (!/\.html$|\/$/.test(u) || u === location.pathname || done[u]) return;
    done[u] = 1;
    var l = document.createElement("link");
    l.rel = "prefetch"; l.href = u; l.as = "document";
    document.head.appendChild(l);
  }
  document.addEventListener("mouseover", go, { passive: true });
  document.addEventListener("touchstart", go, { passive: true });
  document.addEventListener("focusin", go);
})();

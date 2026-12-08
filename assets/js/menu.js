// Menu button for small screens. The page adds the "js" class in <head>;
// without JS the nav simply stays visible.
(function () {
  var btn = document.querySelector(".bu-menu-btn");
  var nav = document.getElementById("site-nav");
  if (!btn || !nav) return;
  function setOpen(open) {
    btn.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
  }
  btn.addEventListener("click", function () {
    var open = btn.getAttribute("aria-expanded") !== "true";
    setOpen(open);
    if (open) { var first = nav.querySelector("a"); if (first) first.focus(); }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && btn.getAttribute("aria-expanded") === "true") { setOpen(false); btn.focus(); }
  });
  // Close after following a link (a jump on the same page left the menu covering where you landed),
  // and when keyboard focus moves on past the menu, so it never hides the focused element (review round 2).
  nav.addEventListener("click", function (e) { if (e.target.closest("a")) setOpen(false); });
  nav.addEventListener("focusout", function (e) {
    if (btn.getAttribute("aria-expanded") !== "true") return;
    var to = e.relatedTarget;
    if (to && !nav.contains(to) && to !== btn) setOpen(false);
  });
})();

// Copy buttons on code blocks (guides). Without JS the code is still selectable.
(function () {
  if (!navigator.clipboard) return;
  document.querySelectorAll(".bu-code").forEach(function (block) {
    var bar = block.querySelector(".bu-code__bar");
    var code = block.querySelector("code");
    if (!bar || !code) return;
    var btn = document.createElement("button");
    var what = bar.textContent.trim();
    var said = document.createElement("span");          // tells screen readers the copy worked
    said.className = "bu-sr";
    said.setAttribute("aria-live", "polite");
    btn.type = "button";
    btn.className = "bu-copy";
    btn.textContent = "Copy";
    btn.setAttribute("aria-label", "Copy " + what);
    btn.addEventListener("click", function () {
      navigator.clipboard.writeText(code.textContent).then(function () {
        btn.textContent = "Copied";
        said.textContent = what + " copied";
      }, function () {
        btn.textContent = "Select and copy";
        said.textContent = "Couldn't copy. Select the text and copy it yourself.";
      });
      setTimeout(function () { btn.textContent = "Copy"; said.textContent = ""; }, 2000);
    });
    bar.appendChild(btn);
    bar.appendChild(said);
  });
})();

// Header: hides while scrolling down, comes back on any scroll up or when focus moves into it.
// Back to top: past the first screen and a half (or halfway down a short page), it shows while scrolling up, like the header, and
// hides again while scrolling down, so it never sits over the words being read (review round 3:
// with large text it covered a merchant name and step text).
(function () {
  var header = document.querySelector(".bu-header");
  var menuBtn = document.querySelector(".bu-menu-btn");
  var footer = document.querySelector(".bu-footer");
  var top = document.createElement("a");
  top.className = "bu-top";
  top.href = "#main";
  top.innerHTML = '<span aria-hidden="true">↑</span>Top';
  document.body.appendChild(top);
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  top.addEventListener("click", function (e) {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: reduce.matches ? "auto" : "smooth" });
    var logo = document.querySelector(".bu-header .bu-logo");
    if (logo) logo.focus({ preventScroll: true });
  });
  if (header) header.addEventListener("focusin", function () { header.classList.remove("is-hidden"); });
  // A jump to a section (a link to #something on this page, or arriving at one from another page) moves
  // the page down without the reader scrolling, so the header stays until they scroll themselves
  // (Glenn, 7 Dec 2026: it vanished straight after a jump from the menu).
  var pinned = !!location.hash;
  function pin() { pinned = true; if (header) header.classList.remove("is-hidden"); }
  function unpin() { pinned = false; }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href*="#"]');
    if (a && a !== top && a.hash && a.host === location.host && a.pathname === location.pathname) pin();
  });
  window.addEventListener("hashchange", pin);
  ["wheel", "touchmove", "mousedown"].forEach(function (t) { window.addEventListener(t, unpin, { passive: true }); });
  window.addEventListener("keydown", function (e) {
    if (/^(PageUp|PageDown|ArrowUp|ArrowDown|Home|End| |Spacebar)$/.test(e.key) &&
        !(e.target.closest && e.target.closest("input, textarea, select, [contenteditable]"))) unpin();
  });
  var last = window.scrollY, ticking = false, wantTop = false;
  function update() {
    var y = window.scrollY;
    var menuOpen = menuBtn && menuBtn.getAttribute("aria-expanded") === "true";
    if (header) {
      if (pinned || y < 120 || y < last - 4 || menuOpen) header.classList.remove("is-hidden");
      else if (y > last + 4) header.classList.add("is-hidden");
    }
    // A screen and a half down, or halfway down a shorter page (Glenn, 8 Dec 2026: What's down? on a big
    // screen is about three screens tall, so a screen and a half only came at the footer, or never).
    var far = Math.min(window.innerHeight * 1.5, (document.documentElement.scrollHeight - window.innerHeight) / 2);
    if (y <= far) wantTop = false;
    else if (y < last - 4) wantTop = true;
    else if (y > last + 4) wantTop = false;
    top.classList.toggle("is-shown", wantTop || document.activeElement === top);
    // Stop above the footer instead of covering it (Glenn, 7 Dec: it hid "Built by JigLab")
    var lift = footer ? Math.max(0, window.innerHeight - footer.getBoundingClientRect().top) : 0;
    top.style.setProperty("--bu-top-lift", lift + "px");
    last = y;
    ticking = false;
  }
  window.addEventListener("scroll", function () {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  window.addEventListener("resize", function () {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  });
  top.addEventListener("blur", function () { if (!wantTop) top.classList.remove("is-shown"); });
  update();
})();

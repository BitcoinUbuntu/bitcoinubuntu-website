// What's down? Reads whats-down.json (written every 5 minutes by whats-down/check.py) and draws the page.
// Plan: ../../status-wiring.md. Two cases only: fresh readings (up to 15 minutes old), or "We can't check
// right now" with a plain list of links. Old readings are never shown as current. Without JS the static
// page stays as it is: the plain list of status pages (build.py --ship), or in the prototype the labelled sample.
(function () {
  "use strict";
  var main = document.getElementById("main");
  if (!main) return;
  if (!window.fetch) {                                   // an old browser: say so, the plain list stays (review round 4)
    var c = document.getElementById("wd-checked");
    if (c && !document.querySelector(".bu-sample")) c.textContent = "This browser can’t show our live readings. Each company’s own status page is linked below.";
    if (main.classList.contains("is-loading")) main.className = "bu-status is-static";   // the question, no key (bu.css)
    return;
  }
  var SRC = main.getAttribute("data-source");          // the one address; on the live site, the server's
  var FRESH_MS = 15 * 60 * 1000;
  var TIMEOUT_MS = 8000;
  var POLL_MS = 5 * 60 * 1000;
  var STATES = {
    ok: { word: "Working", cls: "" },
    warn: { word: "Some problems", cls: " bu-service__state--problem", say: "has problems", says: "have problems", u: "u-problem" },
    down: { word: "Down", cls: " bu-service__state--down", say: "is down", says: "are down", u: "u-down" },
    maint: { word: "Maintenance", cls: " bu-service__state--maint", say: "has planned maintenance", says: "have planned maintenance", u: "u-maint" },
    quiet: { word: "Not answering us", cls: "", say: "isn’t answering us", says: "aren’t answering us", u: "u-gone" }
  };
  var ORDER = ["down", "warn", "maint", "quiet"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var list = JSON.parse(document.getElementById("wd-services").textContent);   // names and links, from build.py

  var el = {
    sample: document.querySelector(".bu-sample"),
    summary: document.getElementById("wd-summary"),
    checked: document.getElementById("wd-checked"),
    key: document.getElementById("wd-key"),
    board: document.getElementById("wd-board"),
    planned: document.getElementById("wd-planned")
  };
  var data = null, shown = "", skew = 0, waiting = false;
  function nowMs() { return Date.now() + skew; }   // the server's clock when we know it: a phone's clock can be wrong

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hm(t) { var d = new Date(t); return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()); }
  function day(t) { var d = new Date(t); return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()]; }
  function ago(ms) {
    var m = Math.floor(ms / 60000);
    return m < 1 ? "just now" : m === 1 ? "1 minute ago" : m + " minutes ago";
  }
  function andList(a) {
    return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
  }

  function valid(d) {
    if (!d || d.version !== 1 || !Array.isArray(d.groups) || !d.services) return false;
    if (isNaN(Date.parse(d.checked_at))) return false;
    return d.groups.every(function (g) {
      return Array.isArray(g.ids) && g.ids.every(function (id) {
        var s = d.services[id];
        return s && STATES[s.state] && Array.isArray(s.day);
      });
    });
  }

  function load() {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, TIMEOUT_MS);
    return fetch(SRC + (SRC.indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now(),
                 { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error(r.status);
        var srv = Date.parse(r.headers.get("Date") || "");   // exposed by the server's CORS headers
        if (!isNaN(srv)) skew = srv - Date.now();
        return r.json();
      })
      .then(function (d) { if (!valid(d)) throw new Error("shape"); data = d; })
      .catch(function () { /* keep the last data we had: render() decides whether it's still fresh */ })
      .then(function () { clearTimeout(timer); render(); });
  }

  // ---- the 24-hour line: working spells and trouble spells, widths by duration ----
  // A "some problems" spell is drawn as whole 7 px waves, the key's, and never stretched (Glenn, 9 Dec 2026: "Snap
  // them"). Each spell's width is snapped to the nearest whole number of waves, two at least, and the working line
  // beside it takes up the difference (at most 3.5 px, under a 5-minute spell's 12 px minimum). Whole waves: every
  // spell starts and ends on the line, rising, so 5-minute spells side by side join as one unbroken wave ("5 minutes
  // on 5 minutes on 5 minutes"). Only a spell nearly as long as the line, which can't grow, is squeezed to fit, by
  // under 1%. Before this, the same day: waves stretched up to 25% to fit the spell; a long wave clipped mid-curve;
  // and a 7 px background tile that phones with a pixel ratio like 2.625 or 3 drew with a notch at every join ("it
  // looks a bit jagged"). fitWaves runs once the rows are laid out, and again when the width changes.
  var WAVE = '<svg width="100%" height="8" focusable="false" aria-hidden="true">' +
    '<path fill="none" stroke="#d9700a" stroke-width="2" stroke-linecap="round"/></svg>';
  function fitWaves() {
    var ws = el.board.querySelectorAll(".bu-line .warn"), i, w = [];
    for (i = 0; i < ws.length; i++) {                    // back to the spell's share of the day, then measure
      if (!ws[i].getAttribute("data-flex")) ws[i].setAttribute("data-flex", ws[i].style.flex);
      ws[i].style.flex = ws[i].getAttribute("data-flex");
    }
    for (i = 0; i < ws.length; i++) w[i] = ws[i].getBoundingClientRect().width;
    for (i = 0; i < ws.length; i++) if (w[i]) ws[i].style.flex = "0 1 " + 7 * Math.max(2, Math.round(w[i] / 7)) + "px";
    for (i = 0; i < ws.length; i++) {
      var x = ws[i].getBoundingClientRect().width;       // 7 px a wave, unless the line couldn't make room
      if (!x) continue;
      var n = 2 * Math.max(1, Math.round(x / 7)), h = x / n;   // n half-waves, always even
      var d = "M0 4 Q" + (h / 2).toFixed(2) + " 0 " + h.toFixed(2) + " 4";
      for (var k = 2; k <= n; k++) d += " T" + (h * k).toFixed(2) + " 4";
      ws[i].querySelector("path").setAttribute("d", d);
    }
  }
  var fitting = 0;
  window.addEventListener("resize", function () {
    if (!fitting) fitting = requestAnimationFrame(function () { fitting = 0; fitWaves(); headWaves(); });
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { headWaves(); });

  // The headline's "some problems" wave (Glenn, 15 Dec 2026: "the line looks a bit jagged, more so on the left"). The
  // browser's own wavy underline is built from repeated pieces, and on screens of 1.5 or 2.625 pixels to the point
  // their joins fall between pixels, worst under a long name. Drawn like the rows' waves instead: one smooth line per
  // name, and per line of text when a name wraps, in whole waves, where the underline was, 0.07em thick. If this
  // doesn't run, the browser's underline stays (bu.css: only .is-waved drops it).
  function headWaves() {
    var h = el.summary, old = h.querySelector(".bu-headwaves");
    if (old) old.remove();
    var links = h.querySelectorAll("a.u-problem");
    h.classList.toggle("is-waved", links.length > 0);
    if (!links.length) return;
    var fs = parseFloat(getComputedStyle(h).fontSize), box = h.getBoundingClientRect();
    // The browser's wave in size, compared magnified: a wave 3.5 strokes long and 1.4 strokes high (a curve reaches half
    // way to its control points, so they sit 1.4 strokes either side of the middle), the middle 0.255em under the
    // baseline
    var sw = 0.07 * fs, amp = 1.4 * sw, period = 3.5 * sw, mid = 0.255 * fs, out = "";
    for (var i = 0; i < links.length; i++) {
      var probe = document.createElement("span");        // where the baseline is: a 0 x 0 box sits on it
      probe.className = "bu-probe";
      links[i].appendChild(probe);
      var rs = links[i].getClientRects(), last = rs[rs.length - 1];
      var base = probe.getBoundingClientRect().bottom - last.top;
      probe.remove();
      for (var j = 0; j < rs.length; j++) {
        var r = rs[j], w = r.width;
        if (w < 1) continue;
        var n = 2 * Math.max(2, Math.round(w / period)), hw = w / n, y0 = sw / 2, y1 = y0 + amp, y2 = y0 + 2 * amp;
        var d = "M0 " + y1.toFixed(2) + " Q" + (hw / 2).toFixed(2) + " " + y0.toFixed(2) + " " + hw.toFixed(2) + " " + y1.toFixed(2);
        for (var k = 2; k <= n; k++) d += " T" + (hw * k).toFixed(2) + " " + y1.toFixed(2);
        out += '<svg width="' + w.toFixed(2) + '" height="' + (y2 + sw / 2).toFixed(2) + '" style="left:' +
          (r.left - box.left).toFixed(2) + "px;top:" + (r.top - box.top + base + mid - y1).toFixed(2) + 'px" focusable="false">' +
          '<path d="' + d + '" fill="none" stroke="#d9700a" stroke-width="' + sw.toFixed(2) + '" stroke-linecap="round"/></svg>';
      }
    }
    var layer = document.createElement("span");
    layer.className = "bu-headwaves";
    layer.setAttribute("aria-hidden", "true");
    layer.innerHTML = out;
    h.appendChild(layer);
  }

  function line(s, now) {
    var start = now - 24 * 3600 * 1000, t = start, out = "";
    // Time with no trouble spell is "working" once our readings began, and an empty track before that (review
    // round 2: we didn't look). Spells we know of from the company's own history are drawn either way.
    var watched = Date.parse(s.watched_from || data.watched_from || "");   // a service added later has its own start
    if (isNaN(watched)) watched = start;
    function bit(cls, a, b) { if (b > a) out += '<i class="' + cls + '" style="flex:' + (b - a) + ' 1 0px"></i>'; }
    function gap(a, b) { var w = Math.min(Math.max(watched, a), b); bit("none", a, w); bit("ok", w, b); }
    var segs = s.day.map(function (x) {
      return { a: Math.max(Date.parse(x.from), start), b: x.to ? Date.parse(x.to) : now, s: x.s, open: !x.to,
               from: Date.parse(x.from), since: x.since ? Date.parse(x.since) : NaN, t: x.t };
    }).filter(function (x) { return x.b > start; }).sort(function (x, y) { return x.a - y.a; });
    segs.forEach(function (x) {
      var a = Math.max(x.a, t), b = Math.min(Math.max(x.b, a), now);
      if (b <= a && x.b < now) return;
      gap(t, a);
      out += '<i class="' + x.s + '" data-tip="' + esc(tip(s, x, a, b, now)) + '" style="flex:' + Math.max(b - a, 1) +
        ' 0 0px">' + (x.s === "warn" ? WAVE : "") + "</i>";
      t = b;
    });
    gap(t, now);
    return out || '<i class="ok" style="flex:1 1 0px"></i>';
  }

  // What a spell was, for the hover or tap note: its state and times, then what the company said during it (the
  // checker keeps up to 3 lines a spell since 15 Dec 2026; older spells have none). An open spell without its own
  // lines yet borrows the row's current problems in its state.
  function tip(s, x, a, b, now) {
    var st = STATES[x.s];
    if (!st) return "";
    // The spell's real start, not where the line's 24 hours cut it (live, 15 Dec 2026: Cloudflare's spell from 10 Nov
    // read "since yesterday 01:53"); older than a day, with its date
    var from = Math.min(isNaN(x.since) ? Infinity : x.since, isNaN(x.from) ? a : x.from);
    function at(t) { return now - t > 24 * 3600 * 1000 ? day(t) + ", " + hm(t) : when(t, now); }
    var head = st.word + (x.open ? " since " + at(from) + " UTC" : ", " + at(from) + " to " + at(b) + " UTC");
    var texts = x.t || (x.open ? (s.problems || []).filter(function (q) { return q.s === x.s; })
      .map(function (q) { return q.text.replace(/^Planned maintenance: /, ""); }) : []);
    return [head].concat(texts).join("\n");
  }

  // ---- the note: on hover with a mouse, on tap with a finger (Glenn, 15 Dec 2026) ----
  // The line is only 12 px tall and a short spell 12 to 17 px wide, so the target is a 44 px band across the line
  // and the nearest spell within 8 px. Hidden from screen readers like the line: the row's sentences say the same.
  var tipEl = null, tipFor = null, lastPointer = "mouse";
  function hideTip() { if (tipEl) tipEl.hidden = true; tipFor = null; }
  function spellAt(target, x, y) {
    var r0 = target && target.closest && !target.closest("a") && target.closest(".bu-service");
    var ln = r0 && r0.querySelector(".bu-line--live");
    if (!ln) return null;
    var r = ln.getBoundingClientRect();
    if (y < r.top + r.height / 2 - 22 || y > r.top + r.height / 2 + 22) return null;
    var best = null, gap = 9, sp = ln.querySelectorAll("i[data-tip]");
    for (var i = 0; i < sp.length; i++) {
      var b = sp[i].getBoundingClientRect(), d = x < b.left ? b.left - x : x > b.right ? x - b.right : 0;
      if (d < gap && sp[i].getAttribute("data-tip")) { gap = d; best = sp[i]; }
    }
    return best;
  }
  function showTip(sp) {
    if (sp === tipFor) return;
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.className = "bu-tip";
      tipEl.setAttribute("aria-hidden", "true");
      document.body.appendChild(tipEl);
    }
    tipFor = sp;
    var lines = sp.getAttribute("data-tip").split("\n");
    tipEl.innerHTML = "<strong>" + esc(lines[0]) + "</strong>" +
      lines.slice(1).map(function (l) { return "<span>" + esc(l) + "</span>"; }).join("");
    tipEl.style.left = tipEl.style.top = "0px";               // measured at the left edge, or its last place narrows it
    tipEl.hidden = false;
    var b = sp.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    var vw = document.documentElement.clientWidth, hd = document.querySelector(".bu-header");
    var under = hd ? hd.getBoundingClientRect().bottom : 0;
    var top = b.top - h - 12;
    if (top < under + 8) top = b.bottom + 12;                  // no room above, under the sticky header: below
    tipEl.style.left = Math.max(8, Math.min(b.left + b.width / 2 - w / 2, vw - w - 8)) + "px";
    tipEl.style.top = top + "px";
  }
  document.addEventListener("pointerdown", function (e) { lastPointer = e.pointerType || "mouse"; }, true);
  el.board.addEventListener("pointermove", function (e) {
    if (e.pointerType !== "mouse") return;
    var sp = spellAt(e.target, e.clientX, e.clientY);
    if (sp) showTip(sp); else hideTip();
  });
  el.board.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hideTip(); });
  document.addEventListener("click", function (e) {         // a tap opens it; the same tap again, or anywhere else, closes
    var sp = spellAt(e.target, e.clientX, e.clientY);
    if (sp && sp === tipFor && lastPointer !== "mouse") hideTip();
    else if (sp) showTip(sp);
    else hideTip();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") hideTip(); });
  window.addEventListener("scroll", hideTip, { passive: true });
  window.addEventListener("resize", hideTip);

  function sameDay(a, b) { return new Date(a).toISOString().slice(0, 10) === new Date(b).toISOString().slice(0, 10); }
  function when(t, now) { return (sameDay(t, now) ? "" : "yesterday ") + hm(t); }

  function since(t, now) {
    if (now - t > 24 * 3600 * 1000) return "Since " + day(t) + ".";
    return "Since " + when(t, now) + " UTC.";   // "Since 20:00" alone could mean yesterday
  }

  // A status-page address may break only after a dot, never mid-word: at 360 px with 200% text
  // "status.walletofsatoshi.com" is wider than the screen (Glenn, 8 Dec 2026)
  function addr(label) { return esc(label).replace(/\./g, ".<wbr>"); }

  // The company's own report link, right-aligned on the status-page line (Glenn, 8 Dec: no extra line)
  function withReport(p, info, name) {
    if (!info.report) return p;
    return '<div class="bu-service__links">' + p + '<p class="bu-service__report"><a href="' + esc(info.report) +
      '">Report a problem<span class="bu-sr"> with ' + esc(name) + "</span></a></p></div>";
  }

  // Planned maintenance a company has announced, starting within a week (Glenn, 13 Dec 2026): when, in UTC.
  // Some companies give the times only in their own words (Strike): then their words alone.
  function plannedWhen(p) {
    if (!p.from) return "";
    var a = Date.parse(p.from), b = p.until ? Date.parse(p.until) : NaN;
    return day(a) + ", " + hm(a) + (isNaN(b) ? "" : " to " + (sameDay(a, b) ? "" : day(b) + ", ") + hm(b)) + " UTC";
  }
  // One company's announcements whose times overlap or touch read as one window (Glenn, 14 Dec: Kraken announced
  // 08:15-08:30 and 08:16-08:31 for one job, listed twice): earliest start to latest end, their words together.
  // Untimed ones (Strike's times are in its words) stay one each, after the timed.
  function windows(ps) {
    var timed = [], out = [];
    (ps || []).forEach(function (p) {
      if (p.from && !isNaN(Date.parse(p.from))) timed.push(p);
      else out.push({ texts: [p.text] });
    });
    timed.sort(function (x, y) { return Date.parse(x.from) - Date.parse(y.from); });
    var g = null;
    timed.forEach(function (p) {
      var a = Date.parse(p.from), b = p.until ? Date.parse(p.until) : a;
      if (g && a <= g.b) {
        g.b = Math.max(g.b, b);
        if (p.until) g.until = new Date(g.b).toISOString();
        g.texts.push(p.text);
      } else {
        g = { from: p.from, until: p.until, b: b, texts: [p.text] };
        out.splice(out.length - out.filter(function (w) { return !w.from; }).length, 0, g);
      }
    });
    return out;
  }
  function words(texts) {              // “A” and “B”. : each text ends with its own full stop
    var t = texts.map(function (x, i) { return i < texts.length - 1 ? String(x).replace(/\.$/, "") : x; });
    return esc(andList(t));
  }
  function plannedLine(w) {
    var when = plannedWhen(w);
    return "Planned maintenance" + (when ? " on " + when : "") + ": " + words(w.texts);
  }
  function upcoming(ids) {
    var all = [];
    ids.forEach(function (id) {
      var ws = windows(data.services[id].planned);
      if (ws.length) all.push({ id: id, ws: ws, at: ws[0].from ? Date.parse(ws[0].from) : Infinity });
    });
    all.sort(function (x, y) { return x.at - y.at || x.id.localeCompare(y.id); });
    return all;
  }
  function soonLine(ws) {              // ", 15 Dec, 08:15 to 08:31 UTC and 17 Dec, 10:00 to 11:00 UTC"
    var whens = ws.filter(function (w) { return w.from; }).map(plannedWhen);
    var rest = ws.filter(function (w) { return !w.from; }).map(function (w) { return w.texts[0]; });
    var out = whens.length ? ", " + (whens.length < 3 ? whens.join(" and ")
      : whens.slice(0, -1).join("; ") + " and " + whens[whens.length - 1]) : "";
    return out + (rest.length ? (whens.length ? ". Also: " : ": ") + words(rest) : "");
  }

  function row(id, s, now) {
    var st = STATES[s.state], info = list.services[id] || {};
    var tag = s.automatic ? ' <span class="bu-tag">auto</span>' : "";
    var link = '<a href="' + esc(s.url || info.url) + '">' + addr(s.label || info.label) + "</a>";
    // Every open problem, each with the company's own start time (Glenn, 7 Dec: the whole picture here,
    // without going to their page). One problem reads as a sentence; two or more as a short list.
    var items = (s.state !== "ok" && s.state !== "quiet" && s.problems || []).map(function (q) {
      return esc(q.text) + (q.since ? " " + since(Date.parse(q.since), now) : "") +
        (q.until ? " Until " + hm(Date.parse(q.until)) + " UTC." : "");
    });
    var text = [];
    if (items.length === 1) text.push(items[0]);
    if (s.state === "quiet" && s.note) text.push(esc(s.note));
    if (s.state === "ok" && s.past) text.push(esc(s.past));
    var earlier = s.state !== "ok" && s.state !== "quiet" && s.past ? '<p class="bu-muted">' + esc(s.past) + "</p>" : "";
    if (s.elsewhere && s.elsewhere.length) {
      text.push(s.state === "ok"
        ? "Problems reported in " + esc(andList(s.elsewhere)) + "; nothing for South Africa."
        : "Also problems reported in " + esc(andList(s.elsewhere)) + ".");
    }
    // Our own line about the service (Spark: the wallets known to run on it, dated): after its problems, in a
    // paragraph of its own so it runs the full width, not squeezed beside "Report a problem" (Glenn, 8 Dec)
    var about = s.about ? '<p class="bu-muted">' + esc(s.about) + "</p>" : "";
    var planned = windows(s.planned).map(function (w) { return '<p class="bu-service__planned">' + plannedLine(w) + "</p>"; }).join("");
    var quiet = s.state === "ok";                       // a plain working row reads quieter (grey)
    var muted = quiet ? ' class="bu-muted"' : "";
    // The problem, note or "Had problems" text gets a paragraph of its own, full width, above the status-page
    // line, the same as Spark's line (Glenn, 9 Dec: on a phone it was squeezed beside "Report a problem")
    var body = (items.length > 1 ? '<ul class="bu-problems" aria-label="' + items.length + ' problems reported">' +
        items.map(function (t) { return "<li>" + t + "</li>"; }).join("") + "</ul>" : "") +
      (text.length ? "<p" + muted + ">" + text.join(" ") + "</p>" : "") + planned + about +
      withReport("<p" + muted + ">" + link + "</p>", info, s.name);   // every row links out (Glenn, 7 Dec)
    body += earlier;
    return '<li class="bu-service" id="svc-' + esc(id) + '">' +
      '<h3 class="bu-service__top"><span class="bu-service__name">' + esc(s.name) + "</span>" + tag + '<span class="bu-sr">: </span><span class="bu-service__state' + st.cls + '">' + st.word + "</span></h3>" +
      '<div class="bu-line bu-line--live" aria-hidden="true">' + line(s, now) + "</div>" + body + "</li>";
  }

  function plainRow(id) {
    var info = list.services[id];
    var tag = info.automatic ? ' <span class="bu-tag">auto</span>' : "";
    return '<li class="bu-service"><h3 class="bu-service__top"><span class="bu-service__name">' + esc(info.name) + "</span>" + tag + "</h3>" +
      (info.about ? "<p>" + esc(info.about) + "</p>" : "") +
      withReport('<p><a href="' + esc(info.url) + '">' + addr(info.label) + "</a></p>", info, info.name) + "</li>";
  }

  // Which end of the line is which (review round 2: the line didn't read as a timeline)
  // Two copies: the second heads the right-hand column on wide screens (Glenn, 7 Dec: two-column board)
  var SCALE = '<div class="bu-scales" aria-hidden="true">' +
    '<p class="bu-scale"><span>24 hours ago</span><span>Now</span></p><p class="bu-scale"><span>24 hours ago</span><span>Now</span></p></div>';

  function board(groups, rowFn) {
    return groups.map(function (g, i) {
      return '<section class="bu-group" aria-labelledby="g' + (i + 1) + '"><h2 id="g' + (i + 1) + '">' + esc(g.title) + "</h2>" +
        (rowFn === plainRow ? "" : SCALE) + '<ul class="bu-services">' + g.ids.map(rowFn).join("") + "</ul></section>";
    }).join("");
  }

  // Replacing the board under someone's keyboard focus or screen-reader cursor loses their place (review round 2):
  // while focus is inside it, the new reading waits until focus leaves.
  // The headline's links count too: they're replaced with the board.
  function busy() {
    var f = document.activeElement;
    return !!f && f !== document.body && (el.board.contains(f) || el.summary.contains(f) ||
      (!!el.planned && el.planned.contains(f)));
  }
  function retry() { setTimeout(function () { if (waiting && !busy()) { waiting = false; render(); } }, 0); }
  el.board.addEventListener("focusout", retry);
  el.summary.addEventListener("focusout", retry);
  if (el.planned) el.planned.addEventListener("focusout", retry);
  var cur = null;   // the reading on screen: while a newer one waits, the text describes this one

  // The empty track only needs a key entry while the lines start part-way (first day)
  function keyNone(show) {
    var li = document.getElementById("wd-key-none");
    if (show && !li) {
      li = document.createElement("li");
      li.id = "wd-key-none";
      li.innerHTML = '<span class="bu-swatch none" aria-hidden="true"></span>Not checked yet';
      var wide = el.key.querySelector(".bu-key__wide");
      el.key.insertBefore(li, wide);
    } else if (!show && li) li.remove();
  }

  function render() {
    var now = nowMs();
    var at = data ? Date.parse(data.checked_at) : NaN;
    var fresh = data && now - at <= FRESH_MS;
    if (el.sample) { el.sample.remove(); el.sample = null; }
    if (fresh) {
      if (shown !== data.checked_at) {
        if (shown && shown !== "cant" && busy()) waiting = true;   // same reading drawn later, when focus leaves
        else { cur = data; shown = data.checked_at; draw(now); }
      }
      var cat = Date.parse(cur.checked_at);
      // Just the time (Glenn, 7 Dec 2026: no "We check N services..." or "The lines start at..." sentences)
      el.checked.innerHTML = "Last checked at <strong>" + hm(cat) + " UTC</strong>, " + ago(now - Math.min(cat, now)) + ".";
    } else {
      if (shown === "cant") return;                       // already showing the list: rebuilding it would drop focus
      shown = "cant";
      el.summary.textContent = "We can’t check right now.";
      headWaves();
      el.checked.innerHTML = (data
        ? "Our last check was at <strong>" + hm(at) + " UTC</strong>" + (now - at > 24 * 3600 * 1000 ? " on " + day(at) : "") + "."
        : "We couldn’t load our readings.") + " Until we’re back, check each company’s own status page.";
      el.key.hidden = true;
      if (el.planned) { el.planned.hidden = true; el.planned.innerHTML = ""; }
      el.board.innerHTML = board(list.groups, plainRow);
    }
    main.classList.remove("is-loading");                 // the first drawing is done: show it all at once
  }

  function draw(now) {
    var at = Date.parse(data.checked_at);
      var ids = [];
      data.groups.forEach(function (g) { ids = ids.concat(g.ids); });
      var trouble = ids.filter(function (id) { return data.services[id].state !== "ok"; })
        .sort(function (a, b) { return ORDER.indexOf(data.services[a].state) - ORDER.indexOf(data.services[b].state); });
      var html;
      if (!trouble.length) {
        html = "Everything is working.";
      } else {
        // One sentence per state, names joined (Glenn, 7 Dec): "Luno, Flutterwave and Cloudflare have problems."
        // Only the names carry the texture. Past 4 names in one state: the first 3 and "2 others".
        html = ORDER.map(function (state) {
          var these = trouble.filter(function (id) { return data.services[id].state === state; })
            .sort(function (a, b) {                     // alphabetical within a state (Glenn, 7 Dec)
              return data.services[a].name.localeCompare(data.services[b].name, "en", { sensitivity: "base" });
            });
          if (!these.length) return "";
          var st = STATES[state];
          var names = (these.length > 4 ? these.slice(0, 3) : these).map(function (id) {
            return '<a class="' + st.u + '" href="#svc-' + esc(id) + '">' + esc(data.services[id].name) + "</a>";   // jumps to its row (Glenn, 7 Dec)
          });
          if (these.length > 4) names.push(these.length - 3 + " others");
          return andList(names) + " " + (these.length === 1 ? st.say : st.says) + ".";
        }).filter(Boolean).join(" ");
        // No "The other 18 are working." after the names (Glenn, 7 Dec 2026: it goes without saying)
      }
      el.summary.innerHTML = html;
      headWaves();
      // Coming up: one line per company with planned maintenance, soonest first, each name jumping to its row
      var soon = upcoming(ids);
      if (el.planned) {
        el.planned.hidden = !soon.length;
        el.planned.innerHTML = soon.length ? '<h2 id="wd-planned-h">Planned maintenance coming up</h2><ul>' +
          soon.map(function (x) {
            return '<li><a class="u-maint" href="#svc-' + esc(x.id) + '">' + esc(data.services[x.id].name) + "</a>" +
              soonLine(x.ws) + "</li>";
          }).join("") + "</ul>" : "";
      }
      el.key.hidden = false;
      keyNone([data.watched_from].concat(ids.map(function (id) { return data.services[id].watched_from; }))
        .some(function (w) { return Date.parse(w || "") > at - 24 * 3600 * 1000; }));
      hideTip();
      el.board.innerHTML = board(data.groups, function (id) { return row(id, data.services[id], at); });
      fitWaves();
      if (!drawn) { drawn = true; arrive(); }            // opened from a link with #svc-..., before the rows existed
  }
  // The browser looks for the #svc-... row as the page opens, before this script has drawn it, so it never scrolls
  // there (Glenn, 10 Dec 2026: a link to Tando's row opened at the top). Scroll to it now, unless the reader has
  // already scrolled; html's scroll-padding-top keeps it clear of the header.
  function arrive() {
    var id = decodeURIComponent(location.hash.slice(1));
    var r = id.indexOf("svc-") === 0 && document.getElementById(id);
    if (!r) return;
    if (window.pageYOffset < 1) r.scrollIntoView();
    flash();
  }
  var drawn = false;

  // The shipped page starts with a neutral headline and the plain list; say we're loading (review round 4: a static
  // "Loading" line could stay forever if this script never ran). If the first request hangs where it can't be
  // aborted, show "We can't check right now" anyway once the timeout has passed.
  // A row reached from the headline is tinted, then fades (Glenn, 7 Dec 2026; the fade is in bu.css). Run on every
  // jump, the same name clicked twice included, which fires no hashchange.
  function flash() {
    var id = decodeURIComponent(location.hash.slice(1));
    if (id.indexOf("svc-") !== 0) return;
    var r = document.getElementById(id);
    if (!r) return;
    r.classList.remove("is-flash");
    void r.offsetWidth;                                   // restart the animation
    r.classList.add("is-flash");
  }
  document.addEventListener("animationend", function (e) {
    if (e.animationName === "bu-flash") e.target.classList.remove("is-flash");
  });
  window.addEventListener("hashchange", flash);
  [el.summary, el.planned].forEach(function (box) {
    if (box) box.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest('a[href^="#svc-"]');
      if (a && a.getAttribute("href") === location.hash) flash();
    });
  });

  if (!el.sample) el.checked.textContent = "Loading the latest readings.";
  load();
  setTimeout(function () { if (!data) render(); }, TIMEOUT_MS + 2000);
  setInterval(load, POLL_MS);
  setInterval(render, 60 * 1000);
})();

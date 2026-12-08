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
    where: document.getElementById("wd-where"),
    country: document.getElementById("wd-country"),
    whereNote: document.getElementById("wd-where-note"),
    say: document.getElementById("wd-say")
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

  // ---- the country filter (Glenn, 8 Dec 2026) ----
  // A problem the company names only for other countries is left out; one that names no country counts
  // everywhere. The checker (check.py, places()) decides which countries a problem names and sends each
  // country's own state and 24-hour line where it differs. The choice is remembered on this device, and
  // ?country=za opens the page with it chosen (without changing what this device remembers).
  var STORE = "wd-country";
  var NAMES = {};
  if (el.country) Array.prototype.forEach.call(el.country.options, function (o) { if (o.value) NAMES[o.value] = o.textContent; });
  function stored() { try { return localStorage.getItem(STORE) || ""; } catch (e) { return ""; } }
  var country = (function () {
    var m = /[?&]country=([a-z]{2})(?:&|$)/i.exec(location.search);
    var c = (m ? m[1] : stored()).toUpperCase();
    return NAMES[c] ? c : "";
  })();
  if (el.country) el.country.value = country;

  function forHere(q) { return !country || !q.where || q.where.indexOf(country) >= 0; }
  // One service as this country sees it: its own state and line, and only the problems that are for it
  function view(s) {
    if (!country) return s;
    var v = {}, k;
    for (k in s) v[k] = s[k];
    (s.local || []).forEach(function (l) {
      if (l.for.indexOf(country) >= 0) { v.state = l.state; v.since = l.since; v.past = l.past; v.day = l.day; }
    });
    v.problems = (s.problems || []).filter(forHere);
    v.away = (s.problems || []).length - v.problems.length;
    return v;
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
  function line(s, now) {
    var start = now - 24 * 3600 * 1000, t = start, out = "";
    // Time with no trouble spell is "working" once our readings began, and an empty track before that (review
    // round 2: we didn't look). Spells we know of from the company's own history are drawn either way.
    var watched = Date.parse(data.watched_from || "");
    if (isNaN(watched)) watched = start;
    function bit(cls, a, b) { if (b > a) out += '<i class="' + cls + '" style="flex:' + (b - a) + ' 1 0px"></i>'; }
    function gap(a, b) { var w = Math.min(Math.max(watched, a), b); bit("none", a, w); bit("ok", w, b); }
    var segs = s.day.map(function (x) {
      return { a: Math.max(Date.parse(x.from), start), b: x.to ? Date.parse(x.to) : now, s: x.s };
    }).filter(function (x) { return x.b > start; }).sort(function (x, y) { return x.a - y.a; });
    segs.forEach(function (x) {
      var a = Math.max(x.a, t), b = Math.min(Math.max(x.b, a), now);
      if (b <= a && x.b < now) return;
      gap(t, a);
      out += '<i class="' + x.s + '" style="flex:' + Math.max(b - a, 1) + ' 0 0px"></i>';
      t = b;
    });
    gap(t, now);
    return out || '<i class="ok" style="flex:1 1 0px"></i>';
  }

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
    if (s.away) {                                      // left out by the country filter: said, quietly
      text.push(s.away === 1 ? "1 problem reported only for other countries." : s.away + " problems reported only for other countries.");
    }
    var body;
    if (items.length > 1) {
      body = '<ul class="bu-problems" aria-label="' + items.length + ' problems reported">' +
        items.map(function (t) { return "<li>" + t + "</li>"; }).join("") + "</ul>" +
        (text.length ? "<p>" + text.join(" ") + "</p>" : "") + withReport("<p>" + link + "</p>", info, s.name);
    } else {                                            // every row links out (Glenn, 7 Dec)
      body = withReport("<p" + (s.state === "ok" ? ' class="bu-muted"' : "") + ">" + (text.length ? text.join(" ") + " " : "") + link + "</p>", info, s.name);
    }
    body += earlier;
    return '<li class="bu-service" id="svc-' + esc(id) + '">' +
      '<h3 class="bu-service__top"><span class="bu-service__name">' + esc(s.name) + "</span>" + tag + '<span class="bu-sr">: </span><span class="bu-service__state' + st.cls + '">' + st.word + "</span></h3>" +
      '<div class="bu-line bu-line--live" aria-hidden="true">' + line(s, now) + "</div>" + body + "</li>";
  }

  function plainRow(id) {
    var info = list.services[id];
    var tag = info.automatic ? ' <span class="bu-tag">auto</span>' : "";
    return '<li class="bu-service"><h3 class="bu-service__top"><span class="bu-service__name">' + esc(info.name) + "</span>" + tag + "</h3>" +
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
    return !!f && f !== document.body && (el.board.contains(f) || el.summary.contains(f));
  }
  function retry() { setTimeout(function () { if (waiting && !busy()) { waiting = false; render(); } }, 0); }
  el.board.addEventListener("focusout", retry);
  el.summary.addEventListener("focusout", retry);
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
      el.checked.innerHTML = (data
        ? "Our last check was at <strong>" + hm(at) + " UTC</strong>" + (now - at > 24 * 3600 * 1000 ? " on " + day(at) : "") + "."
        : "We couldn’t load our readings.") + " Until we’re back, check each company’s own status page.";
      el.key.hidden = true;
      if (el.where) el.where.hidden = true;               // nothing to filter in the plain list
      el.board.innerHTML = board(list.groups, plainRow);
    }
    main.classList.remove("is-loading");                 // the first drawing is done: show it all at once
  }

  function draw(now) {
    var at = Date.parse(data.checked_at);
      var ids = [], sv = {};
      data.groups.forEach(function (g) { ids = ids.concat(g.ids); });
      ids.forEach(function (id) { sv[id] = view(data.services[id]); });
      var trouble = ids.filter(function (id) { return sv[id].state !== "ok"; })
        .sort(function (a, b) { return ORDER.indexOf(sv[a].state) - ORDER.indexOf(sv[b].state); });
      var html, place = country ? esc(NAMES[country]) : "";
      if (!trouble.length) {
        html = "Everything is working" + (place ? " in " + place : "") + ".";
      } else {
        // One sentence per state, names joined (Glenn, 7 Dec): "Luno, Flutterwave and Cloudflare have problems."
        // Only the names carry the texture. Past 4 names in one state: the first 3 and "2 others".
        html = ORDER.map(function (state) {
          var these = trouble.filter(function (id) { return sv[id].state === state; })
            .sort(function (a, b) {                     // alphabetical within a state (Glenn, 7 Dec)
              return sv[a].name.localeCompare(sv[b].name, "en", { sensitivity: "base" });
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
        if (place) html = "In " + place + ": " + html;
      }
      el.summary.innerHTML = html;
      el.key.hidden = false;
      if (el.where) el.where.hidden = false;
      if (el.whereNote) el.whereNote.textContent = country ? "Problems a company names only for other countries are left out. Problems that name no country count everywhere." : "";
      keyNone(Date.parse(data.watched_from || "") > at - 24 * 3600 * 1000);
      el.board.innerHTML = board(data.groups, function (id) { return row(id, sv[id], at); });
      if (!drawn) { drawn = true; flash(); }             // opened from a link with #svc-..., before the rows existed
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
  el.summary.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#svc-"]');
    if (a && a.getAttribute("href") === location.hash) flash();
  });

  // Choosing a country redraws at once, remembers it, and puts it in the address so the link can be shared
  if (el.country) el.country.addEventListener("change", function () {
    country = NAMES[el.country.value] ? el.country.value : "";
    try { if (country) localStorage.setItem(STORE, country); else localStorage.removeItem(STORE); } catch (e) { /* private mode */ }
    if (window.history && history.replaceState) {
      var q = location.search.replace(/[?&]country=[^&]*/i, "").replace(/^&/, "?");
      q = country ? (q ? q + "&" : "?") + "country=" + country.toLowerCase() : q;
      history.replaceState(null, "", location.pathname + q + location.hash);
    }
    if (shown && shown !== "cant") {
      cur = data; shown = data.checked_at; waiting = false;
      draw(nowMs());
      if (el.say) {                                       // screen readers hear the new headline once
        el.say.textContent = "";
        setTimeout(function () { el.say.textContent = el.summary.textContent; }, 50);
      }
    }
  });

  if (!el.sample) el.checked.textContent = "Loading the latest readings.";
  load();
  setTimeout(function () { if (!data) render(); }, TIMEOUT_MS + 2000);
  setInterval(load, POLL_MS);
  setInterval(render, 60 * 1000);
})();

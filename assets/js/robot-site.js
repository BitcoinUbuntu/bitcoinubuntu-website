/* Brings the robot to life only after the page itself has finished loading, and only when he is near the screen.
   Put data-robot on a box holding his still picture. Visitors who ask for less data or less motion, and old browsers,
   keep the still picture and download nothing more. A click on him takes a photo (only drawn), a drag turns him.
     data-robot-after="selector"   wait for that to appear first, so on a slow line he never holds up the page's own figures
     data-robot-pause              adds a pause button right after the box (="smooth": its icon without the pixel steps); paused, he goes back to the pose of the still picture.
                                   The choice is kept in this browser, for every page he is on, until play is pressed
     data-robot-ride               on a second box further down: when it comes on screen the same robot rides in there from the right and waves.
                                   He goes back when the first box is on screen again. On a page with such a box his files are fetched at the first scroll,
                                   and he is made ready while the page is still, so neither the scrolling nor the ride stutters.
                                   On a touch screen that shows only this box he doesn't ride: his picture is simply there, he comes alive once
                                   it is on screen and the page has come to rest, and he holds still whenever the page moves
     data-robot-follow             on a box round him that stays in view (position: sticky) inside a lane: he moves down the lane as the page is read */
(() => {
  const boxes = [...document.querySelectorAll("[data-robot]")]; let box = boxes[0]; const net = navigator.connection || {}, here = new URL(".", document.currentScript.src);
  if (!box || net.saveData || /2g/.test(net.effectiveType || "") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (typeof DecompressionStream === "undefined" || !window.WebGL2RenderingContext) return;
  const page = document.documentElement, effectsOff = () => page.classList.contains("fx-off");  // the dashboard's "Screen effects" switch
  const TRAIL = 70, FOOT = 84;   // pixels: the furthest he falls behind, and the space kept under him for the "Top" button
  const STILL = 300;             // milliseconds without scrolling that count as standing still
  const REST = 500, GO = 200;    // on a phone: milliseconds at rest before he comes alive, and before he carries on after a scroll
  const KEY = "pb-robot";        // where "paused" is kept; storage can be blocked, and then the choice lasts for this page only
  let robot = null, button = null, begun = false, woken = false, paused = false, waiting = false;   // waiting: he is about to ride in, so nothing shows yet
  const recall = () => { if ("robotPause" in box.dataset) try { paused = localStorage.getItem(KEY) === "paused"; } catch { /* as he is */ } };
  const keep = () => { try { if (paused) localStorage.setItem(KEY, "paused"); else localStorage.removeItem(KEY); } catch { /* not remembered */ } };

  const script = name => new Promise((done, failed) => {
    const s = document.createElement("script"); s.src = new URL(name, here); s.onload = done; s.onerror = failed; document.head.append(s);
  });
  const asleep = () => page.classList.remove("robot-awake");   // the still pictures show again
  let hurry; const close = new Promise(done => hurry = done);   // he is nearly on screen: no more waiting
  const still = () => Promise.race([close, new Promise(done => {   // once the page has not moved for a moment
    let timer = 0; const again = () => { clearTimeout(timer); timer = setTimeout(() => { removeEventListener("scroll", again); done(); }, STILL); };
    addEventListener("scroll", again, { passive: true }); again();
  })]);
  const calm = () => boxes.length > 1 && matchMedia("(pointer: coarse)").matches && boxes.filter(b => b.offsetWidth).length === 1;
  const settled = () => new Promise(done => {   // he is on screen, and neither the page nor a finger has moved for a moment
    let timer = 0, seen = false; const moves = ["scroll", "touchstart", "touchmove"];
    const again = () => { clearTimeout(timer); if (seen) timer = setTimeout(() => { eye.disconnect(); moves.forEach(m => removeEventListener(m, again)); done(); }, REST); };
    const eye = new IntersectionObserver(all => { seen = all.at(-1).intersectionRatio >= 0.6; again(); }, { threshold: 0.6 });
    moves.forEach(m => addEventListener(m, again, { passive: true })); eye.observe(box);
  });
  async function wakeCalmly() {   // every heavy step waits for its own quiet moment; until the last one the still picture shows
    if (woken) return; woken = true; box = boxes.find(b => b.offsetWidth); recall();
    try {
      await settled();
      await Promise.all([script("robot-model.js"), script("robot.js")]);
      const canvas = document.createElement("canvas"); canvas.setAttribute("aria-hidden", "true"); box.append(canvas);
      const live = await startRobot(canvas, { moment: settled });
      if (!live) { canvas.remove(); return; }
      live.halt(true);
      canvas.addEventListener("webglcontextlost", () => { live.stop(); robot = null; box.classList.remove("is-live"); button?.remove(); });
      await settled(); live.warm();
      await settled(); if (live.gl.isContextLost()) return;
      if ("robotPause" in box.dataset) addButton();
      robot = live; show(); box.classList.add("is-live"); live.halt(false);
      let timer = 0; addEventListener("scroll", () => { live.halt(true); clearTimeout(timer); timer = setTimeout(() => live.halt(false), GO); }, { passive: true });
    } catch { /* the still picture stays */ }
  }
  async function wake() {
    if (woken) return; woken = true;
    try {
      await Promise.all([script("robot-model.js"), script("robot.js")]);
      const canvas = document.createElement("canvas"); canvas.setAttribute("aria-hidden", "true"); box.append(canvas);
      const live = await startRobot(canvas, { moment: still });
      if (!live) { canvas.remove(); asleep(); return; }
      canvas.addEventListener("webglcontextlost", () => { live.stop(); robot = null; asleep(); box.classList.remove("is-live"); button?.remove(); });
      if ("robotPause" in box.dataset) addButton();
      robot = live; waiting = "robotRide" in box.dataset; show();
      if (boxes.length > 1) move();
      const first = box, check = () => { if (box !== first || waiting) return; if (live.stats.frames > 1 || live.paused) box.classList.add("is-live"); else requestAnimationFrame(check); };
      check();
      if (waiting) { await still(); if (robot && waiting) robot.warm(); }
    } catch { asleep(); /* the still picture stays */ }
  }
  function move() {      // the one robot goes to whichever of his boxes is on screen
    const eye = new IntersectionObserver(all => all.forEach(e => {
      const next = e.target, rides = "robotRide" in next.dataset;
      if (!robot || !e.isIntersecting || rides && e.intersectionRatio < 0.6 || next === box && !waiting) return;
      box.classList.remove("is-live"); box = next; waiting = false;
      if (!next.contains(robot.gl.canvas)) next.append(robot.gl.canvas);
      if (button) next.after(button);
      if (rides && !paused && !effectsOff()) {
        robot.ride(innerWidth - next.getBoundingClientRect().left);
        next.classList.add("is-riding"); setTimeout(() => next.classList.remove("is-riding"), 2000);   // no pause button in his way until he has parked
      }
      next.classList.add("is-live");
      if (robot.paused) dispatchEvent(new Event("resize"));   // drawn again at the size of this box
    }), { threshold: [0, 0.6] });
    boxes.forEach(b => eye.observe(b));
  }
  const smooth = () => box.dataset.robotPause === "smooth";
  function addButton() {
    button = document.createElement("button"); button.type = "button"; button.className = "robot-pause"; button.hidden = true;
    button.innerHTML = '<svg viewBox="0 0 11 11" width="22" height="22"' + (smooth() ? "" : ' shape-rendering="crispEdges"') + ' aria-hidden="true" focusable="false"><path fill="currentColor"/></svg>';
    button.addEventListener("click", () => { paused = !paused; keep(); show(); });
    box.after(button);
  }
  function show() {
    if (!robot) { begin(); return; }
    const still = paused || effectsOff();
    if (still) robot.pause(); else robot.resume();
    if (!button) return;
    button.hidden = effectsOff();
    button.title = paused ? "Play the robot" : "Pause the robot"; button.setAttribute("aria-label", button.title);
    button.querySelector("path").setAttribute("d", paused ? smooth() ? "M3 1.6v7.8l6-3.9z" : "M3 2h2v1h1v1h1v1h1v1h-1v1h-1v1h-1v1h-2z" : "M3 2h2v7h-2zM6 2h2v7h-2z");
  }
  function travel() {   // down his lane in step with the reading; scrolling also carries him along for a moment, then he rolls back
    const place = box.closest("[data-robot-follow]"), rider = place?.firstElementChild, lane = place?.parentElement;
    if (!rider) return;
    let scrolled = scrollY, was = null, away = 0, speed = 0, last = 0, moving = false;
    const spot = () => {                      // where he belongs, in pixels from the top of the screen
      const { top, height } = lane.getBoundingClientRect(), start = top + scrollY, room = height - place.offsetHeight;
      const end = start + height - innerHeight + FOOT;   // scrolled this far, the end of his lane is on screen
      return top + room * Math.max(0, Math.min(1, scrollY / Math.max(1, end)));
    };
    const roll = time => {
      const dt = Math.min(0.05, last ? (time - last) / 1000 : 0.016), follows = getComputedStyle(place).position === "sticky", now = follows ? spot() : 0; last = time;
      const slipped = follows && was !== null ? scrollY - scrolled + now - was : 0; scrolled = scrollY; was = follows ? now : null;   // how far the page moved past him
      if (!robot || robot.paused || Math.abs(slipped) > innerHeight) away = speed = 0;
      else {
        away = Math.max(-TRAIL, Math.min(TRAIL, away - slipped * 0.35));
        for (let k = 0; k < 4; k++) { speed += (-60 * away - 13 * speed) * dt / 4; away += speed * dt / 4; }
      }
      moving = Math.abs(away) > 0.2 || Math.abs(speed) > 2 || Math.abs(slipped) > 0;
      if (!moving) away = speed = last = 0;
      rider.style.transform = follows ? `translateY(${(now - place.getBoundingClientRect().top + away).toFixed(1)}px)` : "";
      if (moving) requestAnimationFrame(roll);
    };
    const start = () => { if (!moving) { moving = true; requestAnimationFrame(roll); } };
    addEventListener("scroll", start, { passive: true }); addEventListener("resize", start); start();
  }
  async function ahead() {   // the first scroll: only fetch his files, which is light; the heavy part waits until the page is still
    if (robot || woken && !calm()) return;
    await Promise.all(["robot-model.js", "robot.js"].map(name => new Promise(done => {
      const l = document.createElement("link"); l.rel = "preload"; l.as = "script"; l.href = new URL(name, here); l.onload = l.onerror = done; document.head.append(l);
    })));
    if (calm()) return;   // the rest waits until he is on screen
    await still();
    if (!woken) { box = boxes.find(b => b.offsetWidth) || box; wake(); }
  }
  function begin() {
    if (begun || effectsOff()) return;
    begun = true;
    const quiet = calm();
    if (boxes.length > 1 && !quiet) page.classList.add("robot-awake");   // no still picture where he is going to ride in
    const watch = () => { if (quiet) { addEventListener("scroll", ahead, { once: true, passive: true }); wakeCalmly(); return; } const near = new IntersectionObserver((all, me) => { const e = all.find(x => x.isIntersecting); if (e) { me.disconnect(); hurry(); if (!woken) box = e.target; wake(); } }, { rootMargin: "300px" }); boxes.forEach(b => near.observe(b)); if (boxes.some(b => "robotRide" in b.dataset)) addEventListener("scroll", ahead, { once: true, passive: true }); };
    const ready = () => { const first = box.dataset.robotAfter; if (!first || document.querySelector(first)) watch(); else setTimeout(ready, 250); };
    if (document.readyState === "complete") ready(); else addEventListener("load", () => setTimeout(ready, 200));
  }
  new MutationObserver(show).observe(page, { attributes: true, attributeFilter: ["class"] });
  addEventListener("pageshow", e => { if (e.persisted) { recall(); show(); } });   // the Back button can bring a page back as it was left, before the choice changed
  recall();
  travel();
  begin();
})();

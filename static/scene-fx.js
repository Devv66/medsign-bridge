// Interactive scene layer. Decorative canvas + depth interactions.
// Guards: reduced-motion off, pauses off-screen, DPR capped, touch-safe.
(function () {
  "use strict";
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  var bar = document.createElement("div");
  bar.className = "fx-progress"; bar.setAttribute("aria-hidden", "true");
  document.body.appendChild(bar);
  var ticking = false;
  function onScroll() {
    if (ticking) return; ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var max = document.documentElement.scrollHeight - innerHeight;
      bar.style.width = (max > 0 ? (scrollY / max) * 100 : 0) + "%";
      document.documentElement.style.setProperty("--fx-scroll", String(scrollY));
    });
  }
  addEventListener("scroll", onScroll, { passive: true }); onScroll();

  var revealEls = document.querySelectorAll(".panel");
  if (reduced || !("IntersectionObserver" in window)) {
    revealEls.forEach(function (el) { el.classList.add("fx-in"); });
  } else {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("fx-in"); io.unobserve(e.target); } });
    }, { threshold: 0.08, rootMargin: "0px 0px -40px 0px" });
    revealEls.forEach(function (el, i) {
      el.classList.add("fx-reveal");
      el.style.transitionDelay = (i % 4) * 60 + "ms";
      io.observe(el);
    });
  }

  if (!reduced && fine) {
    document.querySelectorAll(".panel").forEach(function (el) {
      el.classList.add("fx-tilt");
      if (getComputedStyle(el).position === "static") el.style.position = "relative";
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        el.style.setProperty("--fx-mx", px * 100 + "%");
        el.style.setProperty("--fx-my", py * 100 + "%");
        el.style.transform = "perspective(900px) rotateX(" + ((0.5 - py) * 5).toFixed(2) +
          "deg) rotateY(" + ((px - 0.5) * 6).toFixed(2) + "deg) translateY(-2px)";
      });
      el.addEventListener("pointerleave", function () { el.style.transform = ""; });
    });
    document.querySelectorAll(".btn, button").forEach(function (el) {
      el.classList.add("fx-magnetic");
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        el.style.transform = "translate(" + ((e.clientX - r.left - r.width / 2) * 0.18).toFixed(1) +
          "px," + ((e.clientY - r.top - r.height / 2) * 0.28).toFixed(1) + "px)";
      });
      el.addEventListener("pointerleave", function () { el.style.transform = ""; });
    });
  }

  var host = document.querySelector(".hero");
  if (!host || reduced) return;
  var canvas = document.createElement("canvas");
  canvas.className = "fx-canvas"; canvas.setAttribute("aria-hidden", "true");
  host.prepend(canvas);
  var ctx = canvas.getContext("2d");
  var W = 0, H = 0, mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 }, visible = true, raf = 0, t0 = performance.now();
  function resize() {
    var r = host.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 1.5);
    W = r.width; H = r.height;
    canvas.width = Math.max(1, W * dpr); canvas.height = Math.max(1, H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize(); addEventListener("resize", resize);
  host.addEventListener("pointermove", function (e) {
    var r = host.getBoundingClientRect();
    mouse.tx = e.clientX - r.left; mouse.ty = e.clientY - r.top;
    if (mouse.x < -9000) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
  });
  host.addEventListener("pointerleave", function () { mouse.tx = -9999; mouse.ty = -9999; });
  new IntersectionObserver(function (es) {
    visible = es[0].isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(frame);
  }).observe(host);
  function frame(now) {
    raf = 0;
    if (!visible || document.hidden) return;
    var t = (now - t0) / 1000;
    mouse.x += (mouse.tx - mouse.x) * 0.08;
    mouse.y += (mouse.ty - mouse.y) * 0.08;
    ctx.clearRect(0, 0, W, H);
    draw(t);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  // Landmark layout modelled on a hand skeleton: wrist, then four joints per finger.
  var base = [[0,1],[ -.34,.72],[-.52,.5],[-.64,.3],[-.72,.12],
    [-.3,.34],[-.33,.08],[-.35,-.14],[-.36,-.34],
    [-.1,.3],[-.1,0],[-.1,-.24],[-.1,-.44],
    [.1,.32],[.12,.04],[.13,-.18],[.14,-.36],
    [.3,.4],[.34,.16],[.37,-.02],[.4,-.18]];
  var bones = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
    [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
  var pts = base.map(function () { return { x: 0, y: 0 }; });
  function draw(t) {
    var par = Math.min(scrollY * 0.1, 50);
    var hx = W * 0.86, hy = H * 0.62 - par, s = Math.min(W * 0.5, H * 0.95);
    var lean = mouse.x > -9000 ? Math.max(-1, Math.min(1, (mouse.x - hx) / 320)) : Math.sin(t * 0.6) * 0.3;
    base.forEach(function (b, i) {
      var wave = Math.sin(t * 1.7 + i * 0.55) * 4;
      var tx = hx + b[0] * s + lean * (1 - b[1]) * 26 + wave * (1 - b[1]) * 0.4;
      var ty = hy + b[1] * s + Math.cos(t * 1.3 + i) * 2.5;
      pts[i].x += (tx - pts[i].x) * 0.09; pts[i].y += (ty - pts[i].y) * 0.09;
    });
    ctx.lineWidth = 1.6; ctx.strokeStyle = "rgba(13,148,136,.45)";
    bones.forEach(function (b) {
      ctx.beginPath(); ctx.moveTo(pts[b[0]].x, pts[b[0]].y);
      ctx.lineTo(pts[b[1]].x, pts[b[1]].y); ctx.stroke();
    });
    pts.forEach(function (p, i) {
      var tip = [4,8,12,16,20].indexOf(i) >= 0;
      ctx.beginPath(); ctx.fillStyle = tip ? "rgba(245,158,11,.95)" : "rgba(13,148,136,.9)";
      ctx.arc(p.x, p.y, tip ? 4.2 : 3, 0, 6.283); ctx.fill();
      ctx.beginPath(); ctx.fillStyle = "rgba(13,148,136,.14)";
      ctx.arc(p.x, p.y, tip ? 11 : 8, 0, 6.283); ctx.fill();
    });
    // Bridge arc: particles travel patient -> doctor, speed follows cursor height.
    var x0 = W * 0.06, x1 = W * 0.94, yb = H * 0.92 - par * 0.4;
    var lift = mouse.y > -9000 ? Math.max(24, H - mouse.y) * 0.35 : 70 + Math.sin(t) * 12;
    ctx.beginPath(); ctx.strokeStyle = "rgba(13,148,136,.28)"; ctx.lineWidth = 2;
    ctx.moveTo(x0, yb); ctx.quadraticCurveTo(W / 2, yb - lift * 2, x1, yb); ctx.stroke();
    for (var k = 0; k < 14; k++) {
      var u = (t * 0.09 + k / 14) % 1, v = 1 - u;
      var px = v * v * x0 + 2 * v * u * (W / 2) + u * u * x1;
      var py = v * v * yb + 2 * v * u * (yb - lift * 2) + u * u * yb;
      ctx.beginPath(); ctx.fillStyle = "rgba(20,184,166," + (0.25 + u * 0.65) + ")";
      ctx.arc(px, py, 2.6, 0, 6.283); ctx.fill();
    }
    if (mouse.x > -9000) {
      ctx.beginPath(); ctx.strokeStyle = "rgba(245,158,11,.5)";
      ctx.arc(mouse.x, mouse.y, 20 + Math.sin(t * 2.4) * 3, 0, 6.283); ctx.stroke();
    }
  }

})();

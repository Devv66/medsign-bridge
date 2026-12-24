// MedSign Bridge scene layer: gesture waves, bridge ribbon, kinetic type,
// scroll scene shifts, 3D tilt, magnetic buttons, ripples, morph reveals.
// Decorative and participatory only. App logic in app.js is untouched and
// every flow works if this file fails to load.
// Guards: reduced-motion calm, hidden-tab pause, DPR cap, touch reduced.
(function () {
  "use strict";

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var small = window.innerWidth < 700;

  function init() {
    var body = document.body;

    /* ---------- injected decorative layers ---------- */
    var bg = document.createElement("div");
    bg.className = "fx-scene-bg"; bg.setAttribute("aria-hidden", "true");
    body.prepend(bg);

    var progress = document.createElement("div");
    progress.className = "fx-progress"; progress.setAttribute("aria-hidden", "true");
    body.appendChild(progress);

    var canvas = null, ctx = null;
    if (!reduced) {
      canvas = document.createElement("canvas");
      canvas.className = "fx-canvas"; canvas.setAttribute("aria-hidden", "true");
      body.prepend(canvas);
      ctx = canvas.getContext("2d");
    }

    var ring = null, dot = null;
    if (!reduced && fine) {
      ring = document.createElement("div"); ring.className = "fx-ring";
      ring.setAttribute("aria-hidden", "true");
      dot = document.createElement("div"); dot.className = "fx-dot";
      dot.setAttribute("aria-hidden", "true");
      body.appendChild(ring); body.appendChild(dot);
    }

    var chip = null;
    if (!reduced && fine) {
      chip = document.createElement("div");
      chip.className = "fx-chip"; chip.setAttribute("aria-hidden", "true");
      chip.textContent = "Move and scroll — the bridge responds";
      body.appendChild(chip);
      setTimeout(function () { if (chip) chip.classList.add("is-gone"); }, 6500);
    }
    function dismissChip() { if (chip) chip.classList.add("is-gone"); }

    /* ---------- hero scene card: bridge arc + sound bars ---------- */
    var hero = document.querySelector(".hero");
    var bars = [];
    var sceneCard = null;
    if (hero) {
      sceneCard = document.createElement("div");
      sceneCard.className = "fx-hero-scene";
      sceneCard.setAttribute("aria-hidden", "true");
      var barHtml = "";
      for (var bi = 0; bi < 17; bi++) barHtml += '<span class="fx-bar"></span>';
      sceneCard.innerHTML =
        '<span class="fx-scene-caption">Sign &rarr; confirm &rarr; doctor</span>' +
        '<svg viewBox="0 0 360 250" preserveAspectRatio="none">' +
        '<path class="fx-arc-echo" d="M36 196 Q180 30 324 196"/>' +
        '<path class="fx-arc-path" d="M36 206 Q180 52 324 206"/>' +
        '<line class="fx-deck" x1="24" y1="216" x2="336" y2="216"/>' +
        '<circle class="fx-node-p" cx="36" cy="206" r="9"/>' +
        '<circle class="fx-node-d" cx="324" cy="206" r="9"/>' +
        '<circle class="fx-traveller" r="5.5"><animateMotion dur="4.6s" repeatCount="indefinite" ' +
        'path="M36 206 Q180 52 324 206"/></circle></svg>' +
        '<div class="fx-bars">' + barHtml + "</div>" +
        '<span class="fx-gesture-ring" style="left:8px;bottom:18px;width:56px;height:56px"></span>' +
        '<span class="fx-gesture-ring" style="left:8px;bottom:18px;width:56px;height:56px;animation-delay:1.7s"></span>' +
        '<span class="fx-scene-label left">Patient</span>' +
        '<span class="fx-scene-label right">Doctor</span>';
      hero.appendChild(sceneCard);
      bars = Array.prototype.slice.call(sceneCard.querySelectorAll(".fx-bar"));
      if (reduced) {
        var traveller = sceneCard.querySelector(".fx-traveller");
        if (traveller) traveller.remove();
      }
    }

    /* ---------- kinetic marquee divider ---------- */
    if (hero) {
      var words = "Sign <b>&middot;</b> Confirm <b>&middot;</b> Be understood <b>&middot;</b> " +
        "Nothing stored <b>&middot;</b> You are the gate <b>&middot;</b> ";
      var marquee = document.createElement("div");
      marquee.className = "fx-marquee"; marquee.setAttribute("aria-hidden", "true");
      marquee.innerHTML = '<div class="fx-marquee-track"><span>' + words + words +
        "</span><span>" + words + words + "</span></div>";
      hero.after(marquee);
    }

    /* ---------- kinetic type: split hero heading into rising words ---------- */
    var h1 = hero ? hero.querySelector("h1") : null;
    if (h1 && !reduced) {
      h1.setAttribute("aria-label", h1.textContent.replace(/\s+/g, " ").trim());
      var wordIndex = 0;
      (function split(node) {
        Array.prototype.slice.call(node.childNodes).forEach(function (child) {
          if (child.nodeType === 3) {
            var frag = document.createDocumentFragment();
            child.textContent.split(/(\s+)/).forEach(function (part) {
              if (!part) return;
              if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(" ")); return; }
              var outer = document.createElement("span");
              outer.className = "fx-word"; outer.setAttribute("aria-hidden", "true");
              var inner = document.createElement("span");
              inner.textContent = part;
              inner.style.setProperty("--fx-d", (wordIndex++ * 110) + "ms");
              outer.appendChild(inner); frag.appendChild(outer);
            });
            node.replaceChild(frag, child);
          } else if (child.nodeType === 1 && child.tagName !== "BR") {
            split(child);
          }
        });
      })(h1);
    }

    requestAnimationFrame(function () {
      requestAnimationFrame(function () { body.classList.add("fx-ready"); });
    });
    setTimeout(function () { body.classList.add("fx-settled"); }, reduced ? 0 : 1900);

    /* ---------- shared pointer + scroll state ---------- */
    var pointer = { x: -9999, y: -9999, tx: -9999, ty: -9999, nx: 0, ny: 0, seen: false };
    var scrollVel = 0, lastScrollY = window.scrollY, heroVisible = true;
    var bursts = [];

    if (!reduced && fine) {
      window.addEventListener("pointermove", function (e) {
        pointer.tx = e.clientX; pointer.ty = e.clientY;
        pointer.nx = (e.clientX / window.innerWidth - 0.5) * 2;
        pointer.ny = (e.clientY / window.innerHeight - 0.5) * 2;
        if (!pointer.seen) { pointer.x = pointer.tx; pointer.y = pointer.ty; pointer.seen = true; }
        if (ring) { ring.classList.add("is-on"); dot.classList.add("is-on"); }
        var hot = e.target.closest && e.target.closest("button,a,input,select,textarea,.card");
        if (ring) ring.classList.toggle("is-hot", !!hot);
      }, { passive: true });
      document.addEventListener("pointerleave", function () {
        pointer.tx = -9999; pointer.ty = -9999;
        if (ring) { ring.classList.remove("is-on"); dot.classList.remove("is-on"); }
      });
      window.addEventListener("pointerdown", function () { if (ring) ring.classList.add("is-down"); }, { passive: true });
      window.addEventListener("pointerup", function () { if (ring) ring.classList.remove("is-down"); }, { passive: true });
    }
    if (!reduced) {
      window.addEventListener("pointerdown", function (e) {
        bursts.push({ x: e.clientX, y: e.clientY, born: performance.now() });
        if (bursts.length > 6) bursts.shift();
        dismissChip();
      }, { passive: true });
      window.addEventListener("touchmove", dismissChip, { passive: true, once: true });
    }

    /* ---------- scroll: progress, scene shift, panel-number drift ---------- */
    var panels = Array.prototype.slice.call(document.querySelectorAll(".panel"));
    var scrollTick = false;
    function onScroll() {
      if (scrollTick) return; scrollTick = true;
      requestAnimationFrame(function () {
        scrollTick = false;
        var y = window.scrollY;
        scrollVel = Math.min(1, Math.abs(y - lastScrollY) / 90);
        lastScrollY = y;
        var max = document.documentElement.scrollHeight - window.innerHeight;
        progress.style.width = (max > 0 ? (y / max) * 100 : 0) + "%";
        if (!reduced) {
          panels.forEach(function (panel) {
            var r = panel.getBoundingClientRect();
            var rel = (r.top + r.height / 2 - window.innerHeight / 2) / window.innerHeight;
            var shift = Math.max(-1, Math.min(1, rel)) * -9;
            panel.style.setProperty("--fx-shift", shift.toFixed(1) + "px");
            panel.style.setProperty("--fx-tilt-n", (shift * 0.35).toFixed(2) + "deg");
          });
        }
        if (y > 240) dismissChip();
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    /* ---------- reveal + scene-shift observers ---------- */
    if (reduced || !("IntersectionObserver" in window)) {
      panels.forEach(function (p) { p.classList.add("fx-in"); });
    } else {
      var revealIo = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) { e.target.classList.add("fx-in"); revealIo.unobserve(e.target); }
        });
      }, { threshold: 0.07, rootMargin: "0px 0px -36px 0px" });
      panels.forEach(function (p) { p.classList.add("fx-reveal"); revealIo.observe(p); });

      var sceneIo = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) body.dataset.fxScene = String(panels.indexOf(e.target) % 4);
        });
      }, { threshold: 0.32 });
      panels.forEach(function (p) { sceneIo.observe(p); });

      if (hero) {
        new IntersectionObserver(function (entries) {
          heroVisible = entries[0].isIntersecting;
        }, { threshold: 0.02 }).observe(hero);
      }
    }

    /* ---------- 3D tilt + glare ---------- */
    function addTilt(el, maxDeg, lift) {
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width;
        var py = (e.clientY - r.top) / r.height;
        el.classList.add("fx-tilt-live"); el.classList.remove("fx-tilt-reset");
        el.style.setProperty("--fx-mx", (px * 100).toFixed(1) + "%");
        el.style.setProperty("--fx-my", (py * 100).toFixed(1) + "%");
        el.style.transform = "perspective(950px) rotateX(" + ((0.5 - py) * maxDeg).toFixed(2) +
          "deg) rotateY(" + ((px - 0.5) * maxDeg * 1.15).toFixed(2) + "deg) translateY(" + lift + "px)";
      });
      el.addEventListener("pointerleave", function () {
        el.classList.remove("fx-tilt-live"); el.classList.add("fx-tilt-reset");
        el.style.transform = "";
      });
    }
    if (!reduced && fine) {
      document.querySelectorAll(".card").forEach(function (el) { addTilt(el, 7, -4); });
      document.querySelectorAll(".input-card").forEach(function (el) { addTilt(el, 4.5, -3); });
      panels.forEach(function (el) { addTilt(el, 1.5, -1); });

      /* magnetic buttons (cards keep tilt instead) */
      document.querySelectorAll(".btn").forEach(function (el) {
        el.classList.add("fx-magnetic");
        el.addEventListener("pointermove", function (e) {
          var r = el.getBoundingClientRect();
          var dx = (e.clientX - r.left - r.width / 2) * 0.14;
          var dy = (e.clientY - r.top - r.height / 2) * 0.22;
          dx = Math.max(-7, Math.min(7, dx)); dy = Math.max(-6, Math.min(6, dy));
          el.style.transform = "translate(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px)";
        });
        el.addEventListener("pointerleave", function () { el.style.transform = ""; });
      });
    }

    /* ---------- ripple + selection pulse ---------- */
    function ripple(el, clientX, clientY) {
      if (reduced || !el) return;
      var r = el.getBoundingClientRect();
      var size = Math.max(r.width, r.height) * 2.1;
      var span = document.createElement("span");
      span.className = "fx-ripple"; span.setAttribute("aria-hidden", "true");
      span.style.width = span.style.height = size + "px";
      span.style.left = (clientX - r.left) + "px";
      span.style.top = (clientY - r.top) + "px";
      el.appendChild(span);
      setTimeout(function () { span.remove(); }, 800);
    }
    if (!reduced) {
      document.addEventListener("pointerdown", function (e) {
        var el = e.target.closest && e.target.closest(".card,.btn,.segment");
        if (el) ripple(el, e.clientX, e.clientY);
      }, { passive: true });
      document.addEventListener("click", function (e) {
        var card = e.target.closest && e.target.closest(".card");
        if (card) {
          card.classList.remove("fx-selected"); void card.offsetWidth;
          card.classList.add("fx-selected");
        }
      });
      var scenario = document.getElementById("scenario");
      if (scenario) {
        scenario.addEventListener("change", function () {
          var card = scenario.closest(".input-card");
          if (card) {
            var r = card.getBoundingClientRect();
            ripple(card, r.left + r.width / 2, r.top + r.height / 2);
            card.classList.remove("fx-selected"); void card.offsetWidth;
            card.classList.add("fx-selected");
          }
        });
      }
    }

    /* ---------- morph reveals: confirm gate, big displays, summary ---------- */
    function morphIn(el) {
      if (!el || reduced) return;
      el.classList.remove("fx-morph-in"); void el.offsetWidth;
      el.classList.add("fx-morph-in");
    }
    ["confirm-box", "big-display", "doctor-display"].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      new MutationObserver(function () { if (!el.hidden) morphIn(el); })
        .observe(el, { attributes: true, attributeFilter: ["hidden"] });
    });

    var summary = document.getElementById("summary");
    if (summary && !reduced) {
      new MutationObserver(function () {
        morphIn(summary);
        summary.querySelectorAll(".summary-item").forEach(function (item, i) {
          item.classList.add("fx-item-in");
          item.style.setProperty("--fx-d", (i * 90) + "ms");
        });
        var panel = summary.closest(".panel-summary");
        if (panel && summary.querySelector(".summary-item")) {
          panel.classList.remove("fx-flash"); void panel.offsetWidth;
          panel.classList.add("fx-flash");
        }
      }).observe(summary, { childList: true });
    }

    /* confidence bars: count up to the real value, never beyond it */
    var segments = document.getElementById("segments");
    if (segments && !reduced) {
      new MutationObserver(function () {
        segments.querySelectorAll(".segment").forEach(function (seg, i) {
          if (seg.dataset.fxSeen) return;
          seg.dataset.fxSeen = "1";
          seg.classList.add("fx-seg-in");
          seg.style.setProperty("--fx-d", (i * 110) + "ms");
          var conf = seg.querySelector(".conf");
          if (!conf) return;
          var match = conf.textContent.match(/(\d+)%/);
          if (!match) return;
          var target = parseInt(match[1], 10);
          var suffix = conf.textContent.indexOf("please check") >= 0 ? " — please check" : "";
          var start = performance.now() + i * 110;
          (function count(now) {
            var t = Math.min(1, Math.max(0, (now - start) / 950));
            var eased = 1 - Math.pow(1 - t, 3);
            conf.textContent = "Confidence " + Math.round(target * eased) + "%" + suffix;
            if (t < 1 && !document.hidden) requestAnimationFrame(count);
            else conf.textContent = "Confidence " + target + "%" + suffix;
          })(performance.now());
        });
      }).observe(segments, { childList: true });
    }

    if (reduced) return; /* calm from here: no canvas, cursor, or parallax */

    /* ---------- canvas: gesture-wave ribbon + bridge + sound bars ---------- */
    var W = 0, H = 0, raf = 0, t0 = performance.now();
    var dots = [];
    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, small ? 1 : 1.5);
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var count = small ? 22 : 44;
      dots = [];
      for (var i = 0; i < count; i++) {
        dots.push({
          x: Math.random() * W, y: Math.random() * H,
          r: 1.4 + Math.random() * 2.4, phase: Math.random() * 6.283,
          speed: 0.12 + Math.random() * 0.3,
          warm: Math.random() < 0.22
        });
      }
    }
    var resizeTimer = 0;
    window.addEventListener("resize", function () {
      clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 140);
    });
    resize();

    function gauss(d, sigma) { return Math.exp(-(d * d) / (2 * sigma * sigma)); }

    function draw(now) {
      var t = Math.max(0, (now - t0) / 1000);
      var scene = parseInt(body.dataset.fxScene || "0", 10);
      var hueShift = scene * 14;
      ctx.clearRect(0, 0, W, H);

      /* flowing ribbons: amplitude swells near the cursor, phase follows scroll */
      var ribbons = small ? 2 : 4;
      for (var k = 0; k < ribbons; k++) {
        var baseY = H * (0.3 + k * 0.17) + Math.sin(t * 0.24 + k) * 14;
        var amp = 16 + k * 7 + scrollVel * 26;
        ctx.beginPath();
        for (var x = -20; x <= W + 20; x += 14) {
          var near = pointer.seen ? gauss(x - pointer.x, 230) * gauss(baseY - pointer.y, 320) : 0;
          var y = baseY
            + Math.sin(x * 0.006 + t * (0.55 + k * 0.13) + window.scrollY * 0.0016 + k * 1.7) * amp * (1 + near * 1.9)
            + Math.sin(x * 0.017 - t * 0.8 + k) * amp * 0.32 * (1 + near);
          if (x === -20) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        var grad = ctx.createLinearGradient(0, 0, W, 0);
        grad.addColorStop(0, "hsla(" + (168 + hueShift) + ",72%,34%," + (0.16 - k * 0.025) + ")");
        grad.addColorStop(0.55, "hsla(" + (160 + hueShift) + ",78%,40%," + (0.24 - k * 0.035) + ")");
        grad.addColorStop(1, "hsla(36,74%,46%," + (0.15 - k * 0.02) + ")");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.4 - k * 0.35;
        ctx.stroke();
      }

      /* sound-wave bars along a band: each bar answers the cursor */
      var bandY = H * 0.86, step = small ? 34 : 26;
      for (var bx = step / 2; bx < W; bx += step) {
        var nearBar = pointer.seen ? gauss(bx - pointer.x, 190) * gauss(bandY - pointer.y, 420) : 0;
        var h = 8 + Math.abs(Math.sin(bx * 0.011 + t * 1.6)) * 26
          + nearBar * 74 + scrollVel * 22 * Math.abs(Math.sin(bx * 0.02 + t * 3));
        ctx.beginPath();
        ctx.strokeStyle = nearBar > 0.45
          ? "rgba(217,138,31," + (0.35 + nearBar * 0.5) + ")"
          : "rgba(11,110,99," + (0.16 + nearBar * 0.45) + ")";
        ctx.lineWidth = 4; ctx.lineCap = "round";
        ctx.moveTo(bx, bandY - h / 2); ctx.lineTo(bx, bandY + h / 2);
        ctx.stroke();
      }

      /* bridge arc joining two shores, particles travelling patient to doctor */
      var x0 = W * 0.05, x1 = W * 0.95, yb = H * 0.7;
      var lift = 90 + Math.sin(t * 0.5) * 16
        + (pointer.seen ? gauss(pointer.y - yb, 380) * 60 : 0)
        + scrollVel * 40;
      ctx.beginPath();
      ctx.strokeStyle = "rgba(11,110,99,.20)"; ctx.lineWidth = 2;
      ctx.moveTo(x0, yb); ctx.quadraticCurveTo(W / 2, yb - lift * 2, x1, yb); ctx.stroke();
      [[x0, "194,58,38"], [x1, "11,110,99"]].forEach(function (node, ni) {
        var pulse = 1 + Math.sin(t * 2 + ni * 3.14) * 0.18;
        ctx.beginPath(); ctx.fillStyle = "rgba(" + node[1] + ",.16)";
        ctx.arc(node[0], yb, 17 * pulse, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "rgba(" + node[1] + ",.85)"; ctx.lineWidth = 2.5;
        ctx.arc(node[0], yb, 6.5, 0, 6.283); ctx.fill(); ctx.stroke();
      });
      for (var p = 0; p < 16; p++) {
        var u = (t * 0.055 + p / 16) % 1, v = 1 - u;
        var px = v * v * x0 + 2 * v * u * (W / 2) + u * u * x1;
        var py = v * v * yb + 2 * v * u * (yb - lift * 2) + u * u * yb;
        ctx.beginPath();
        ctx.fillStyle = "rgba(18,160,141," + (0.14 + u * 0.55).toFixed(3) + ")";
        ctx.arc(px, py, 2.4 + u * 1.2, 0, 6.283); ctx.fill();
      }

      /* drifting sign-constellation dots, linked when the cursor passes */
      dots.forEach(function (d) {
        var dx = d.x + Math.sin(t * d.speed + d.phase) * 22;
        var dy = d.y + Math.cos(t * d.speed * 0.8 + d.phase) * 16 - (window.scrollY * 0.03 % 60);
        if (pointer.seen) {
          var dist = Math.hypot(dx - pointer.x, dy - pointer.y);
          if (dist < 170) {
            ctx.beginPath();
            ctx.strokeStyle = "rgba(18,160,141," + ((1 - dist / 170) * 0.4).toFixed(3) + ")";
            ctx.lineWidth = 1;
            ctx.moveTo(dx, dy); ctx.lineTo(pointer.x, pointer.y); ctx.stroke();
            dx += (dx - pointer.x) * 0.05; dy += (dy - pointer.y) * 0.05;
          }
        }
        ctx.beginPath();
        ctx.fillStyle = d.warm ? "rgba(217,138,31,.55)" : "rgba(11,110,99,.42)";
        ctx.arc(dx, dy, d.r, 0, 6.283); ctx.fill();
      });

      /* gesture rings: periodic breath from the patient shore + click bursts */
      var breath = (t % 3.6) / 3.6;
      ctx.beginPath();
      ctx.strokeStyle = "rgba(18,160,141," + ((1 - breath) * 0.4).toFixed(3) + ")";
      ctx.lineWidth = 1.6;
      ctx.arc(x0, yb, Math.max(1, 14 + breath * 92), 0, 6.283); ctx.stroke();
      bursts = bursts.filter(function (b) { return now - b.born < 900; });
      bursts.forEach(function (b) {
        var age = (now - b.born) / 900;
        [0, 0.22].forEach(function (lag) {
          var a = Math.max(0, age - lag);
          if (a <= 0) return;
          ctx.beginPath();
          ctx.strokeStyle = "rgba(217,138,31," + ((1 - a) * 0.55).toFixed(3) + ")";
          ctx.lineWidth = 2;
          ctx.arc(b.x, b.y, 8 + a * 86, 0, 6.283); ctx.stroke();
        });
      });

      scrollVel *= 0.92;
    }

    /* ---------- hero bars + parallax + cursor, one shared loop ---------- */
    var parX = 0, parY = 0;
    var tagline = hero ? hero.querySelector(".tagline") : null;
    var trust = hero ? hero.querySelector(".trust-row") : null;

    function frame(now) {
      raf = 0;
      if (document.hidden) return;
      pointer.x += (pointer.tx - pointer.x) * 0.16;
      pointer.y += (pointer.ty - pointer.y) * 0.16;
      if (ring && pointer.seen) {
        ring.style.transform = "translate(" + pointer.x + "px," + pointer.y + "px)";
        dot.style.transform = "translate(" + pointer.tx + "px," + pointer.ty + "px)";
      }
      parX += (pointer.nx - parX) * 0.055;
      parY += (pointer.ny - parY) * 0.055;
      body.style.setProperty("--fx-par-x", (parX * 26).toFixed(1) + "px");
      body.style.setProperty("--fx-par-y", (parY * 18).toFixed(1) + "px");
      if (fine && heroVisible) {
        if (h1) h1.style.transform = "translate(" + (parX * -7).toFixed(1) + "px," + (parY * -4).toFixed(1) + "px)";
        if (tagline) tagline.style.transform = "translate(" + (parX * -12).toFixed(1) + "px," + (parY * -6).toFixed(1) + "px)";
        if (trust) trust.style.transform = "translate(" + (parX * -16).toFixed(1) + "px," + (parY * -8).toFixed(1) + "px)";
        if (sceneCard) {
          sceneCard.style.transform = "translate(" + (parX * 14).toFixed(1) + "px," + (parY * 10).toFixed(1) +
            "px) rotate(" + (1.2 + parX * 1.4).toFixed(2) + "deg)";
        }
      }
      if (bars.length && heroVisible) {
        var t = Math.max(0, (now - t0) / 1000);
        var rect = sceneCard.getBoundingClientRect();
        bars.forEach(function (bar, i) {
          var cx = rect.left + rect.width * (0.24 + (i / (bars.length - 1)) * 0.52);
          var near = pointer.seen ? gauss(cx - pointer.x, 150) * gauss(rect.top + rect.height / 2 - pointer.y, 260) : 0;
          var amp = 0.22 + Math.abs(Math.sin(t * 1.9 + i * 0.62)) * 0.42 + near * 0.55 + scrollVel * 0.25;
          bar.style.setProperty("--fx-amp", Math.min(1, amp).toFixed(3));
        });
      }
      draw(now);
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && !raf) raf = requestAnimationFrame(frame);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

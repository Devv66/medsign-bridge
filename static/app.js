"use strict";

const EMERGENCY_CARDS = [
  "I need help.",
  "I have chest pain.",
  "I cannot breathe well.",
  "I am allergic to penicillin.",
  "I am Deaf. Please type or write your reply.",
  "Please call an interpreter.",
  "Where is the emergency room?",
  "I take medicine every day. I will show you the name.",
];
// The first three cards are time-critical, so they carry the urgent tint.
const URGENT_CARD_COUNT = 3;

const $ = (id) => document.getElementById(id);
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let pendingSegments = [];
let confirmedSegments = [];
let recordedBlob = null;
let recorder = null;
let stream = null;
let currentStep = 0;

function scrollToEl(el) {
  el.scrollIntoView({ behavior: prefersReducedMotion.matches ? "auto" : "smooth", block: "center" });
}

/* Step rail: Cards -> Sign -> Confirm -> Doctor -> Summary.
   The rail only moves forward during a visit; Clear everything resets it. */
function setStep(step) {
  currentStep = Math.max(currentStep, step);
  document.querySelectorAll(".rail-step").forEach((el) => {
    const n = Number(el.dataset.step);
    el.classList.toggle("is-done", n < currentStep);
    el.classList.toggle("is-active", n === currentStep);
    if (n === currentStep) {
      el.setAttribute("aria-current", "step");
    } else {
      el.removeAttribute("aria-current");
    }
  });
  $("rail-fill").style.transform = "scaleX(" + currentStep / 4 + ")";
}

function resetStep() {
  currentStep = 0;
  setStep(0);
}

function setStatus(text, kind) {
  const el = $("status");
  el.textContent = text;
  el.classList.toggle("is-error", kind === "error");
  el.classList.toggle("is-busy", kind === "busy");
}

function showBig(text) {
  $("big-text").textContent = text;
  const box = $("big-display");
  box.hidden = false;
  // Restart the pop animation even if the panel was already open.
  box.style.animation = "none";
  void box.offsetWidth;
  box.style.animation = "";
  scrollToEl(box);
}

function renderCards() {
  const wrap = $("cards");
  EMERGENCY_CARDS.forEach((text, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "card" + (i < URGENT_CARD_COUNT ? " card-urgent" : "");
    btn.textContent = text;
    btn.setAttribute("aria-label", "Show on screen: " + text);
    btn.addEventListener("click", () => showBig(text));
    wrap.appendChild(btn);
  });
  $("big-close").addEventListener("click", () => {
    $("big-display").hidden = true;
    $("cards-heading").focus();
  });
}

async function loadHealth() {
  const pill = $("mode-banner");
  try {
    const res = await fetch("/api/health");
    const health = await res.json();
    if (health.mode === "live") {
      pill.classList.add("is-live");
      $("mode-text").textContent =
        "Live mode: signing is translated by the Sign-Speak API (" + health.model + ")." +
        (health.flavor === "v1"
          ? " This live connection accepts a public clip link only, so camera recording and file upload are off here. Do not paste a private patient clip link."
          : "");
      if (health.flavor === "v1") {
        // v1 takes a public URL only; recording/uploading would always fail.
        $("record").disabled = true;
        $("clip").disabled = true;
        $("scenario").disabled = true;
        ["record", "clip", "scenario"].forEach((id) => {
          const card = $(id).closest(".input-card");
          if (card) card.classList.add("is-disabled");
        });
      }
    } else {
      pill.classList.add("is-mock");
      $("mode-text").textContent =
        "Mock mode: translations are samples for trying the flow, not a live Sign-Speak translation. Emergency cards always work.";
    }
  } catch (err) {
    pill.classList.add("is-offline");
    $("mode-text").textContent = "Server not reachable. Emergency cards still work.";
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function setRecordingUi(recording) {
  $("record").classList.toggle("is-recording", recording);
  $("record-label").textContent = recording ? "Stop recording" : "Start camera recording";
}

async function toggleRecording() {
  if (recorder && recorder.state === "recording") {
    recorder.stop();
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  } catch (err) {
    setStatus("Camera not available. You can upload a clip instead.", "error");
    return;
  }
  setStep(1);
  const preview = $("preview");
  preview.srcObject = stream;
  preview.hidden = false;
  $("preview-wrap").hidden = false;
  await preview.play();
  const chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    recordedBlob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
    stream.getTracks().forEach((t) => t.stop());
    preview.hidden = true;
    $("preview-wrap").hidden = true;
    setRecordingUi(false);
    setStatus("Recording ready. Press Translate my signing.");
  };
  recorder.start();
  setRecordingUi(true);
  setStatus("Recording. Sign at normal speed, waist up in frame.");
}

function renderSegments(segments) {
  const list = $("segments");
  list.innerHTML = "";
  let anyLow = false;
  segments.forEach((seg) => {
    const li = document.createElement("li");
    li.className = "segment" + (seg.low_confidence ? " low" : "");
    if (seg.low_confidence) anyLow = true;
    const hasConfidence = typeof seg.confidence === "number" && isFinite(seg.confidence);
    const pct = hasConfidence ? Math.round(Math.max(0, Math.min(1, seg.confidence)) * 100) : null;

    const text = document.createElement("p");
    text.className = "segment-text";
    text.textContent = seg.text;
    li.appendChild(text);

    const row = document.createElement("div");
    row.className = "conf-row";
    const track = document.createElement("div");
    track.className = "conf-track";
    track.setAttribute("role", "img");
    track.setAttribute("aria-label", hasConfidence
      ? "Recognition confidence " + pct + " percent"
      : "Recognition confidence not reported by the API");
    const fill = document.createElement("div");
    fill.className = "conf-fill";
    track.appendChild(fill);
    const conf = document.createElement("span");
    conf.className = "conf";
    conf.textContent = hasConfidence
      ? "Confidence " + pct + "%" + (seg.low_confidence ? " — please check" : "")
      : "Confidence not reported — please check";
    if (!hasConfidence) li.classList.add("conf-unknown");
    row.appendChild(track);
    row.appendChild(conf);
    li.appendChild(row);
    list.appendChild(li);

    // Animate the bar from zero on the next frame so the transform runs.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        fill.style.transform = "scaleX(" + (pct === null ? 0 : pct / 100) + ")";
      });
    });
  });
  $("low-conf-note").hidden = !anyLow;
  $("confirm-box").hidden = false;
  setStep(2);
  scrollToEl($("confirm-box"));
}

async function translate() {
  setStep(1);
  setStatus("Translating", "busy");
  $("translate").disabled = true;
  try {
    const payload = { scenario: $("scenario").value };
    const clipUrl = $("clip-url").value.trim();
    if (clipUrl) payload.video_url = clipUrl;
    const file = $("clip").files[0];
    const blob = file || recordedBlob;
    if (blob && !clipUrl) {
      if (blob.size > 20 * 1024 * 1024) {
        setStatus("That clip is over 20 MB. Please use a shorter clip.", "error");
        return;
      }
      payload.video_base64 = await blobToBase64(blob);
    }
    const res = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Translation failed");
    pendingSegments = data.segments;
    setStatus(data.source === "mock"
      ? "Mock translation ready. Check it below before the doctor sees it."
      : "Translation ready (" + data.model + "). Check it below before the doctor sees it.");
    renderSegments(pendingSegments);
  } catch (err) {
    setStatus("Could not translate: " + err.message +
      ". Emergency cards above still work.", "error");
  } finally {
    $("translate").disabled = false;
  }
}

async function renderSummary() {
  if (!confirmedSegments.length) return;
  const res = await fetch("/api/summary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ segments: confirmedSegments }),
  });
  const data = await res.json();
  const wrap = $("summary");
  wrap.innerHTML = "";
  const labels = {
    symptoms: "Symptoms", locations: "Body location", durations: "Duration",
    allergies: "Allergies", medication: "Medication",
  };
  let any = false;
  Object.keys(labels).forEach((field) => {
    const items = data.summary[field] || [];
    if (!items.length) return;
    any = true;
    const group = document.createElement("div");
    group.className = "summary-group";
    const h = document.createElement("h3");
    h.textContent = labels[field];
    group.appendChild(h);
    const ul = document.createElement("ul");
    ul.className = "summary-items";
    items.forEach((item) => {
      const li = document.createElement("li");
      li.className = "summary-item";
      const value = document.createElement("span");
      value.className = "summary-value";
      value.textContent = item.value;
      const src = document.createElement("span");
      src.className = "source";
      src.textContent = "from: \"" + item.source + "\"";
      li.appendChild(value);
      li.appendChild(src);
      ul.appendChild(li);
    });
    group.appendChild(ul);
    wrap.appendChild(group);
  });
  if (!any) {
    wrap.innerHTML = "<p class=\"summary-empty\">Nothing structured found yet. The confirmed text above is still the record.</p>";
  }
  wrap.dataset.text = confirmedSegments.map((s) => s.text).join(" ");
}

function confirmSegments() {
  confirmedSegments = confirmedSegments.concat(pendingSegments);
  pendingSegments = [];
  $("confirm-box").hidden = true;
  setStep(3);
  showBig(confirmedSegments.map((s) => s.text).join(" "));
  renderSummary();
}

function doctorShow() {
  const text = $("doctor-input").value.trim();
  if (!text) return;
  $("doctor-text").textContent = text;
  const box = $("doctor-display");
  box.hidden = false;
  box.style.animation = "none";
  void box.offsetWidth;
  box.style.animation = "";
  setStep(4);
  scrollToEl(box);
}

function doctorSpeak() {
  const text = $("doctor-input").value.trim();
  if (!text || !("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

document.addEventListener("DOMContentLoaded", () => {
  renderCards();
  loadHealth();
  setStep(0);
  $("record").addEventListener("click", toggleRecording);
  $("translate").addEventListener("click", translate);
  $("confirm").addEventListener("click", confirmSegments);
  $("retry").addEventListener("click", () => {
    pendingSegments = [];
    $("confirm-box").hidden = true;
    setStatus("Okay, sign again when ready.");
  });
  $("doctor-show").addEventListener("click", doctorShow);
  $("doctor-speak").addEventListener("click", doctorSpeak);
  $("copy-summary").addEventListener("click", async () => {
    const text = $("summary").innerText;
    try {
      await navigator.clipboard.writeText(text);
      $("copy-status").textContent = "Summary copied.";
    } catch (err) {
      $("copy-status").textContent = "Copy was blocked by the browser. You can select the summary text manually.";
    }
  });
  $("print-summary").addEventListener("click", () => window.print());
  $("clear-all").addEventListener("click", () => {
    pendingSegments = [];
    confirmedSegments = [];
    recordedBlob = null;
    $("clip").value = "";
    $("clip-url").value = "";
    $("doctor-input").value = "";
    $("confirm-box").hidden = true;
    $("big-display").hidden = true;
    $("doctor-display").hidden = true;
    $("summary").innerHTML = "<p class=\"summary-empty\">No confirmed translation yet.</p>";
    $("copy-status").textContent = "";
    resetStep();
    setStatus("Cleared. Nothing from this visit is kept.");
  });
});

/* Scroll reveal: transform/opacity only. The js class gates the hidden
   state, so content stays visible if this file ever fails to load. */
(function initReveal() {
  document.documentElement.classList.add("js");
  const items = document.querySelectorAll(".reveal");
  if (prefersReducedMotion.matches || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("is-in"));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-in");
        observer.unobserve(entry.target);
      }
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  items.forEach((el) => observer.observe(el));
})();

/* Butter polish: hero stat count-up and top-nav section tracking.
   Decorative only; the printed values are the real ones and the count
   always lands exactly on them. Reduced motion leaves them standing. */
(function initPolish() {
  const links = {};
  document.querySelectorAll(".topnav a").forEach((a) => {
    links[a.getAttribute("href").slice(1)] = a;
  });
  if ("IntersectionObserver" in window) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting || !links[en.target.id]) return;
        Object.keys(links).forEach((k) => {
          links[k].classList.toggle("ms-active", k === en.target.id);
        });
      });
    }, { rootMargin: "-20% 0px -65% 0px" });
    Object.keys(links).forEach((id) => {
      const n = document.getElementById(id);
      if (n) spy.observe(n);
    });
  }

  if (prefersReducedMotion.matches) return;

  function countUp(node, target, suffix, delay) {
    if (!node || target <= 0) return;
    let start = null;
    const DUR = 1000;
    function frame(now) {
      if (start === null) start = now;
      const t = Math.min(1, (now - start) / DUR);
      const eased = 1 - Math.pow(1 - t, 4);
      node.textContent = Math.round(target * eased) + suffix;
      if (t < 1) requestAnimationFrame(frame);
      else node.textContent = target + suffix;
    }
    setTimeout(() => requestAnimationFrame(frame), delay);
  }

  document.querySelectorAll(".hero-stats dt").forEach((dt, i) => {
    const m = dt.textContent.trim().match(/^(\d+)(\/40| gate)?$/);
    if (m) countUp(dt, parseInt(m[1], 10), m[2] || "", 560 + i * 90);
  });
})();

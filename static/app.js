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

const $ = (id) => document.getElementById(id);
let pendingSegments = [];
let confirmedSegments = [];
let recordedBlob = null;
let recorder = null;
let stream = null;

function showBig(text) {
  $("big-text").textContent = text;
  $("big-display").hidden = false;
  $("big-display").scrollIntoView({ behavior: "smooth" });
}

function renderCards() {
  const wrap = $("cards");
  EMERGENCY_CARDS.forEach((text) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "card";
    btn.textContent = text;
    btn.addEventListener("click", () => showBig(text));
    wrap.appendChild(btn);
  });
  $("big-close").addEventListener("click", () => { $("big-display").hidden = true; });
}

async function loadHealth() {
  try {
    const res = await fetch("/api/health");
    const health = await res.json();
    $("mode-banner").textContent = health.mode === "live"
      ? "Live mode: signing is translated by the Sign-Speak API (" + health.model + ")."
      : "Mock mode: translations are samples for trying the flow, not a live Sign-Speak translation. Emergency cards always work.";
  } catch (err) {
    $("mode-banner").textContent = "Server not reachable. Emergency cards still work.";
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

async function toggleRecording() {
  if (recorder && recorder.state === "recording") {
    recorder.stop();
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  } catch (err) {
    $("status").textContent = "Camera not available. You can upload a clip instead.";
    return;
  }
  const preview = $("preview");
  preview.srcObject = stream;
  preview.hidden = false;
  await preview.play();
  const chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    recordedBlob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
    stream.getTracks().forEach((t) => t.stop());
    preview.hidden = true;
    $("record").textContent = "Start camera recording";
    $("status").textContent = "Recording ready. Press Translate my signing.";
  };
  recorder.start();
  $("record").textContent = "Stop recording";
  $("status").textContent = "Recording. Sign at normal speed, waist up in frame.";
}

function renderSegments(segments) {
  const list = $("segments");
  list.innerHTML = "";
  let anyLow = false;
  segments.forEach((seg) => {
    const li = document.createElement("li");
    if (seg.low_confidence) { li.className = "low"; anyLow = true; }
    const pct = Math.round((seg.confidence || 0) * 100);
    li.textContent = seg.text;
    const conf = document.createElement("span");
    conf.className = "conf";
    conf.textContent = "Confidence " + pct + "%" + (seg.low_confidence ? " — please check this one" : "");
    li.appendChild(conf);
    list.appendChild(li);
  });
  $("low-conf-note").hidden = !anyLow;
  $("confirm-box").hidden = false;
  $("confirm-box").scrollIntoView({ behavior: "smooth" });
}

async function translate() {
  $("status").textContent = "Translating...";
  const payload = { scenario: $("scenario").value };
  const clipUrl = $("clip-url").value.trim();
  if (clipUrl) payload.video_url = clipUrl;
  const file = $("clip").files[0];
  const blob = file || recordedBlob;
  if (blob && !clipUrl) {
    if (blob.size > 20 * 1024 * 1024) {
      $("status").textContent = "That clip is over 20 MB. Please use a shorter clip.";
      return;
    }
    payload.video_base64 = await blobToBase64(blob);
  }
  try {
    const res = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Translation failed");
    pendingSegments = data.segments;
    $("status").textContent = data.source === "mock"
      ? "Mock translation ready. Check it below."
      : "Translation ready (" + data.model + "). Check it below.";
    renderSegments(pendingSegments);
  } catch (err) {
    $("status").textContent = "Could not translate: " + err.message +
      ". Emergency cards above still work.";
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
    const h = document.createElement("h3");
    h.textContent = labels[field];
    wrap.appendChild(h);
    const ul = document.createElement("ul");
    items.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item.value + " ";
      const src = document.createElement("span");
      src.className = "source";
      src.textContent = "(from: \"" + item.source + "\")";
      li.appendChild(src);
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
  });
  if (!any) wrap.innerHTML = "<p>Nothing structured found yet. The confirmed text above is still the record.</p>";
  wrap.dataset.text = confirmedSegments.map((s) => s.text).join(" ");
}

function confirmSegments() {
  confirmedSegments = confirmedSegments.concat(pendingSegments);
  pendingSegments = [];
  $("confirm-box").hidden = true;
  showBig(confirmedSegments.map((s) => s.text).join(" "));
  renderSummary();
}

function doctorShow() {
  const text = $("doctor-input").value.trim();
  if (!text) return;
  $("doctor-text").textContent = text;
  $("doctor-display").hidden = false;
  $("doctor-display").scrollIntoView({ behavior: "smooth" });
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
  $("record").addEventListener("click", toggleRecording);
  $("translate").addEventListener("click", translate);
  $("confirm").addEventListener("click", confirmSegments);
  $("retry").addEventListener("click", () => {
    pendingSegments = [];
    $("confirm-box").hidden = true;
    $("status").textContent = "Okay, sign again when ready.";
  });
  $("doctor-show").addEventListener("click", doctorShow);
  $("doctor-speak").addEventListener("click", doctorSpeak);
  $("copy-summary").addEventListener("click", async () => {
    const text = $("summary").innerText;
    try { await navigator.clipboard.writeText(text); } catch (err) { /* clipboard may be blocked */ }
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
    $("summary").innerHTML = "<p>No confirmed translation yet.</p>";
    $("status").textContent = "Cleared. Nothing from this visit is kept.";
  });
});

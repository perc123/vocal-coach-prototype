// Entry point: wires together microphone input, pitch detection, onset detection, and the canvas visualisations.

import { createPitchAnalyzer, analyzePitch } from "./pitch.js";
import { OnsetDetector } from "./onset.js";

// ---- DOM ----
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const statusEl = document.getElementById("status");
const noteEl = document.getElementById("noteName");
const freqEl = document.getElementById("frequency");
const centsEl = document.getElementById("cents");
const clarityEl = document.getElementById("clarity");
const onsetCountEl = document.getElementById("onsetCount");
const latencyEl = document.getElementById("latency");
const waveformCanvas = document.getElementById("waveformCanvas");
const pitchCanvas = document.getElementById("pitchCanvas");
const waveformCtx = waveformCanvas.getContext("2d");
const pitchCtx = pitchCanvas.getContext("2d");

// ---- Audio state ----
let audioCtx = null;
let analyser = null;
let stream = null;
let source = null;
let rafId = null;
let pitchAnalyzer = null;
let onsetDetector = null;

// ---- Visualisation state (rolling 5 seconds of pitch) ----
const HISTORY_SECONDS = 5;
const HISTORY_FPS = 60;
const HISTORY_SIZE = HISTORY_SECONDS * HISTORY_FPS;
const pitchHistory = new Array(HISTORY_SIZE).fill(null);
const onsetHistory = new Array(HISTORY_SIZE).fill(false);
let historyHead = 0;
let onsetCount = 0;

// ---- Pitch curve range (MIDI) ----
const MIDI_LOW = 40;  // E2
const MIDI_HIGH = 84; // C6

// ---- Latency tracking ----
let latencyEMA = null;

async function start() {
  try {
    statusEl.textContent = "Requesting microphone…";
    statusEl.className = "status";

    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    source = audioCtx.createMediaStreamSource(stream);

    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.0;
    source.connect(analyser);

    pitchAnalyzer = createPitchAnalyzer(analyser.fftSize);
    onsetDetector = new OnsetDetector(analyser.frequencyBinCount);

    onsetCount = 0;
    onsetCountEl.textContent = "0";
    pitchHistory.fill(null);
    onsetHistory.fill(false);

    statusEl.textContent = `Running · ${audioCtx.sampleRate} Hz · FFT ${analyser.fftSize}`;
    statusEl.className = "status active";

    startBtn.disabled = true;
    stopBtn.disabled = false;

    loop();
  } catch (err) {
    statusEl.textContent = `Error: ${err.message || err}`;
    statusEl.className = "status error";
    console.error(err);
  }
}

function stop() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  if (source) source.disconnect();
  if (stream) stream.getTracks().forEach((t) => t.stop());
  if (audioCtx) audioCtx.close();
  audioCtx = null;
  analyser = null;
  stream = null;
  source = null;
  pitchAnalyzer = null;
  onsetDetector = null;

  statusEl.textContent = "Stopped";
  statusEl.className = "status";
  startBtn.disabled = false;
  stopBtn.disabled = true;
}

function loop() {
  const t0 = performance.now();

  // Pitch detection
  const p = analyzePitch(analyser, pitchAnalyzer, audioCtx.sampleRate);

  // Onset detection
  const { onset } = onsetDetector.update(analyser);
  if (onset) onsetCount++;

  // Update history (rolling buffer)
  pitchHistory[historyHead] = p.midi;
  onsetHistory[historyHead] = onset;
  historyHead = (historyHead + 1) % HISTORY_SIZE;

  // Render
  drawWaveform();
  drawPitchCurve();

  // Update readouts
  if (p.midi !== null) {
    noteEl.textContent = `${p.noteName}${p.octave}`;
    freqEl.textContent = `${p.pitch.toFixed(1)} Hz`;
    centsEl.textContent = `${p.cents > 0 ? "+" : ""}${p.cents}`;
    clarityEl.textContent = p.clarity.toFixed(2);
  } else {
    noteEl.textContent = "—";
    freqEl.textContent = "— Hz";
    centsEl.textContent = "—";
    clarityEl.textContent = p.clarity ? p.clarity.toFixed(2) : "—";
  }
  onsetCountEl.textContent = String(onsetCount);

  // Latency = time from start of this analysis frame to end of draw
  const dt = performance.now() - t0;
  latencyEMA = latencyEMA == null ? dt : 0.9 * latencyEMA + 0.1 * dt;
  latencyEl.textContent = `${latencyEMA.toFixed(1)} ms`;

  rafId = requestAnimationFrame(loop);
}

// ---- Drawing ----

function drawWaveform() {
  const w = waveformCanvas.width;
  const h = waveformCanvas.height;
  const buf = pitchAnalyzer.buffer;

  waveformCtx.fillStyle = "#1f2630";
  waveformCtx.fillRect(0, 0, w, h);

  waveformCtx.strokeStyle = "#58a6ff";
  waveformCtx.lineWidth = 1.2;
  waveformCtx.beginPath();
  const step = Math.max(1, Math.floor(buf.length / w));
  for (let x = 0; x < w; x++) {
    const s = buf[x * step];
    const y = h / 2 - s * (h / 2) * 0.9;
    if (x === 0) waveformCtx.moveTo(x, y);
    else waveformCtx.lineTo(x, y);
  }
  waveformCtx.stroke();

  // Centre line
  waveformCtx.strokeStyle = "#2a313c";
  waveformCtx.lineWidth = 1;
  waveformCtx.beginPath();
  waveformCtx.moveTo(0, h / 2);
  waveformCtx.lineTo(w, h / 2);
  waveformCtx.stroke();
}

function drawPitchCurve() {
  const w = pitchCanvas.width;
  const h = pitchCanvas.height;

  pitchCtx.fillStyle = "#1f2630";
  pitchCtx.fillRect(0, 0, w, h);

  // Horizontal gridlines per octave
  pitchCtx.strokeStyle = "#2a313c";
  pitchCtx.lineWidth = 1;
  pitchCtx.fillStyle = "#8b949e";
  pitchCtx.font = "10px ui-monospace, Menlo, monospace";
  for (let midi = MIDI_LOW; midi <= MIDI_HIGH; midi += 12) {
    const y = midiToY(midi, h);
    pitchCtx.beginPath();
    pitchCtx.moveTo(0, y);
    pitchCtx.lineTo(w, y);
    pitchCtx.stroke();
    const octaveNum = Math.floor(midi / 12) - 1;
    pitchCtx.fillText(`C${octaveNum}`, 4, y - 2);
  }

  // Onset markers
  pitchCtx.strokeStyle = "rgba(249, 117, 131, 0.5)";
  pitchCtx.lineWidth = 1.5;
  for (let i = 0; i < HISTORY_SIZE; i++) {
    const idx = (historyHead + i) % HISTORY_SIZE;
    if (onsetHistory[idx]) {
      const x = (i / HISTORY_SIZE) * w;
      pitchCtx.beginPath();
      pitchCtx.moveTo(x, 0);
      pitchCtx.lineTo(x, h);
      pitchCtx.stroke();
    }
  }

  // Pitch curve
  pitchCtx.strokeStyle = "#7ee787";
  pitchCtx.fillStyle = "#7ee787";
  pitchCtx.lineWidth = 1.6;
  let inLine = false;
  pitchCtx.beginPath();
  for (let i = 0; i < HISTORY_SIZE; i++) {
    const idx = (historyHead + i) % HISTORY_SIZE;
    const midi = pitchHistory[idx];
    const x = (i / HISTORY_SIZE) * w;
    if (midi == null || midi < MIDI_LOW || midi > MIDI_HIGH) {
      inLine = false;
      continue;
    }
    const y = midiToY(midi, h);
    if (!inLine) {
      pitchCtx.moveTo(x, y);
      inLine = true;
    } else {
      pitchCtx.lineTo(x, y);
    }
  }
  pitchCtx.stroke();
}

function midiToY(midi, h) {
  const span = MIDI_HIGH - MIDI_LOW;
  const norm = (midi - MIDI_LOW) / span;
  return h - norm * (h - 12) - 6;
}

// ---- Wire up ----
startBtn.addEventListener("click", start);
stopBtn.addEventListener("click", stop);

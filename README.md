# Vocal Coach Prototype

A browser-based **real-time pitch and onset detector** intended as the engine layer of a vocal coaching app. You sing into your microphone; the page shows your pitch curve (Hz, note name, cents), onset markers for the start of each sung note, and a measured end-to-end latency. Built as a self-contained prototype to explore the algorithmic and latency constraints of building feedback tools around the human voice.

> **Live demo:** [https://perc123.github.io/vocal-coach-prototype/](https://perc123.github.io/vocal-coach-prototype/)
>
> Works in Chrome, Edge, and Safari on desktop. Mobile browsers vary; iOS Safari requires a tap-to-start (the start button satisfies that).

---

## What it does

- **Microphone capture** via the Web Audio API (`getUserMedia`, `AudioContext`, `AnalyserNode` with FFT size 2048).
- **Real-time pitch detection** using YIN (via the `pitchy` library), mapped to a MIDI note number, note name (e.g. `G#4`), and cents deviation from equal temperament.
- **Real-time onset detection** using **spectral flux** with an adaptive threshold (moving mean + 1.8 σ) and a refractory period to avoid double-counting fast notes.
- **Pitch curve visualisation** — a rolling 5-second canvas showing pitch over time, with onsets marked as vertical lines.
- **Latency readout** — measured end-to-end from start of analysis to end of draw, exponentially smoothed.

---

## Why this exists

The role I am working on at the moment cares about the intersection of three things: real-time audio engineering, musical signal processing, and a UX that *feels musical*. Most engineering candidates have one of the three. As a Master of Music + B.Sc. Informatik graduate currently working in QA / Systems Engineering on audiovisual hardware, I sit at the intersection, and I wanted a small, honest piece of evidence that I can put audio DSP, real-time constraints, and musical judgement into a working product.

This prototype is the foundation of a fuller *sing-back* / *call-and-response* exercise loop. The next layer on top — comparing the user's pitch and onset stream against a target melody to produce kind, musically-meaningful feedback like *"you sang G3 instead of G♯3, -100 cents"* or *"+120 ms late on note 4"* — is the natural extension once this engine is solid.

---

## How it works

### Audio path

```
Microphone
   │
   ▼
getUserMedia { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
   │
   ▼
AudioContext → MediaStreamSource → AnalyserNode (FFT 2048, smoothing 0.0)
   │                                  │
   │                                  ▼
   │                       Frequency-domain magnitudes ──► Onset detector (spectral flux)
   ▼
Time-domain samples ──► Pitch detector (YIN via pitchy)
```

Echo cancellation, noise suppression, and AGC are **disabled** on the input stream. The browser defaults turn them on, which mangles low-amplitude content, breaks the spectrum the onset detector reads, and adds latency. Disabling them gives a faithful path for analysis, at the cost of needing the user to sing into a reasonably quiet environment.

### Pitch detection

YIN, via the `pitchy` library, on each 2048-sample frame of the time-domain buffer.

- A clarity-based reject filter: if `clarity < 0.85` the frame is treated as no-pitch and the readout shows `—`. This is what keeps random noise and consonants from registering as wild pitches.
- A pitch-range reject: out-of-range frequencies (< 50 Hz or > 2 kHz) are also dropped.
- MIDI conversion: `midi = 69 + 12 * log2(f / 440)`, rounded to the nearest semitone, with cents deviation reported separately.

The pitch range covers roughly the human voice plus a margin; the clarity threshold is the single most-tunable knob and the value lands well for clean singing into a built-in laptop microphone.

### Onset detection (spectral flux)

For each FFT frame, we compute the sum of *positive* differences in magnitude between this frame and the previous:

```
flux(t) = Σ max(0, |X(t, k)| − |X(t−1, k)|)   for k = 0…N/2
```

A new note onset causes a broadband spike in this quantity. The detector flags an onset when `flux > mean(history) + 1.8 · std(history) + ε`, where the history is the last ~1 second of flux values. After a detection, the detector enters a ~120 ms refractory period so a single onset can't fire repeatedly.

The adaptive threshold is what makes this work across ambient levels without manual tuning. The constants (1.8 σ, ε, refractory length) were picked by feel; a proper evaluation against an annotated dataset would tighten them further.

### Measured latency

End-to-end latency is measured per frame as the wall-clock time between the start of the analysis pass and the end of the draw, then exponentially smoothed (`α = 0.1`). On a 2021 MacBook Pro M1 with the built-in microphone, this lands around **TODO ms**.

> Latency note: this measures *processing* latency, not the full mic-to-ear loop. The audio system's own input buffering on top adds another ~10–25 ms depending on the device. A future iteration could measure round-trip latency via a loopback (play a click, hear the click, measure the gap), which is the relevant number for any rhythm- or timing-based feedback.

---

## Build and run

Requires Node.js 18+.

```bash
git clone git@github.com:perc123/vocal-coach-prototype.git
cd vocal-coach-prototype
npm install
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173/`). Click **Start microphone** and allow mic access when the browser asks. Sing, hum, or speak; the pitch curve and onset markers respond in real time.

To produce a static bundle (e.g. for GitHub Pages):

```bash
npm run build
```

The output lands in `dist/` and can be served from any static host.

---

## Stack

| Layer | Tech |
|---|---|
| Build | Vite |
| Language | Vanilla JS (ES modules) |
| Audio | Web Audio API — `getUserMedia`, `AudioContext`, `AnalyserNode` |
| Pitch detection | [`pitchy`](https://github.com/ianprime0509/pitchy) (YIN-style) |
| Onset detection | Custom — spectral flux with adaptive threshold |
| Visualisation | HTML5 Canvas, two-pass draw per frame |

No framework, no state library, no build-time JS pipeline beyond Vite. The whole thing is ~250 lines of application code plus the `pitchy` dependency.

---

## Scope and limitations

This is a single-evening prototype, not a product.

- **Monophonic only.** YIN does not handle polyphonic content; chords or overlapping voices will produce nonsense pitch values.
- **The 0.85 clarity threshold is a hand-picked constant.** A real product would tune it against a dataset of clean and noisy recordings.
- **The onset threshold is also hand-picked.** Spectral flux has known weaknesses on legato singing (no spectral discontinuity ⇒ no onset). A more robust system would combine spectral flux with an energy-based onset and/or a pitch-change onset.
- **No latency calibration loop.** The reported latency is processing latency only; mic input buffering and audio output round-trip would dominate any rhythm-game scoring.
- **Single-threaded.** Both pitch and onset run on the main thread inside `requestAnimationFrame`. For lower jitter, the next iteration would move them into an `AudioWorklet`.

---

## What "version 2" looks like

The natural next layer is a *sing-back* / *call-and-response* exercise mode:

1. Play a 5-note target melody at a target tempo.
2. Record the user's response with this engine running.
3. Align response notes to target notes (via the onsets).
4. Per-note feedback: pitch error in cents, timing error in ms, simple grading bands (*spot on / slightly flat / late / missed*).
5. A short verbal feedback string per note, designed to feel like a teacher rather than a metronome.

That sits naturally on top of this engine without redesigning the audio path.

---

## References

- [`pitchy`](https://github.com/ianprime0509/pitchy) — Ian Johnson. YIN-style pitch detector for JS.
- *A spectral flux algorithm for musical onset detection* — Dixon, *DAFx-06* (2006).
- *YIN, a fundamental frequency estimator for speech and music* — de Cheveigné & Kawahara, *JASA* 111(4), 2002.

---

## Author

**Fanis Gioles** — Berlin
[fanisgioles.com](https://www.fanisgioles.com) · [LinkedIn](https://linkedin.com/in/fanis-gioles) · fanis.gioles@gmail.com

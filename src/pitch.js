// Pitch detection using pitchy's YIN-style algorithm.
// Wraps the detector and exposes one call per audio block.

import { PitchDetector } from "pitchy";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function createPitchAnalyzer(bufferSize) {
  const detector = PitchDetector.forFloat32Array(bufferSize);
  const buffer = new Float32Array(bufferSize);
  return { detector, buffer };
}

/**
 * Run pitch detection on the current AnalyserNode buffer.
 * @returns {{ pitch: number, clarity: number, midi: number|null, noteName: string, octave: number, cents: number }}
 */
export function analyzePitch(analyser, pitchAnalyzer, sampleRate) {
  analyser.getFloatTimeDomainData(pitchAnalyzer.buffer);
  const [pitch, clarity] = pitchAnalyzer.detector.findPitch(pitchAnalyzer.buffer, sampleRate);

  if (clarity < 0.85 || pitch < 50 || pitch > 2000) {
    return { pitch, clarity, midi: null, noteName: "—", octave: 0, cents: 0 };
  }

  const midi = 69 + 12 * Math.log2(pitch / 440);
  const rounded = Math.round(midi);
  const cents = Math.round((midi - rounded) * 100);
  const noteName = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;

  return { pitch, clarity, midi: rounded, noteName, octave, cents };
}

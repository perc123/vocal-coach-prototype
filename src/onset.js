// Onset detection using spectral flux.
//
// For each FFT frame we compute the magnitude spectrum, then sum only the
// positive frame-to-frame differences. Spikes in that sum are onsets.
// We threshold against a moving mean + std so the detector adapts to ambient level.

export class OnsetDetector {
  constructor(fftBinCount) {
    this.fftBinCount = fftBinCount;
    this.prevMag = new Float32Array(fftBinCount);
    this.magnitudes = new Uint8Array(fftBinCount);

    // Moving statistics for adaptive threshold.
    this.windowSize = 43; // ~1 second at 43 fps
    this.fluxHistory = [];
    this.refractoryFrames = 0;
    this.refractoryLimit = 5; // ~120 ms at 43 fps
  }

  /**
   * Update the detector with the current AnalyserNode frequency-domain buffer.
   * Returns true on a detected onset.
   */
  update(analyser) {
    analyser.getByteFrequencyData(this.magnitudes);

    let flux = 0;
    for (let i = 0; i < this.fftBinCount; i++) {
      const m = this.magnitudes[i] / 255;
      const diff = m - this.prevMag[i];
      if (diff > 0) flux += diff;
      this.prevMag[i] = m;
    }
    flux /= this.fftBinCount;

    this.fluxHistory.push(flux);
    if (this.fluxHistory.length > this.windowSize) this.fluxHistory.shift();

    if (this.refractoryFrames > 0) {
      this.refractoryFrames--;
      return { flux, onset: false };
    }

    if (this.fluxHistory.length < this.windowSize) {
      return { flux, onset: false };
    }

    let mean = 0;
    for (const v of this.fluxHistory) mean += v;
    mean /= this.fluxHistory.length;

    let varSum = 0;
    for (const v of this.fluxHistory) varSum += (v - mean) * (v - mean);
    const std = Math.sqrt(varSum / this.fluxHistory.length);

    const threshold = mean + 1.8 * std + 0.003;
    const onset = flux > threshold;
    if (onset) this.refractoryFrames = this.refractoryLimit;

    return { flux, onset };
  }
}

// Reverb Remover's audio engine: a streaming STFT spectral gate that follows the
// room's decay envelope and subtracts it, so the voice stays and the tail goes.
// Runs in the page's AudioContext for the live A/B preview and in an
// OfflineAudioContext for the WAV/MP3 exports. Strength (0-100) arrives on the
// message port and takes effect on the next frame, so dragging the slider
// changes the sound immediately during playback.
//
// The graph this node sits in: media element / buffer source -> this node ->
// wet gain -> destination, with a delayed dry path beside it for A/B.
// Analysis window N=2048, hop 512, Hann on both sides, WOLA normalised by the
// 1.5 sum of squared Hann windows at hop N/4.

class ReverbFft {
  constructor(n) {
    this.n = n;
    this.levels = Math.log2(n) | 0;
    this.cos = new Float32Array(n / 2);
    this.sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    this.rev = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      let x = i, r = 0;
      for (let b = 0; b < this.levels; b++) { r = (r << 1) | (x & 1); x >>= 1; }
      this.rev[i] = r;
    }
  }
  // In-place complex FFT; re/im are Float32Array length n.
  transform(re, im) {
    const n = this.n, rev = this.rev, cos = this.cos, sin = this.sin;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tre = re[l] * cos[k] + im[l] * sin[k];
          const tim = -re[l] * sin[k] + im[l] * cos[k];
          re[l] = re[j] - tre; im[l] = im[j] - tim;
          re[j] += tre; im[j] += tim;
        }
      }
    }
  }
  inverse(re, im) {
    // Conj-swap trick: run the forward FFT with the buffers swapped, then swap
    // the halves back and scale. After transform(im, re) the real part of the
    // IDFT sits in the "im" argument and the imaginary part in "re".
    this.transform(im, re);
    const n = this.n, scale = 1 / n;
    for (let i = 0; i < n; i++) {
      const t = re[i];
      re[i] = im[i] * scale;
      im[i] = t * scale;
    }
  }
}

class DereverbProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.N = 2048;
    this.hop = 512;
    this.fft = new ReverbFft(this.N);
    this.win = new Float32Array(this.N);
    for (let i = 0; i < this.N; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.N);
    this.norm = 1 / 1.5; // sum of squared Hann at hop N/4
    this.bins = this.N / 2 + 1;
    this.cut = 0.5;
    this.decay = this.envelopeDecay(this.cut);
    this.rePos = 0; // write cursor in the input ring
    this.inBuf = [new Float32Array(this.N)]; // mono accumulation (channels mixed to mid)
    this.filled = 0;
    this.outBuf = new Float32Array(this.N); // overlap-add output ring
    this.outRead = 0;
    this.env = new Float32Array(this.bins);
    this.frameRe = new Float32Array(this.N);
    this.frameIm = new Float32Array(this.N);
    this.wetSide = 0; // spectra of extra channels are folded in, not processed twice
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d && typeof d.strength === "number") {
        this.cut = Math.min(1, Math.max(0, d.strength / 100));
        this.decay = this.envelopeDecay(this.cut);
      }
    };
  }
  envelopeDecay(cut) {
    // Room decay time constant shortens as strength rises: at 50 the tail is
    // tracked with a ~175 ms envelope, at 100 with ~100 ms.
    const tau = Math.max(0.04, 0.25 - 0.15 * cut);
    return Math.exp(-this.hop / (sampleRate * tau));
  }
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1] || output[0];
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : null;

    for (let s = 0; s < outL.length; s++) {
      // Mix incoming stereo to mid for analysis; de-reverbed mid is written back
      // to both output channels (spoken audio carries no useful stereo image).
      const dry = inL ? (inR ? 0.5 * (inL[s] + inR[s]) : inL[s]) : 0;
      this.inBuf[0][this.rePos] = dry;
      this.rePos = (this.rePos + 1) % this.N;
      if (this.filled < this.N) this.filled++;
      if (this.filled === this.N && this.rePos === 0 || (this.filled === this.N && this.rePos % this.hop === 0)) {
        this.processFrame();
      }
      // Emit one output sample from the overlap-add ring (with output latency
      // the ring lags the input by N-hop samples; skip the silent head).
      outL[s] = this.outBuf[this.outRead] * this.norm;
      if (outR !== outL) outR[s] = outL[s];
      this.outBuf[this.outRead] = 0;
      this.outRead = (this.outRead + 1) % this.N;
    }
    return true;
  }
  processFrame() {
    const { N, hop, win, fft, env, frameRe, frameIm, bins, cut, decay } = this;
    // Gather the current window (ring order).
    const start = (this.rePos - N + this.N) % this.N;
    for (let i = 0; i < N; i++) {
      const x = this.inBuf[0][(start + i) % this.N];
      frameRe[i] = x * win[i];
      frameIm[i] = 0;
    }
    fft.transform(frameRe, frameIm);
    for (let k = 0; k <= N / 2; k++) {
      const re = frameRe[k], im = frameIm[k];
      const mag = Math.sqrt(re * re + im * im);
      const tracked = env[k] * decay;
      env[k] = tracked > mag * 0.4 ? tracked : mag * 0.4;
      const floor = 0.05 * mag;
      let nm = mag - cut * env[k];
      if (nm < floor) nm = floor;
      const sc = mag > 1e-10 ? nm / mag : 1;
      frameRe[k] = re * sc;
      frameIm[k] = im * sc;
      if (k > 0 && k < N / 2) {
        frameRe[N - k] = re * sc;
        frameIm[N - k] = -im * sc;
      }
    }
    fft.inverse(frameRe, frameIm);
    // Overlap-add the synthesis window back into the output ring at the frame's
    // own position (the ring trails the input by N-hop samples).
    const wStart = (this.outRead - hop + this.N) % this.N;
    for (let i = 0; i < N; i++) {
      const idx = (wStart + i) % this.N;
      this.outBuf[idx] += frameRe[i] * win[i];
    }
  }
}
registerProcessor("dereverb-processor", DereverbProcessor);

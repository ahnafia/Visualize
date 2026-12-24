/* Turns microphone audio into 80 ms chunks of 16 kHz, 16-bit mono. */
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Int16Array(1280); this.n = 0; this.pos = 0; this.prev = 0; this.peak = 0; }
  process(inputs) {
    const x = inputs[0] && inputs[0][0]; if (!x) return true; const step = sampleRate / 16000;
    /* linear interpolation; the context is asked for 16 kHz, so step is 1 on browsers that honour it */
    while (this.pos < x.length) { const i = Math.floor(this.pos), f = this.pos - i; const a = i > 0 ? x[i - 1] : this.prev, b = x[i]; const v = step === 1 ? b : a + (b - a) * f; this.peak = Math.max(this.peak, Math.abs(v)); this.out[this.n++] = Math.max(-32768, Math.min(32767, v * 32767)); if (this.n === 1280) { const c = this.out.slice(); this.port.postMessage({ pcm: c, peak: this.peak }, [c.buffer]); this.n = 0; this.peak = 0; } this.pos += step; }
    this.pos -= x.length; this.prev = x[x.length - 1]; return true;
  }
}
registerProcessor('mic', Mic);

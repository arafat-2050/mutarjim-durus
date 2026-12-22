// Hands raw microphone samples to the page
registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(2048); this.k = 0; }
  process([input]) {
    const c = input[0];
    if (c) for (let i = 0; i < c.length; i++) { this.b[this.k++] = c[i]; if (this.k === 2048) { this.port.postMessage(this.b.slice()); this.k = 0; } }
    return true;
  }
});

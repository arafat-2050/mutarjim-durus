// Two ways to hear the speaker: clips for the server, or the browser's own recognition.
export const RATE = 16000;
export function toWav(x) {
  const b = new ArrayBuffer(44 + x.length * 2), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return b;
}
// Cuts the stream at pauses: a clip ends after 0.6 s of quiet once it is 3 s long, or at 14 s.
export class Cutter {
  constructor(rate, onClip, min = 3, quiet = .6) { this.min = min; this.hush = quiet; this.ratio = rate / RATE; this.onClip = onClip; this.floor = .004; this.pos = 0; this.tail = new Float32Array(0); this.reset(); }
  reset() { this.parts = []; this.len = 0; this.voiced = 0; this.quiet = 0; }
  push(raw) {
    const s = new Float32Array(this.tail.length + raw.length); s.set(this.tail); s.set(raw, this.tail.length);
    const out = []; let p = this.pos;
    for (; p + this.ratio <= s.length; p += this.ratio) { let a = Math.floor(p), z = Math.max(a + 1, Math.floor(p + this.ratio)), t = 0; for (let i = a; i < z; i++) t += s[i]; out.push(t / (z - a)); }
    const cut = Math.floor(p); this.tail = s.slice(cut); this.pos = p - cut;
    const x = Float32Array.from(out); let e = 0; for (const q of x) e += q * q; const rms = Math.sqrt(e / (x.length || 1));
    this.floor = rms < this.floor ? this.floor * .8 + rms * .2 : Math.min(.02, this.floor * 1.002);
    const talk = rms > Math.max(.006, this.floor * 2.5), sec = x.length / RATE;
    this.parts.push(x); this.len += sec; if (talk) { this.voiced += sec; this.quiet = 0; } else this.quiet += sec;
    if (!this.voiced && this.len > .5) { while (this.parts.length > 3) this.len -= this.parts.shift().length / RATE; }
    else if ((this.len > this.min && this.quiet > this.hush) || this.len > 14) this.flush();
    return rms;
  }
  flush() {
    if (this.voiced > .35) { const n = this.parts.reduce((a, b) => a + b.length, 0), x = new Float32Array(n); let o = 0; for (const p of this.parts) { x.set(p, o); o += p.length; } this.onClip(toWav(x)); }
    this.reset();
  }
}
export async function serverMic({ onClip, onLevel, onEnd, min, quiet, muted = () => false }) {
  const AC = self.AudioContext || self.webkitAudioContext, ctx = new AC();
  ctx.resume();                                        // inside the tap, as iPhone requires
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { ctx.close(); throw e; }
  await ctx.audioWorklet.addModule('/mic.js');
  const cut = new Cutter(ctx.sampleRate, onClip, min, quiet), src = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 1 });
  node.port.onmessage = e => { if (muted()) { cut.reset(); onLevel(0); } else onLevel(cut.push(e.data)); };
  src.connect(node); node.connect(ctx.destination);
  let done = false;
  const stop = why => { if (done) return; done = true; node.port.onmessage = null; cut.flush(); stream.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {}); onEnd(why); };
  stream.getTracks()[0].onended = () => stop('lost');
  ctx.onstatechange = () => { if (!done && ctx.state !== 'running') ctx.resume().catch(() => {}); };
  return { stop: () => stop() };
}
export const hasBrowser = () => !!(self.SpeechRecognition || self.webkitSpeechRecognition);
export function browserMic({ lang, onText, onPartial, onEnd }) {
  const R = self.SpeechRecognition || self.webkitSpeechRecognition, android = /Android/i.test(navigator.userAgent);
  let r, live = true, fails = 0;
  const go = () => {
    r = new R(); r.lang = lang; r.interimResults = true; r.continuous = !android;   // Android repeats itself in continuous mode
    const sent = new Set();
    r.onresult = e => { fails = 0; let p = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) { if (!sent.has(i)) { sent.add(i); onText(x[0].transcript); } } else p += x[0].transcript; } onPartial(p); };
    r.onerror = e => { if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(e.error)) { live = false; onEnd(e.error); } else if (e.error !== 'no-speech') fails++; };
    r.onend = () => { if (!live) return; if (fails > 5) { live = false; onEnd('lost'); } else setTimeout(() => live && go(), 150); };
    r.start();
  };
  go();
  return { stop() { live = false; r.stop(); onEnd(); } };
}

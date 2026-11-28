// Browser voice layer: speech recognition (Web Speech API, hi-IN / en-IN),
// a raw level meter for noise / whisper detection, and spoken replies.
// No API key is needed; Chrome and Edge support this on https or localhost.

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

export const voiceSupport = {
  recognition: Boolean(SR),
  secure: window.isSecureContext,
  tts: 'speechSynthesis' in window,
};

// Thresholds on raw (unprocessed) microphone RMS, 0..1.
const WHISPER_PEAK = 0.045;
const NOISY_FLOOR = 0.035;

export class VoiceInput {
  constructor({ onInterim, onFinal, onLevel, onState, onError }) {
    Object.assign(this, { onInterim, onFinal, onLevel, onState, onError });
    this.active = false;
  }

  async start(lang, { kitchen = false } = {}) {
    if (!SR) {
      this.onError?.('unsupported');
      return;
    }
    if (this.active) return;
    this.active = true;
    this.generation = (this.generation ?? 0) + 1;
    this.finals = [];
    this.levels = [];
    this.silenceTimer = null;
    this.kitchen = kitchen;

    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 5;
    rec.onresult = (e) => this.handleResult(e);
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      this.onError?.(e.error);
    };
    rec.onend = () => this.finish();
    this.rec = rec;
    this.startMeter();
    try {
      rec.start();
      this.onState?.('listening');
      if (kitchen) this.armSilence(6000);
    } catch (err) {
      this.active = false;
      this.onError?.(String(err?.message ?? err));
    }
  }

  stop() {
    if (!this.active) return;
    try {
      this.rec?.stop();
    } catch {
      this.finish();
    }
  }

  armSilence(ms) {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => this.stop(), ms);
  }

  handleResult(e) {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) {
        const alts = [];
        for (let k = 0; k < r.length; k++) alts.push({ transcript: r[k].transcript.trim(), confidence: r[k].confidence });
        this.finals.push(alts);
      } else {
        interim += r[0].transcript;
      }
    }
    const said = this.finals.map((a) => a[0].transcript).join(' ');
    this.onInterim?.(said, interim);
    if (this.kitchen) this.armSilence(1500); // kitchen mode: stop after 1.5 s of silence
  }

  finish() {
    if (!this.active) return;
    this.active = false;
    clearTimeout(this.silenceTimer);
    const signal = this.stopMeter();
    this.onState?.('idle');
    if (!this.finals.length) {
      this.onFinal?.(null, signal);
      return;
    }
    const top = this.finals.map((a) => a[0].transcript).join(' ').trim();
    // Some browsers report 0 when they have no confidence score. Treat that as uncertain (0.7):
    // the entry is still read back, but it needs a tap and numbers are never auto-filled.
    const confs = this.finals.map((a) => a[0].confidence);
    const known = confs.filter((c) => c > 0);
    const avg = known.length ? known.reduce((x, y) => x + y, 0) / known.length : 0.7;
    const confidence = known.length === confs.length ? avg : Math.min(avg, 0.7);
    // n-best for the whole utterance: swap in each alternative of the longest segment.
    const longest = this.finals.reduce((best, a, i) => (a[0].transcript.length > this.finals[best][0].transcript.length ? i : best), 0);
    const alternatives = this.finals[longest].map((alt) =>
      ({ transcript: this.finals.map((a, i) => (i === longest ? alt.transcript : a[0].transcript)).join(' ').trim(), confidence: alt.confidence }),
    );
    this.onFinal?.({ transcript: top, confidence, alternatives }, signal);
  }

  async startMeter() {
    if (!navigator.mediaDevices?.getUserMedia) return;
    const generation = this.generation;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (!this.active || generation !== this.generation) {
        stream.getTracks().forEach((t) => t.stop()); // permission arrived after release
        return;
      }
      this.stream = stream;
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(this.stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      this.audio = { ctx, analyser };
      const tick = () => {
        if (!this.audio) return;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        this.levels.push(rms);
        this.onLevel?.(Math.min(1, rms * 6));
        this.raf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Meter is optional; recognition still works without it.
    }
  }

  stopMeter() {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.audio?.ctx.close().catch(() => {});
    this.audio = null;
    this.onLevel?.(0);
    const lv = (this.levels ?? []).slice().sort((a, b) => a - b);
    if (lv.length < 8) return { whisper: false, noisy: false };
    const floor = lv[Math.floor(lv.length * 0.2)];
    const peak = lv[Math.floor(lv.length * 0.95)];
    return {
      whisper: peak > floor * 1.6 && peak < WHISPER_PEAK,
      noisy: floor > NOISY_FLOOR || peak < floor * 2.2,
      floor: Number(floor.toFixed(4)),
      peak: Number(peak.toFixed(4)),
    };
  }
}

let voices = [];
if (voiceSupport.tts) {
  const load = () => (voices = speechSynthesis.getVoices());
  load();
  speechSynthesis.onvoiceschanged = load;
}

export function speak(text, lang) {
  if (!voiceSupport.tts || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const voice = voices.find((v) => v.lang === lang && /google/i.test(v.name)) ?? voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.startsWith(lang.slice(0, 2)));
  if (voice) u.voice = voice;
  u.rate = lang === 'hi-IN' ? 1.0 : 1.02;
  speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (voiceSupport.tts) speechSynthesis.cancel();
}

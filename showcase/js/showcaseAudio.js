/**
 * Procedural Web Audio Foley & Sound Design Engine for Glassiphy Showcase Studio.
 * 100% synthesized in code — zero external audio files.
 * Every component has its own tactile acoustic signature (crystal ticks, ceramic detents,
 * velocity-matched glass friction sweep, dual-body toggle click, liquid bubble morph,
 * ethereal aurora pad, and resolved Cmaj9 end chord).
 *
 * Also exposes `getRecordAudioTrack()` so MediaRecorder embeds the synced SFX right
 * into the downloaded video file.
 */

export class ShowcaseAudio {
  constructor() {
    this.ctx = null;
    this.input = null;
    this.master = null;
    this.recordDest = null;
    this.muted = false;
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;

    const ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -13;
    comp.knee.value = 16;
    comp.ratio.value = 4.2;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.78;

    const recordDest = ctx.createMediaStreamDestination();

    comp.connect(master);
    master.connect(ctx.destination);
    master.connect(recordDest);

    this.ctx = ctx;
    this.input = comp;
    this.master = master;
    this.recordDest = recordDest;
    return ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.78, this.ctx.currentTime, 0.02);
    }
  }

  getRecordAudioTrack() {
    this.ensureContext();
    return this.recordDest?.stream?.getAudioTracks()?.[0] || null;
  }

  _noiseBuffer(ctx, duration = 0.6) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Distinct scene cut transitions: 'clean' | 'flash' | 'whip' | 'dip'
  playTransition(style = 'clean') {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    if (style === 'whip') {
      // Fast tight bass-air whip snap
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer(ctx, 0.24);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.6;
      filter.frequency.setValueAtTime(2400, t);
      filter.frequency.exponentialRampToValueAtTime(380, t + 0.2);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.24, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(140, t);
      sub.frequency.exponentialRampToValueAtTime(52, t + 0.16);
      const sGain = ctx.createGain();
      sGain.gain.setValueAtTime(0.0001, t);
      sGain.gain.linearRampToValueAtTime(0.20, t + 0.01);
      sGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);

      src.connect(filter).connect(gain).connect(this.input);
      sub.connect(sGain).connect(this.input);
      src.start(t);
      sub.start(t);
      src.stop(t + 0.24);
      sub.stop(t + 0.20);
      return;
    }

    const bright = style === 'flash';
    const dur = style === 'dip' ? 0.55 : 0.36;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(ctx, dur);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = bright ? 2.8 : 1.7;
    filter.frequency.setValueAtTime(bright ? 1100 : 380, t);
    filter.frequency.exponentialRampToValueAtTime(bright ? 3400 : 1200, t + dur * 0.42);
    filter.frequency.exponentialRampToValueAtTime(bright ? 800 : 280, t + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(bright ? 0.14 : 0.16, t + dur * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filter).connect(gain).connect(this.input);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // TabBar: tuned pentatonic crystal glass ticks following the roll
  playTabTick(step = 0) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const freqs = [1046.5, 1318.5, 1568.0, 1318.5, 1046.5]; // C6 E6 G6 E6 C6
    const freq = freqs[step % freqs.length];

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.06, t);
    osc.frequency.exponentialRampToValueAtTime(freq, t + 0.028);

    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2.0, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.0001, t);
    oGain.gain.linearRampToValueAtTime(0.028, t + 0.002);
    oGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

    osc.connect(gain).connect(this.input);
    overtone.connect(oGain).connect(this.input);
    osc.start(t);
    overtone.start(t);
    osc.stop(t + 0.18);
    overtone.stop(t + 0.11);
  }

  // SegmentedControl: crisp ceramic-glass detent snap
  playSegmentSnap(index = 0) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const base = 920 + (index % 3) * 140;

    const click = ctx.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(base * 1.5, t);
    click.frequency.exponentialRampToValueAtTime(base * 0.65, t + 0.022);

    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, t);
    cGain.gain.linearRampToValueAtTime(0.15, t + 0.002);
    cGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(ctx, 0.03);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.05, t);
    nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);

    click.connect(cGain).connect(this.input);
    src.connect(hp).connect(nGain).connect(this.input);
    click.start(t);
    src.start(t);
    click.stop(t + 0.06);
    src.stop(t + 0.03);
  }

  // Subtle resonant glass lift / settle
  playLift(up = true) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(up ? 280 : 560, t);
    osc.frequency.exponentialRampToValueAtTime(up ? 620 : 250, t + 0.1);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.085, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

    osc.connect(gain).connect(this.input);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  // Buttons: double-transient tactile press + rim ping
  playButtonPress() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(220, t);
    sub.frequency.exponentialRampToValueAtTime(78, t + 0.075);
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, t);
    bGain.gain.linearRampToValueAtTime(0.24, t + 0.004);
    bGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

    const ping = ctx.createOscillator();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(1320, t);
    ping.frequency.exponentialRampToValueAtTime(880, t + 0.045);
    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0.0001, t);
    pGain.gain.linearRampToValueAtTime(0.08, t + 0.003);
    pGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

    sub.connect(bGain).connect(this.input);
    ping.connect(pGain).connect(this.input);
    sub.start(t);
    ping.start(t);
    sub.stop(t + 0.13);
    ping.stop(t + 0.10);
  }

  // Subtle glassy shimmer pulse while spinner rotates
  playSpinnerPulse() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, t);
    osc.frequency.exponentialRampToValueAtTime(1108.73, t + 0.28);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.032, t + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);

    osc.connect(gain).connect(this.input);
    osc.start(t);
    osc.stop(t + 0.36);
  }

  // Buttons: sparkling G5 -> D6 crystalline completion chime
  playButtonDone() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    [783.99, 1174.66, 1567.98].forEach((freq, i) => {
      const st = t + i * 0.062;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, st);

      const gain = ctx.createGain();
      const peak = i === 2 ? 0.045 : 0.085;
      gain.gain.setValueAtTime(0.0001, st);
      gain.gain.linearRampToValueAtTime(peak, st + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, st + 0.42);

      osc.connect(gain).connect(this.input);
      osc.start(st);
      osc.stop(st + 0.45);
    });
  }

  // Slider: velocity-matched glass friction sweep (direction 'up' or 'down')
  playSliderSweep(dir = 'up', duration = 0.85) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(ctx, duration);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.8;
    if (dir === 'up') {
      filter.frequency.setValueAtTime(750, t);
      filter.frequency.exponentialRampToValueAtTime(2900, t + duration * 0.72);
      filter.frequency.exponentialRampToValueAtTime(2100, t + duration);
    } else {
      filter.frequency.setValueAtTime(2600, t);
      filter.frequency.exponentialRampToValueAtTime(920, t + duration * 0.82);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.072, t + duration * 0.2);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    // Whisper tonal harmonic tracking the slide
    const tone = ctx.createOscillator();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(dir === 'up' ? 420 : 780, t);
    tone.frequency.exponentialRampToValueAtTime(dir === 'up' ? 880 : 480, t + duration * 0.85);
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.0001, t);
    tGain.gain.linearRampToValueAtTime(0.024, t + duration * 0.22);
    tGain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter).connect(gain).connect(this.input);
    tone.connect(tGain).connect(this.input);
    src.start(t);
    tone.start(t);
    src.stop(t + duration + 0.02);
    tone.stop(t + duration + 0.02);
  }

  // Switch: authentic dual-body tactile toggle click/thock
  playSwitchClick(on = true) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(on ? 540 : 380, t);
    body.frequency.exponentialRampToValueAtTime(on ? 190 : 125, t + 0.048);
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, t);
    bGain.gain.linearRampToValueAtTime(0.2, t + 0.002);
    bGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);

    const snap = ctx.createOscillator();
    snap.type = 'sine';
    snap.frequency.setValueAtTime(on ? 1860 : 1280, t);
    snap.frequency.exponentialRampToValueAtTime(on ? 1040 : 680, t + 0.026);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, t);
    sGain.gain.linearRampToValueAtTime(0.095, t + 0.002);
    sGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);

    body.connect(bGain).connect(this.input);
    snap.connect(sGain).connect(this.input);
    body.start(t);
    snap.start(t);
    body.stop(t + 0.085);
    snap.stop(t + 0.045);
  }

  // Menu: silky liquid bubble-pop morph
  playMenuMorph(open = true) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    if (open) {
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.exponentialRampToValueAtTime(660, t + 0.13);
      osc.frequency.exponentialRampToValueAtTime(510, t + 0.25);
    } else {
      osc.frequency.setValueAtTime(540, t);
      osc.frequency.exponentialRampToValueAtTime(200, t + 0.17);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.15, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + (open ? 0.30 : 0.21));

    // Tiny droplet overtone on open
    if (open) {
      const drop = ctx.createOscillator();
      drop.type = 'sine';
      drop.frequency.setValueAtTime(880, t + 0.08);
      drop.frequency.exponentialRampToValueAtTime(1320, t + 0.16);
      const dGain = ctx.createGain();
      dGain.gain.setValueAtTime(0.0001, t + 0.08);
      dGain.gain.linearRampToValueAtTime(0.045, t + 0.095);
      dGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      drop.connect(dGain).connect(this.input);
      drop.start(t + 0.08);
      drop.stop(t + 0.26);
    }

    osc.connect(gain).connect(this.input);
    osc.start(t);
    osc.stop(t + 0.33);
  }

  // Siri: ethereal layered aurora glass pad
  playAuroraSwell() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [293.66, 440.0, 659.25, 739.99]; // D4 A4 E5 F#5

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq * 0.996, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + 0.65);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.042 / (1 + i * 0.2), t + 0.55 + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);

      osc.connect(gain).connect(this.input);
      osc.start(t);
      osc.stop(t + 2.0);
    });
  }

  // Outro: warm resolved Cmaj9 glass bell chord ringing cleanly to silence
  playOutroChord() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [261.63, 329.63, 392.0, 493.88, 587.33]; // Cmaj9

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const gain = ctx.createGain();
      const peak = 0.052 / (1 + i * 0.14);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.18 + i * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);

      osc.connect(gain).connect(this.input);
      osc.start(t);
      osc.stop(t + 1.65);
    });
  }
}

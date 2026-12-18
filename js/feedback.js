/**
 * אפקטי קול סינתטיים קלים (Web Audio API, עובד 100% אופליין בלי קבצי MP3) + רטט עדין.
 */
class FeedbackManager {
  constructor() {
    this.muted = false;
    this.ctx = null;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  _ensureContext() {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _tone({ freq = 440, endFreq = null, duration = 0.08, type = 'sine', gain = 0.08, delay = 0 }) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gain, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // ignore audio errors
    }
  }

  vibrate(pattern) {
    if (this.muted) return;
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch {
      // ignore
    }
  }

  tap() {
    this._tone({ freq: 520, endFreq: 420, duration: 0.045, type: 'triangle', gain: 0.05 });
    this.vibrate(10);
  }

  reveal() {
    this._tone({ freq: 330, endFreq: 540, duration: 0.14, type: 'sine', gain: 0.07 });
    this._tone({ freq: 660, duration: 0.12, type: 'triangle', gain: 0.045, delay: 0.06 });
    this.vibrate(18);
  }

  hide() {
    this._tone({ freq: 420, endFreq: 250, duration: 0.09, type: 'sine', gain: 0.05 });
  }

  nextPlayer() {
    this._tone({ freq: 440, duration: 0.07, type: 'sine', gain: 0.06 });
    this._tone({ freq: 587, duration: 0.1, type: 'sine', gain: 0.06, delay: 0.06 });
    this.vibrate(14);
  }

  tick() {
    this._tone({ freq: 880, duration: 0.035, type: 'sine', gain: 0.03 });
  }

  timerDone() {
    this._tone({ freq: 587, duration: 0.16, type: 'triangle', gain: 0.09, delay: 0 });
    this._tone({ freq: 587, duration: 0.16, type: 'triangle', gain: 0.09, delay: 0.22 });
    this._tone({ freq: 880, duration: 0.34, type: 'sine', gain: 0.1, delay: 0.44 });
    this.vibrate([90, 60, 90, 60, 160]);
  }

  dramatic(isImpostor) {
    if (isImpostor) {
      this._tone({ freq: 260, endFreq: 520, duration: 0.22, type: 'sawtooth', gain: 0.05 });
      this._tone({ freq: 659, duration: 0.28, type: 'triangle', gain: 0.08, delay: 0.16 });
      this.vibrate([30, 40, 70]);
    } else {
      this._tone({ freq: 320, endFreq: 190, duration: 0.28, type: 'triangle', gain: 0.07 });
      this._tone({ freq: 180, endFreq: 130, duration: 0.28, type: 'sine', gain: 0.07, delay: 0.16 });
      this.vibrate([60, 40, 60]);
    }
  }

  winCivilians() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => {
      this._tone({ freq: n, duration: 0.16, type: 'triangle', gain: 0.075, delay: i * 0.09 });
    });
    this.vibrate([25, 35, 25, 35, 90]);
  }

  winImpostor() {
    const notes = [392, 370, 349, 294];
    notes.forEach((n, i) => {
      this._tone({ freq: n, duration: 0.2, type: 'sawtooth', gain: 0.045, delay: i * 0.11 });
    });
    this.vibrate([60, 40, 110]);
  }

  error() {
    this._tone({ freq: 220, endFreq: 170, duration: 0.14, type: 'sawtooth', gain: 0.05 });
    this.vibrate([40, 30, 40]);
  }

  bombTick(urgency = 0) {
    const freq = 620 + Math.round(urgency * 420);
    this._tone({ freq, endFreq: freq * 0.72, duration: 0.045, type: 'square', gain: 0.045 });
    if (urgency > 0.65) this.vibrate(14);
  }

  bombPass() {
    this._tone({ freq: 440, endFreq: 760, duration: 0.08, type: 'triangle', gain: 0.07 });
    this.vibrate(22);
  }

  bidTick() {
    this._tone({ freq: 680, endFreq: 860, duration: 0.05, type: 'triangle', gain: 0.06 });
    this.vibrate(12);
  }

  gavelSold() {
    // פטיש מכירה פומבית + צליל קופה רושמת
    this._tone({ freq: 190, endFreq: 95, duration: 0.11, type: 'sawtooth', gain: 0.09, delay: 0 });
    this._tone({ freq: 880, duration: 0.12, type: 'triangle', gain: 0.08, delay: 0.1 });
    this._tone({ freq: 1318, duration: 0.24, type: 'sine', gain: 0.09, delay: 0.19 });
    this.vibrate([35, 35, 70]);
  }

  bombExplode() {
    const ctx = this._ensureContext();
    this.vibrate([220, 60, 260, 60, 340]);
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      // Sub-bass boom
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.65);
      oscGain.gain.setValueAtTime(0.22, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
      osc.connect(oscGain);
      oscGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.72);

      // Noise burst
      const bufferSize = Math.floor(ctx.sampleRate * 0.55);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i += 1) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(140, now + 0.52);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.24, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noise.start(now);
    } catch {
      // ignore
    }
  }
}

export const feedback = new FeedbackManager();

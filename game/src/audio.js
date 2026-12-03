// All sound is synthesised with WebAudio: no audio files, no network. An
// engine hum (two detuned oscillators through a low-pass filter, pitched by
// speed), a short beep for the lights, a rising chirp for the green, a skid
// hiss while the car slides, and a little fanfare when the race is won.
// Nothing is created until the first user gesture, as browsers require.
export function createAudio() {
  let context = null;
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineGain = null;
  let engineFilter = null;
  let skidSource = null;
  let skidGain = null;
  let muted = false;

  function ensure() {
    if (context) return true;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      context = new AudioContext();
    } catch {
      return false;
    }
    // Engine: sawtooth pair into a low-pass, kept quiet under everything.
    engineOsc1 = context.createOscillator();
    engineOsc1.type = 'sawtooth';
    engineOsc2 = context.createOscillator();
    engineOsc2.type = 'square';
    engineFilter = context.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 900;
    engineGain = context.createGain();
    engineGain.gain.value = 0;
    engineOsc1.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(context.destination);
    engineOsc1.start();
    engineOsc2.start();
    // Skid: looped noise through a band-pass, silent until a slide.
    const length = context.sampleRate * 1;
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    skidSource = context.createBufferSource();
    skidSource.buffer = buffer;
    skidSource.loop = true;
    const skidFilter = context.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 1100;
    skidGain = context.createGain();
    skidGain.gain.value = 0;
    skidSource.connect(skidFilter);
    skidFilter.connect(skidGain);
    skidGain.connect(context.destination);
    skidSource.start();
    return true;
  }

  /** Call from a user gesture (or any frame); unlocks audio once allowed. */
  function unlock() {
    if (ensure() && context.state === 'suspended') void context.resume();
  }

  function tone(frequency, duration, type, volume, when = 0) {
    if (!context || muted) return;
    const t0 = context.currentTime + when;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, t0);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain);
    gain.connect(context.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  }

  return {
    unlock,
    /** Engine pitch follows speed; call every frame while racing. */
    engine(speedRatio, racing) {
      if (!context || muted) return;
      const target = racing ? 0.045 + speedRatio * 0.05 : 0;
      engineGain.gain.setTargetAtTime(target, context.currentTime, 0.08);
      const freq = 55 + speedRatio * 165;
      engineOsc1.frequency.setTargetAtTime(freq, context.currentTime, 0.06);
      engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 3, context.currentTime, 0.06);
      engineFilter.frequency.setTargetAtTime(500 + speedRatio * 1400, context.currentTime, 0.1);
    },
    /** Skid hiss while sliding; `amount` is 0..1. */
    skid(amount) {
      if (!context || muted) return;
      skidGain.gain.setTargetAtTime(amount * 0.06, context.currentTime, 0.05);
    },
    /** One countdown light. */
    beep() {
      tone(440, 0.16, 'sine', 0.22);
    },
    /** The green light: a rising chirp. */
    go() {
      tone(660, 0.12, 'sine', 0.22);
      tone(880, 0.3, 'sine', 0.22, 0.1);
    },
    /** A lap completed: two-note chime. */
    lap() {
      tone(523, 0.12, 'triangle', 0.18);
      tone(784, 0.22, 'triangle', 0.18, 0.1);
    },
    /** The win fanfare: four rising notes. */
    fanfare() {
      [523, 659, 784, 1047].forEach((freq, i) => tone(freq, 0.28, 'triangle', 0.2, i * 0.12));
    },
    /** A soft thud when the car kisses the wall. */
    thud() {
      tone(90, 0.18, 'sine', 0.3);
    },
    toggleMute() {
      muted = !muted;
      if (context) {
        engineGain.gain.value = 0;
        skidGain.gain.value = 0;
      }
      return muted;
    },
    get muted() {
      return muted;
    },
  };
}

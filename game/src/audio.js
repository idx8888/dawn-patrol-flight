// audio.js — every sound is synthesised: a puttering engine, wind over
// the wings, ring chimes, crate thuds and the sad crunch of a bad arrival.
// No audio files, nothing fetched. M toggles mute.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineGain = null;
  let windGain = null;
  let muted = false;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 55;
    const engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 27.5;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(filter);
    engineOsc2.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(master);
    engineOsc.start();
    engineOsc2.start();
    engineOsc.detune.value = 4;

    // Wind: looped filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.2;
    }
    const wind = ctx.createBufferSource();
    wind.buffer = buffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 640;
    windFilter.Q.value = 0.6;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    wind.start();
    return true;
  }

  function tone(freq, dur, type = 'sine', gain = 0.16, slideTo = null, delay = 0) {
    if (!ensure()) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noiseBurst(dur, gain, freq) {
    if (!ensure()) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start();
  }

  return {
    unlock() { ensure(); },
    // Continuous engine + wind, called every frame while flying.
    update(throttle, speed, engineOn) {
      if (!ctx) return;
      const rpm = engineOn ? 52 + throttle * 88 : 0;
      engineOsc.frequency.setTargetAtTime(Math.max(rpm, 1), ctx.currentTime, 0.08);
      engineGain.gain.setTargetAtTime(engineOn ? 0.028 + throttle * 0.05 : 0, ctx.currentTime, 0.1);
      windGain.gain.setTargetAtTime(Math.min(0.11, speed * 0.0016), ctx.currentTime, 0.15);
    },
    silence() {
      if (!ctx) return;
      engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
      windGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    },
    ring() { tone(880, 0.32, 'sine', 0.18); tone(1318, 0.42, 'sine', 0.14, null, 0.07); },
    ringMiss() { tone(220, 0.25, 'triangle', 0.12, 165); },
    drop() { tone(620, 0.5, 'sine', 0.1, 240); },
    thud() { noiseBurst(0.22, 0.3, 320); tone(74, 0.25, 'sine', 0.22, 48); },
    touchdown() { noiseBurst(0.16, 0.16, 700); tone(120, 0.18, 'triangle', 0.1, 80); },
    crash() { noiseBurst(0.9, 0.5, 500); tone(58, 0.9, 'sawtooth', 0.2, 30); },
    stall() { tone(1180, 0.14, 'square', 0.05); tone(1180, 0.14, 'square', 0.05, null, 0.2); },
    click() { tone(740, 0.07, 'triangle', 0.1); },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.4, 'triangle', 0.15, null, i * 0.13)); },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.8;
      return muted;
    },
    get muted() { return muted; },
  };
}

/* Native Web Audio engine. No samples, libraries or network requests. */
class SynthEngine {
  constructor(state, onStep, onSequence, onBar) {
    this.state = state;
    this.onStep = onStep;
    this.onSequence = onSequence;
    this.onBar = onBar;
    this.audibleBar = -1;
    this.activeSequence = 0; // Audio look-ahead may be ahead of the audible sequence.
    this.audibleSequence = 0;
    this.queuedSequence = null;
    this.lookAhead = .065;
    this.bpm = 122;
    this.stepLength = 60 / this.bpm / 4;
    this.context = null;
    this.channels = {};
    this.voices = new Map();
    this.visual = [];
    this.running = false;
    this.runId = 0;
  }

  // All audio nodes are created once, after the first click on Play.
  init() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) throw new Error('Web Audio is not supported');
    const c = this.context = new AudioContext({ latencyHint: 'interactive' });
    this.master = c.createGain();
    this.master.gain.value = 0;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 12;
    limiter.ratio.value = 8;
    limiter.attack.value = .003;
    limiter.release.value = .12;
    this.analyser = c.createAnalyser();
    this.master.connect(limiter).connect(this.analyser).connect(c.destination);

    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.lfos = [];
    for (const [name, db] of Object.entries({ drums: -6, bass: -9, chords: -12, melody: -11 })) {
      const input = c.createGain(), pump = c.createGain(), output = c.createGain();
      input.connect(pump);
      let tail = pump;
      const fx = [];
      if (name === 'drums') {
        const drive = c.createWaveShaper();
        const curve = new Float32Array(1024);
        for (let i = 0; i < curve.length; i++) {
          const x = i * 2 / (curve.length - 1) - 1;
          curve[i] = Math.tanh(3 * x) / Math.tanh(3);
        }
        drive.curve = curve;
        drive.oversample = '2x';
        fx.push(this.effect(tail, drive));
        tail = fx[0].output;
        const room = c.createConvolver();
        const impulse = c.createBuffer(2, Math.floor(c.sampleRate * .32), c.sampleRate);
        for (let ch = 0; ch < impulse.numberOfChannels; ch++) {
          const buf = impulse.getChannelData(ch);
          for (let i = 0; i < buf.length; i++) buf[i] = (Math.random() * 2 - 1) * (1 - i / buf.length) ** 3;
        }
        room.buffer = impulse;
        fx.push(this.effect(tail, room));
        tail = fx[1].output;
      } else if (name === 'bass' || name === 'melody') {
        const [first, last] = this.phaser(name === 'bass' ? 420 : 950, name === 'bass' ? .35 : .45);
        fx.push(this.effect(tail, first, last));
        tail = fx[0].output;
        if (name === 'bass') {
          fx.push(this.effect(tail, this.modDelay(.007, .0015, 4.5)));
          tail = fx[1].output;
        }
      } else {
        fx.push(this.effect(tail, this.modDelay(.019, .004, 2.5)));
        tail = fx[0].output;
      }
      tail.connect(output);
      if (c.createStereoPanner) {
        const pan = c.createStereoPanner();
        pan.pan.value = name === 'chords' ? -.1 : name === 'melody' ? .1 : 0;
        output.connect(pan).connect(this.master);
      } else output.connect(this.master);
      this.channels[name] = { input, pump, output, fx, level: 10 ** (db / 20) };
    }
    for (const name of Object.keys(this.channels)) this.updateInstrument(name);
  }

  effect(input, first, last = first) {
    const c = this.context, dry = c.createGain(), wet = c.createGain(), output = c.createGain();
    input.connect(dry).connect(output);
    input.connect(first);
    last.connect(wet).connect(output);
    dry.gain.value = 1;
    wet.gain.value = 0;
    return { dry, wet, output };
  }

  modDelay(delay, depth, rate) {
    const node = this.context.createDelay(.1);
    node.delayTime.value = delay;
    this.modulate(node.delayTime, depth, rate);
    return node;
  }

  modulate(param, amount, rate) {
    const c = this.context, lfo = c.createOscillator(), depth = c.createGain();
    lfo.frequency.value = rate;
    depth.gain.value = amount;
    lfo.connect(depth).connect(param);
    lfo.start();
    this.lfos.push(lfo);
  }

  phaser(center, rate) {
    const filters = Array.from({ length: 4 }, (_, i) => {
      const f = this.context.createBiquadFilter();
      f.type = 'allpass';
      f.frequency.value = center + i * 120;
      f.Q.value = .65;
      this.modulate(f.frequency, center * .35, rate);
      return f;
    });
    filters.slice(1).forEach((f, i) => filters[i].connect(f));
    return [filters[0], filters.at(-1)];
  }

  smooth(param, value) {
    const t = this.context.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(value, t, .018);
  }

  updateMaster() {
    if (this.context && this.running) this.smooth(this.master.gain, .85 * (this.state.master / 100) ** 1.4);
  }

  updateInstrument(name) {
    if (!this.context) return;
    const s = this.state.instruments[name], ch = this.channels[name];
    this.smooth(ch.output.gain, s.on ? ch.level * s.volume / 100 : 0);
    const amounts = { drums: [.34, .22], bass: [.45, .38], chords: [.35], melody: [.42] };
    ch.fx.forEach(({ dry, wet }, i) => {
      const level = s.fx[i] ? amounts[name][i] : 0;
      this.smooth(wet.gain, level);
      this.smooth(dry.gain, 1 - level * .5);
    });
  }

  async play() {
    if (this.running) return false;
    const id = ++this.runId;
    if (!this.context) this.init();
    await this.context.resume();
    if (id !== this.runId) return false;
    this.running = true;
    this.activeSequence = this.audibleSequence = this.state.selectedSequence;
    this.queuedSequence = null;
    this.startTime = this.context.currentTime + this.lookAhead;
    this.clocks = Object.fromEntries(Object.keys(this.state.instruments).map(name => [name, { step: 0, time: this.startTime }]));
    this.audibleStartTime = this.startTime;
    this.audibleBar = 0;
    this.visual.length = 0;
    for (const name of Object.keys(this.channels)) {
      this.smooth(this.channels[name].pump.gain, 1);
      this.updateInstrument(name);
    }
    this.updateMaster();
    this.onSequence();
    this.schedule();
    this.timer = setInterval(() => this.schedule(), 20);
    this.frame = requestAnimationFrame(() => this.draw());
    return true;
  }

  stop() {
    ++this.runId;
    this.running = false;
    this.queuedSequence = null;
    this.activeSequence = this.audibleSequence = this.state.selectedSequence;
    clearInterval(this.timer);
    cancelAnimationFrame(this.frame);
    this.visual.length = 0;
    this.audibleBar = -1;
    for (const name of Object.keys(this.state.instruments)) this.onStep(name, -1);
    this.onSequence();
    if (!this.context) return;
    const now = this.context.currentTime;
    this.smooth(this.master.gain, 0);
    for (const source of this.voices.keys()) {
      try { source.stop(now + .035); } catch (_) { /* already ended */ }
    }
    for (const ch of Object.values(this.channels)) {
      ch.pump.gain.cancelScheduledValues(now);
      ch.pump.gain.setValueAtTime(1, now);
    }
  }

  // Stop the selected bank's already scheduled/playing voices without stopping the clock.
  silenceBank(index) {
    if (!this.context || !this.running) return;
    const now = this.context.currentTime;
    for (const [source, bank] of this.voices) {
      if (bank === index) {
        try { source.stop(now + .02); } catch (_) { /* already ended */ }
      }
    }
  }

  // Select immediately when stopped; while playing, use the next safe bar line.
  selectSequence(index) {
    if (!this.running) {
      this.activeSequence = this.audibleSequence = index;
      this.queuedSequence = null;
    } else if (index === this.activeSequence) {
      this.queuedSequence = null;
    } else {
      const barLength = this.stepLength * 16;
      // Events already sent to the audio clock cannot be unscheduled reliably.
      const safeTime = this.context.currentTime + this.lookAhead + .001;
      const bar = Math.max(1, Math.floor((safeTime - this.startTime) / barLength) + 1);
      this.queuedSequence = { index, time: this.startTime + bar * barLength };
    }
    this.onSequence();
  }

  // Split the scheduling window at a queued bar line. The audio context,
  // master and effects keep running; a new bank starts at its first bar.
  schedule() {
    if (!this.running) return;
    const now = this.context.currentTime, until = now + this.lookAhead;
    const queued = this.queuedSequence;
    if (queued && queued.time < until) {
      this.scheduleWindow(now, queued.time);
      this.activeSequence = queued.index;
      this.queuedSequence = null;
      // All new patterns start on step 1, including tracks with custom Speed.
      for (const clock of Object.values(this.clocks)) {
        clock.step = 0;
        clock.time = queued.time;
      }
      this.visual.push({ sequence: queued.index, time: queued.time });
    }
    this.scheduleWindow(now, until);
  }

  scheduleWindow(now, until) {
    const bank = this.state.sequences[this.activeSequence];
    for (const [name, clock] of Object.entries(this.clocks)) {
      while (clock.time < until - 1e-7) {
        const step = clock.step % STEPS;
        const bar = Math.floor(clock.step / STEPS);
        const duration = this.stepLength / (this.state.instruments[name].speed / 100);
        if (clock.time >= now - .01) {
          const time = Math.max(now, clock.time);
          if (this.state.instruments[name].on) this.playStep(name, step, time, duration, bar, bank.bars[bar]);
          this.visual.push({ name, step, bar, sequenceIndex: this.activeSequence, time });
        }
        // Each instrument retains its own Speed, including across bar boundaries.
        clock.step = (clock.step + 1) % (STEPS * BARS);
        clock.time += duration * (step % 2 === 0 ? 1.055 : .945);
      }
    }
  }

  draw() {
    if (!this.running) return;
    const now = this.context.currentTime;
    this.visual = this.visual.filter(event => {
      if (event.time > now) return true;
      if (event.sequence !== undefined) {
        this.audibleSequence = event.sequence;
        this.audibleStartTime = event.time;
        this.audibleBar = 0;
        this.onSequence();
      } else this.onStep(event.name, event.step, event.bar, event.sequenceIndex);
      return false;
    });
    const bar = Math.max(0, Math.floor((now - this.audibleStartTime + .0001) / (STEPS * this.stepLength))) % BARS;
    if (bar !== this.audibleBar) {
      this.audibleBar = bar;
      this.onBar();
    }
    this.frame = requestAnimationFrame(() => this.draw());
  }

  // Temporary oscillators and envelopes are disconnected after their release.
  track(source, ...nodes) {
    this.voices.set(source, this.activeSequence);
    source.onended = () => {
      this.voices.delete(source);
      source.disconnect();
      nodes.forEach(node => node.disconnect());
    };
  }

  envelope(dest, time, length, level, attack, release) {
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0001, level), time + attack);
    gain.gain.setValueAtTime(Math.max(.0001, level), time + Math.max(attack, length));
    gain.gain.exponentialRampToValueAtTime(.0001, time + Math.max(attack, length) + release);
    gain.connect(dest);
    return gain;
  }

  oscillator(name, hz, time, length, level, type = 'sine', options = {}) {
    const c = this.context, osc = c.createOscillator();
    const attack = options.attack ?? .006, release = options.release ?? .07;
    const gain = this.envelope(this.channels[name].input, time, length, level, attack, release);
    osc.type = type;
    osc.frequency.value = hz;
    const nodes = [gain];
    if (options.filter) {
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass'; filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(Math.min(6000, hz * 15), time);
      filter.frequency.exponentialRampToValueAtTime(Math.max(120, hz * 3), time + Math.min(.1, length));
      osc.connect(filter).connect(gain);
      nodes.push(filter);
    } else osc.connect(gain);
    if (options.fm) {
      const mod = c.createOscillator(), depth = c.createGain();
      mod.frequency.value = hz * 2;
      depth.gain.setValueAtTime(hz * 3.6, time);
      depth.gain.exponentialRampToValueAtTime(hz * .25, time + Math.max(.012, length));
      mod.connect(depth).connect(osc.frequency);
      mod.start(time);
      mod.stop(time + length + release + .02);
      this.track(mod, depth);
    }
    osc.start(time);
    osc.stop(time + Math.max(attack, length) + release + .015);
    this.track(osc, ...nodes);
  }

  kick(time, velocity, factor) {
    const c = this.context, osc = c.createOscillator();
    const gain = c.createGain();
    osc.frequency.setValueAtTime(175 * factor, time);
    osc.frequency.exponentialRampToValueAtTime(52 * factor, time + .045);
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(velocity * .95, time + .003);
    gain.gain.exponentialRampToValueAtTime(.0001, time + .19);
    osc.connect(gain).connect(this.channels.drums.input);
    osc.start(time); osc.stop(time + .20);
    this.track(osc, gain);
    for (const name of ['bass', 'chords']) {
      const p = this.channels[name].pump.gain;
      p.cancelScheduledValues(time);
      p.setValueAtTime(name === 'bass' ? .66 : .59, time);
      p.linearRampToValueAtTime(1, time + .14);
    }
  }

  drumNoise(time, length, level, cutoff, type = 'highpass') {
    const c = this.context, source = c.createBufferSource(), filter = c.createBiquadFilter();
    source.buffer = this.noise;
    filter.type = type;
    filter.frequency.value = Math.min(c.sampleRate * .45, cutoff);
    filter.Q.value = .65;
    const gain = c.createGain();
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0001, level), time + .002);
    gain.gain.exponentialRampToValueAtTime(.0001, time + length);
    source.connect(filter).connect(gain).connect(this.channels.drums.input);
    source.start(time, Math.random() * .65);
    source.stop(time + length + .005);
    this.track(source, filter, gain);
  }

  // The cell is the only source of a musical event. No background notes.
  playStep(name, step, time, duration, bar, rows) {
    const { instruments, progression } = this.state;
    const s = instruments[name], factor = s.frequency / 100;
    const harmony = progression[bar % 4];
    const event = track => {
      const cell = rows[track][step];
      return cell?.on ? cell : null;
    };
    if (name === 'drums') {
      const kick = event('kick'), clap = event('clap'), hat = event('hat'), openHat = event('openHat');
      if (kick) this.kick(time, kick.velocity, factor);
      if (clap) this.drumNoise(time, .095, .28 * clap.velocity / .76, 1900 * factor, 'bandpass');
      if (hat) this.drumNoise(time, .037, .15 * hat.velocity / .51, 6500 * factor);
      if (openHat) this.drumNoise(time, .14, .12 * openHat.velocity / .3, 6500 * factor);
      return;
    }
    const note = event(name);
    if (!note) return;
    const length = duration * note.length;
    if (name === 'bass') {
      const pitch = harmony.root * factor * note.octave;
      this.oscillator(name, pitch, time, length, .26 * note.velocity, 'sawtooth', { filter: true, release: .085 });
      this.oscillator(name, pitch, time, length * .88, .20 * note.velocity, 'sine');
    } else if (name === 'chords') {
      if (note.pad) {
        for (const hz of harmony.chord.slice(1)) {
          this.oscillator(name, hz * factor, time, length, .055 * note.velocity / .3, 'triangle', { attack: .065, release: .28 });
        }
      } else {
        for (const hz of harmony.chord.slice(0, 3)) {
          this.oscillator(name, hz * factor, time, length, .09 * note.velocity / .62, 'sawtooth', { filter: true, release: .09 });
        }
        if (s.fx[1]) this.oscillator(name, harmony.chord[3] * factor * 2, time, length * .8, .06);
      }
    } else if (name === 'melody') {
      const { hz, velocity, sparkle } = note;
      this.oscillator(name, hz * factor, time, length * .8, .18 * velocity, 'sine', { fm: true, release: .09 });
      if (sparkle) this.oscillator(name, hz * factor * 2, time, .085, .045 * velocity, 'triangle');
      if (s.fx[1]) this.oscillator(name, hz * factor * 1.4983, time, length * .64, .05 * velocity);
    }
  }
}

/* Musical patterns and UI controls */
/* Original harmonic progression and melody, from the previous Slaythesizer. */
const progression = [
  { root: "B1", chord: ["B3", "D#4", "F#4", "A#4"] },
  { root: "G#1", chord: ["G#3", "B3", "D#4", "F#4"] },
  { root: "E2", chord: ["E3", "G#3", "B3", "D#4"] },
  { root: "F#1", chord: ["F#3", "A#3", "C#4", "E4"] },
];

const melodyBars = [
  [
    [0, "F#5", 2, 0.88],
    [3, "G#5", 1, 0.67],
    [4, "A#5", 1, 0.76],
    [6, "F#5", 2, 0.92],
    [10, "D#5", 1, 0.66],
    [12, "F#5", 2, 0.9],
    [15, "G#5", 1, 0.7],
  ],
  [
    [0, "B5", 2, 0.85],
    [3, "A#5", 1, 0.68],
    [4, "G#5", 2, 0.82],
    [8, "F#5", 2, 0.84],
    [11, "D#5", 1, 0.66],
    [12, "F#5", 2, 0.86],
    [15, "A#5", 1, 0.72],
  ],
  [
    [0, "G#5", 2, 0.88],
    [2, "F#5", 1, 0.71],
    [3, "E5", 1, 0.72],
    [4, "F#5", 2, 0.9],
    [7, "G#5", 1, 0.68],
    [8, "B5", 2, 0.86],
    [12, "G#5", 1, 0.72],
    [14, "F#5", 2, 0.8],
  ],
  [
    [0, "C#6", 2, 0.78],
    [3, "B5", 1, 0.68],
    [4, "A#5", 2, 0.79],
    [8, "F#5", 2, 0.86],
    [10, "A#5", 1, 0.69],
    [11, "G#5", 1, 0.67],
    [12, "F#5", 2, 0.84],
    [15, "D#5", 1, 0.65],
  ],
  [
    [0, "F#5", 2, 0.89],
    [2, "A#5", 1, 0.77],
    [3, "B5", 1, 0.71],
    [4, "A#5", 2, 0.88],
    [8, "F#5", 2, 0.91],
    [11, "D#5", 1, 0.68],
    [12, "F#5", 1, 0.77],
    [13, "G#5", 1, 0.7],
    [14, "A#5", 2, 0.84],
  ],
  [
    [0, "B5", 2, 0.87],
    [4, "G#5", 2, 0.83],
    [7, "F#5", 1, 0.68],
    [8, "G#5", 1, 0.79],
    [9, "A#5", 1, 0.64],
    [10, "B5", 2, 0.86],
    [14, "F#5", 2, 0.8],
  ],
  [
    [0, "G#5", 2, 0.88],
    [3, "F#5", 1, 0.67],
    [4, "E5", 2, 0.84],
    [8, "B5", 2, 0.88],
    [11, "G#5", 1, 0.7],
    [12, "F#5", 1, 0.71],
    [13, "E5", 1, 0.63],
    [14, "F#5", 2, 0.83],
  ],
  [
    [0, "A#5", 2, 0.86],
    [3, "C#6", 1, 0.73],
    [4, "B5", 2, 0.85],
    [8, "A#5", 1, 0.75],
    [9, "G#5", 1, 0.68],
    [10, "F#5", 2, 0.87],
    [12, "D#5", 1, 0.64],
    [13, "F#5", 1, 0.71],
    [14, "G#5", 1, 0.73],
    [15, "A#5", 1, 0.72],
  ],
];


/* Each bank contains eight bars. A cell stores its on/off flag and its note data. */
const STEPS = 16;
const BARS = 8;
const tracks = {
  kick: 'Kick', clap: 'Clap', hat: 'Closed Hat', openHat: 'Open Hat',
  bass: 'Bass', chords: 'Chords', melody: 'Melody'
};
function hz(note) {
  const [, pitch, octave] = /^([A-G]#?)(-?\d+)$/.exec(note);
  const semitone = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'].indexOf(pitch);
  return 440 * 2 ** (((Number(octave) + 1) * 12 + semitone - 69) / 12);
}
const choose = array => array[Math.floor(Math.random() * array.length)];
const chance = probability => Math.random() < probability;
const emptyBar = () => Object.fromEntries(Object.keys(tracks).map(name => [name, Array(STEPS).fill(null)]));
const emptyBank = () => ({ bars: Array.from({length: BARS}, emptyBar) });
const chordNotes = progression.map(({chord}) => chord.map(note => hz(note.replace(/\d+$/, '5'))));

// Newly enabled steps get a musical note automatically, in the current harmony.
function newCell(name, bar, step) {
  const on = true;
  switch (name) {
    case 'kick': return { on, velocity: step === 0 ? .92 : step % 4 === 0 ? .79 : .55 };
    case 'clap': return { on, velocity: .76 };
    case 'hat': return { on, velocity: step % 4 === 2 ? .51 : .26 };
    case 'openHat': return { on, velocity: .3 };
    case 'bass': return { on, octave: [11,14,15].includes(step) ? 2 : 1, length: step % 4 === 0 ? 1.6 : .8, velocity: step % 4 === 0 ? 1 : .75 };
    case 'chords': return { on, length: 1.4, velocity: .62, pad: false };
    case 'melody': return { on, hz: chordNotes[bar % 4][(step + Math.floor(step / 4)) % 4], length: 1, velocity: .72, sparkle: step === 0 };
  }
}

// The original eight-bar score from script(6).js: all pitches, note onsets,
// durations and velocities, including the drum fills and long chord pads.
const originalBass = [
    [
      [0, 1.8, 1],
      [3, 0.7, 0.7],
      [6, 1.2, 0.79],
      [8, 1.7, 0.96],
      [11, 0.7, 0.67],
      [14, 1, 0.77],
    ],
    [
      [0, 1.7, 1],
      [3, 0.8, 0.67],
      [5, 1, 0.74],
      [8, 1.9, 0.93],
      [12, 0.7, 0.72],
      [14, 1, 0.8],
    ],
    [
      [0, 1.7, 1],
      [2, 0.7, 0.65],
      [6, 1.3, 0.82],
      [8, 1.7, 0.93],
      [11, 0.8, 0.69],
      [14, 1, 0.78],
    ],
    [
      [0, 1.6, 1],
      [3, 0.8, 0.7],
      [6, 1.1, 0.77],
      [8, 1.9, 0.93],
      [12, 0.8, 0.76],
      [15, 0.8, 0.68],
    ],
  ];
function originalBank() {
  const bank = emptyBank();
  bank.bars.forEach((rows, bar) => {
    const put = (name, step, data = {}) => { rows[name][step] = { ...newCell(name, bar, step), ...data }; };
    for (const step of [0,4,8,12]) put('kick', step);
    for (const step of [4,12]) put('clap', step);
    if (bar === 3 || bar === 7) {
      put('kick', 15, { velocity: .42 });
      put('clap', 14, { velocity: .34 });
    }
    for (let step = 0; step < STEPS; step += 2) put('hat', step);
    for (const step of [7,15]) put('hat', step, { velocity: .24 });
    put('openHat', 6);
    for (const [step, length, velocity] of originalBass[bar % 4]) put('bass', step, {length, velocity});
    for (const step of [2,6,10,14]) put('chords', step, {length: step === 14 ? 1 : 1.4, velocity: step === 6 ? .72 : .62});
    // The sustained chord is controlled by step 1, not an automatic layer.
    put('chords', 0, {pad: true, length: 10, velocity: .3});
    melodyBars[bar].forEach(([step, note, length, velocity], i) => {
      put('melody', step, {hz: hz(note), length, velocity, sparkle: i === 0 || (bar > 3 && i === 4)});
    });
  });
  return bank;
}
function presetBank(indices, variation) {
  const bank = emptyBank();
  bank.bars.forEach((rows, bar) => {
    for (const [name, steps] of Object.entries(indices)) {
      for (const step of steps) {
        const note = rows[name][step] = newCell(name, bar, step);
        if (name === 'melody') {
          note.hz = chordNotes[bar % 4][(step * variation + Math.floor(step / 4) + Math.floor(bar / 4)) % 4];
          note.length = variation === 1 && step % 4 === 0 ? 2 : 1;
        }
      }
    }
  });
  return bank;
}
const $ = selector => document.querySelector(selector);
const cells = Object.fromEntries(Object.keys(tracks).map(name => [name,
  [...document.querySelectorAll(`.step[data-track="${name}"]`)] ]));
const state = {
  master: Number($('#masterVolume').value),
  selectedSequence: 0,
  selectedBar: 0,
  followBars: true,
  sequences: [
    originalBank(),
    presetBank({kick:[0,4,8,12], clap:[4,12], hat:[0,2,4,6,8,10,12,14], openHat:[6,14], bass:[0,3,6,8,11,14], chords:[2,6,10,14], melody:[0,3,4,7,8,11,12,15]}, 1),
    presetBank({kick:[0,4,7,8,12,15], clap:[4,12,14], hat:[2,3,6,7,10,11,14,15], openHat:[2,10], bass:[0,2,5,7,8,10,13,15], chords:[1,5,9,13,15], melody:[1,2,5,6,9,10,13,14,15]}, 3),
    presetBank({kick:[0,3,6,10,12], clap:[4,12,15], hat:[0,2,5,6,8,10,13,14], openHat:[7,15], bass:[0,2,6,9,10,14], chords:[0,3,8,11], melody:[0,2,4,5,8,10,12,14]}, 2)
  ],
  instruments: Object.fromEntries([...document.querySelectorAll('.instrument-card')].map(card => [card.dataset.instrument, {
    ...Object.fromEntries([...card.querySelectorAll('input[data-param]')].map(input => [input.dataset.param, Number(input.value)])),
    on: card.querySelector('.instrument-button').getAttribute('aria-pressed') === 'true',
    fx: [...card.querySelectorAll('.fx-button')].map(button => button.getAttribute('aria-pressed') === 'true')
  }])),
  progression: progression.map(({root, chord}) => ({root: hz(root), chord: chord.map(hz)}))
};
const status = $('#status');
const playheads = {};
const engine = new SynthEngine(state, showStep, renderSequenceStatus, renderBarStatus);
const patternButtons = [...document.querySelectorAll('.pattern-button')];
const barButtons = [...document.querySelectorAll('.bar-button')];
const patternNames = patternButtons.map(button => button.textContent.trim());
const selectedBank = () => state.sequences[state.selectedSequence];
const selectedRows = () => selectedBank().bars[state.selectedBar];

$('.pattern-buttons').addEventListener('click', event => {
  const button = event.target.closest('.pattern-button');
  if (!button) return;
  const index = Number(button.dataset.pattern);
  if (index !== state.selectedSequence) {
    state.selectedSequence = index;
    state.selectedBar = 0;
    state.followBars = true;
  }
  engine.selectSequence(index);
  renderPattern();
});
$('.bar-buttons').addEventListener('click', event => {
  const button = event.target.closest('.bar-button');
  if (!button) return;
  state.selectedBar = Number(button.dataset.bar);
  state.followBars = false;
  renderPattern();
});
$('#follow').addEventListener('click', () => {
  state.followBars = !state.followBars;
  renderBarStatus();
});
function renderBarStatus() {
  if (engine.running && state.followBars && state.selectedSequence === engine.audibleSequence && engine.audibleBar >= 0) {
    state.selectedBar = engine.audibleBar;
  }
  renderPattern();
}
function renderSequenceStatus() {
  const playing = engine.running ? engine.audibleSequence : -1;
  const scheduled = engine.running && engine.activeSequence !== playing ? engine.activeSequence : null;
  const queued = engine.queuedSequence?.index ?? null;
  for (const [index, button] of patternButtons.entries()) {
    button.setAttribute('aria-pressed', String(index === state.selectedSequence));
    button.dataset.playing = String(index === playing);
    button.dataset.queued = String(index === scheduled || index === queued);
  }
  const upcoming = [scheduled, queued].filter((index, i, all) => index !== null && (i === 0 || index !== all[i - 1]));
  $('#pattern-status').textContent = engine.running
    ? `Playing ${patternNames[playing]}${upcoming.length ? ' · Next ' + upcoming.map(i => patternNames[i]).join(' → ') : ''}`
    : `Selected ${patternNames[state.selectedSequence]}`;
  renderBarStatus();
}
function isEmpty(bank) {
  return bank.bars.every(rows => Object.values(rows).every(row => row.every(cell => !cell?.on)));
}
$('.sequencers').addEventListener('click', event => {
  const button = event.target.closest('.step');
  if (!button) return;
  const {track, step} = button.dataset;
  const row = selectedRows()[track], i = Number(step);
  if (row[i]) row[i].on = !row[i].on;
  else row[i] = newCell(track, state.selectedBar, i);
  button.setAttribute('aria-pressed', String(row[i].on));
  if (isEmpty(selectedBank())) engine.silenceBank(state.selectedSequence);
});
function showStep(name, step, bar, sequenceIndex) {
  const rows = name === 'drums' ? ['kick','clap','hat','openHat'] : [name];
  for (const row of rows) {
    const prev = playheads[row];
    if (prev && prev.step >= 0) cells[row][prev.step].classList.remove('current');
    playheads[row] = {step, bar, sequenceIndex};
    if (step >= 0 && engine.running && sequenceIndex === state.selectedSequence && bar === state.selectedBar) cells[row][step].classList.add('current');
  }
}
function renderPattern() {
  const rows = selectedRows();
  for (const [name, buttons] of Object.entries(cells)) {
    const head = playheads[name];
    buttons.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(!!rows[name][i]?.on));
      button.classList.toggle('current', !!(engine.running && head && head.sequenceIndex === state.selectedSequence && head.bar === state.selectedBar && head.step === i));
    });
  }
  barButtons.forEach((button, bar) => {
    button.setAttribute('aria-pressed', String(bar === state.selectedBar));
    button.dataset.playing = String(engine.running && state.selectedSequence === engine.audibleSequence && bar === engine.audibleBar);
  });
  $('#follow').setAttribute('aria-pressed', String(state.followBars));
}
function clear() {
  state.sequences[state.selectedSequence] = emptyBank();
  engine.silenceBank(state.selectedSequence);
  renderPattern();
  status.textContent = `All eight bars cleared in ${patternNames[state.selectedSequence]}.`;
}
$('#clear').addEventListener('click', clear);

// Randomize the whole selected bank, including all eight bars and melody pitches.
function randomize() {
  const bank = emptyBank();
  const scale = ['B4','C#5','D#5','E5','F#5','G#5','A#5','B5','C#6'].map(hz);
  bank.bars.forEach((rows, bar) => {
    const indices = {
      kick: [0,4,8,12, ...[3,7,11,15].filter(() => chance(.25))],
      clap: [4,12, ...[7,14,15].filter(() => chance(.19))],
      hat: Array.from({length: STEPS}, (_, i) => i).filter(i => i % 4 === 2 || chance(i % 2 === 0 ? .78 : .28)),
      openHat: [choose([2,6,10,14]), ...[6,10,14].filter(() => chance(.24))],
      bass: [0,8, ...[2,3,5,6,7,10,11,12,14,15].filter(() => chance(.36))],
      chords: [choose([1,2,3]), choose([5,6,7]), choose([9,10,11]), choose([13,14,15])],
      melody: [0,4,8,12, ...[2,3,6,7,10,11,14,15].filter(() => chance(.43))]
    };
    for (const [name, steps] of Object.entries(indices)) {
      for (const step of steps) {
        const note = rows[name][step] = newCell(name, bar, step);
        if (name === 'melody') {
          note.hz = choose(step % 4 === 0 ? chordNotes[bar % 4] : scale);
          note.length = choose([1,1,2]);
          note.velocity = .65 + Math.random() * .3;
        }
      }
    }
  });
  state.sequences[state.selectedSequence] = bank;
  renderPattern();
  status.textContent = `New musical pattern generated in ${patternNames[state.selectedSequence]}.`;
}
$('#randomize').addEventListener('click', randomize);
let pending = false;
let playRequest = 0;
renderPattern();

function paintRange(input) {
  const percent = 100 * (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min));
  input.style.setProperty('--fill', `${percent}%`);
  // Align the color transition to the native thumb's center, not its edge.
  input.style.setProperty('--fill-offset', percent === 0 || percent === 100 ? 0 : .5 - percent / 100);
}
const mixer = $('#mixer');
mixer.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const name = button.closest('.instrument-card').dataset.instrument;
  const s = state.instruments[name];
  if (button.classList.contains('instrument-button')) {
    s.on = !s.on;
    button.setAttribute('aria-pressed', String(s.on));
  } else {
    const index = Number(button.dataset.fx);
    s.fx[index] = !s.fx[index];
    button.setAttribute('aria-pressed', String(s.fx[index]));
  }
  engine.updateInstrument(name);
});
mixer.addEventListener('input', event => {
  const input = event.target;
  if (!input.matches('input[data-param]')) return;
  const name = input.closest('.instrument-card').dataset.instrument;
  state.instruments[name][input.dataset.param] = Number(input.value);
  input.nextElementSibling.value = `${input.value}%`;
  paintRange(input);
  engine.updateInstrument(name);
});
document.querySelectorAll('.range').forEach(paintRange);
$('#masterVolume').addEventListener('input', event => {
  state.master = Number(event.target.value);
  $('#masterValue').value = `${state.master}%`;
  paintRange(event.target);
  engine.updateMaster();
});
const play = $('.play');
play.addEventListener('click', async () => {
  if (engine.running || pending) return;
  const id = ++playRequest;
  pending = true;
  state.followBars = true;
  state.selectedBar = 0;
  renderPattern();
  try {
    if (await engine.play()) {
      play.setAttribute('aria-pressed', 'true');
      status.textContent = 'Playing.';
    }
  } catch (error) {
    console.error(error);
    if (id === playRequest) {
      engine.stop();
      status.textContent = 'Audio could not start.';
      alert('Could not start audio. Please use a browser with Web Audio support.');
    }
  } finally {
    if (id === playRequest) pending = false;
  }
});
$('.stop').addEventListener('click', () => {
  ++playRequest;
  pending = false;
  engine.stop();
  play.setAttribute('aria-pressed', 'false');
  status.textContent = 'Stopped.';
});
window.addEventListener('pagehide', () => engine.stop());

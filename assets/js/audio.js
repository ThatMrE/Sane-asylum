/* SPDX-License-Identifier: AGPL-3.0-or-later */
/*
 * Audio engine: runs Strudel in the page and exposes its output as levels.
 *
 * Strudel's master output is rerouted through one tap node, so the analyser
 * hears the whole mix and patterns need no ".analyze()" call. The tap feeds:
 *   - an AnalyserNode (levels for Hydra and the page)
 *   - butterchurn (it reads the tap directly)
 *   - a "listen" gain that is 0 by default, so visitors can watch without sound
 *
 * This page cannot analyse the Bandcamp player: it is a cross-origin iframe.
 * The visuals react to this engine, never to the embedded album.
 */
(function () {
  'use strict';
  var SA = (window.SA = window.SA || {});

  var LISTEN_GAIN = 0.7;
  var MAX_SLEW = 3; // full-scale swings per second; keeps motion under 3 Hz
  // Bin ranges for fftSize 2048 at 44.1 kHz (about 21.5 Hz per bin).
  var BANDS = { bass: [1, 7], mid: [7, 93], treble: [93, 372] };

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function Engine() {
    this.ctx = null;
    this.tap = null;
    this.analyser = null;
    this.listenGain = null;
    this.bins = null;
    this.repl = null;
    this.ready = false;
    this.playing = false;
    this.listening = false;
    this.levels = { bass: 0, mid: 0, treble: 0, level: 0, t: 0 };
    this._wiredTo = null;
    this._evalError = null;
    this._lastSample = 0;
    this._t0 = performance.now();
  }

  // Create the context and the tap graph. Safe to call more than once.
  Engine.prototype.prepare = function () {
    if (this.ctx) return this.ctx;
    this.ctx = strudel.getAudioContext();
    this.tap = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;
    this.listenGain = this.ctx.createGain();
    this.listenGain.gain.value = this.listening ? LISTEN_GAIN : 0;
    this.tap.connect(this.analyser);
    this.tap.connect(this.listenGain);
    this.listenGain.connect(this.ctx.destination);
    this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    return this.ctx;
  };

  // Move Strudel's master output onto the tap. Strudel may rebuild its output
  // nodes, so this checks the node each time instead of trusting a flag.
  Engine.prototype._wire = function () {
    var out = strudel.getSuperdoughAudioController().output;
    var node = out && out.destinationGain;
    if (!node || node === this._wiredTo) return;
    node.disconnect();
    node.connect(this.tap);
    this._wiredTo = node;
  };

  // Must run inside a user gesture the first time.
  Engine.prototype.init = async function () {
    if (this.ready) return;
    this.prepare();
    await this.ctx.resume();
    var self = this;
    // Strudel reports bad code through this callback; evaluate() does not reject.
    this.repl = await strudel.initStrudel({
      prebake: function () {},
      onEvalError: function (err) { self._evalError = err; }
    });
    this._wire();
    this.ready = true;
  };

  // Returns null on success, or the error to show the visitor.
  Engine.prototype.run = async function (code) {
    try {
      await this.init();
      await this.ctx.resume();
      this._wire();
      this._evalError = null;
      await this.repl.evaluate(code);
      if (this._evalError) return this._evalError;
      this.playing = true;
      return null;
    } catch (err) {
      return err;
    }
  };

  Engine.prototype.stop = function () {
    if (this.repl) this.repl.stop();
    this.playing = false;
  };

  Engine.prototype.setListening = function (on) {
    this.listening = !!on;
    if (!this.ctx) return;
    this.listenGain.gain.setTargetAtTime(this.listening ? LISTEN_GAIN : 0, this.ctx.currentTime, 0.05);
  };

  // Read the analyser and update this.levels. Call once per frame.
  Engine.prototype.sample = function (now) {
    var dt = Math.min(0.1, Math.max(0.001, (now - (this._lastSample || now)) / 1000));
    this._lastSample = now;
    var L = this.levels;
    L.t = (now - this._t0) / 1000;
    if (!this.analyser) return L;
    this.analyser.getByteFrequencyData(this.bins);
    var self = this;
    var step = MAX_SLEW * dt;
    var total = 0;
    ['bass', 'mid', 'treble'].forEach(function (k) {
      var lo = BANDS[k][0], hi = BANDS[k][1], sum = 0;
      for (var i = lo; i < hi; i++) sum += self.bins[i];
      var target = clamp(sum / (hi - lo) / 255, 0, 1);
      L[k] += clamp(target - L[k], -step, step);
      total += L[k];
    });
    L.level = total / 3;
    return L;
  };

  SA.Engine = Engine;

  // Starter patterns. Synths and noise only, so nothing downloads samples.
  SA.PATTERNS = [
    {
      id: 'day-room',
      name: 'Day room',
      code:
        '// Slow and soft. Edit anything, then press Run.\n' +
        'stack(\n' +
        '  note("<c3 g2 a2 e2>").s("sine").lpf(700).gain(.55).slow(2),\n' +
        '  note("c4 e4 g4 b4 g4 e4").s("triangle").delay(.5).room(.6).gain(.3).slow(2)\n' +
        ')'
    },
    {
      id: 'night-shift',
      name: 'Night shift',
      code:
        '// A moving filter, a thin hat, a low pulse.\n' +
        'stack(\n' +
        '  note("<a2 a2 f2 g2>*2").s("sawtooth").lpf(sine.range(300, 1800).slow(8)).gain(.35),\n' +
        '  s("white*8").hpf(7000).decay(.03).sustain(0).gain(.25),\n' +
        '  note("a1*2").s("sine").decay(.25).sustain(0).gain(.8)\n' +
        ')'
    },
    {
      id: 'group-therapy',
      name: 'Group therapy',
      code:
        '// Several voices on different cycle lengths.\n' +
        'stack(\n' +
        '  note("c3 eb3 g3").s("triangle").slow(3).gain(.35).room(.5),\n' +
        '  note("g3 bb3 d4 f4").s("sine").slow(5).gain(.3).delay(.4),\n' +
        '  s("pink*2").lpf(900).decay(.2).sustain(0).gain(.18).slow(2)\n' +
        ')'
    }
  ];
})();

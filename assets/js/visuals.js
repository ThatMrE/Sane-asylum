/* SPDX-License-Identifier: AGPL-3.0-or-later */
/*
 * Visuals: butterchurn behind the page, a Hydra panel inside it, one render
 * loop for both, and a flash guard that dims the background if it changes
 * too fast.
 *
 * The flash guard is an approximation of the WCAG "three flashes" rule, not a
 * certified test. It samples a tiny copy of the canvas and counts opposing
 * luminance swings of 10% or more in a one second window.
 */
(function () {
  'use strict';
  var SA = (window.SA = window.SA || {});

  /*
   * Global name clash. butterchurn's preset equations call math helpers that
   * it defines on window (rand, mod, pow, div, band, bor ...). initStrudel()
   * writes all of Strudel's functions onto window too, and replaces six of
   * those names (rand becomes a pattern object, not a function). Presets that
   * use them then throw or compute the wrong thing.
   *
   * Fix: keep butterchurn's helpers from page load, and put them back for the
   * length of each butterchurn call, then restore Strudel's. JavaScript is
   * single-threaded, so Strudel code never runs inside that window.
   */
  var BC_NAMES = ['above', 'band', 'below', 'bitand', 'bitor', 'bnot', 'bor', 'div', 'equal',
    'ifcond', 'log10', 'memcpy', 'mod', 'pow', 'rand', 'randint', 'sigmoid', 'sign', 'sqr', 'sqrt'];
  var BC_HELPERS = {};
  BC_NAMES.forEach(function (n) { BC_HELPERS[n] = window[n]; });

  function withButterchurnGlobals(fn) {
    var saved = [];
    for (var i = 0; i < BC_NAMES.length; i++) {
      var n = BC_NAMES[i];
      if (window[n] !== BC_HELPERS[n]) { saved.push([n, window[n]]); window[n] = BC_HELPERS[n]; }
    }
    try { return fn(); }
    finally { for (var j = 0; j < saved.length; j++) window[saved[j][0]] = saved[j][1]; }
  }

  /*
   * Presets left out. Measured with the ward's audio playing, their mean
   * brightness was 155 to 200 out of 255: large bright fields that wash out
   * the page and raise flash risk. The other 26 averaged under 100.
   */
  var EXCLUDED = [
    'Milk Artist At our Best - FED - SlowFast Ft AdamFX n Martin - HD CosmoFX',
    'martin - mandelbox explorer - high speed demo version',
    'yin - 191 - Temporal singularities'
  ];

  /* ---------- Hydra scenes. "a" is the live audio levels object. ---------- */
  SA.SCENES = {
    corridor: {
      name: 'Corridor',
      draw: function (s, a) {
        s.osc(function () { return 14 + a.mid * 26; }, 0.02, function () { return a.bass * 0.18; })
          .color(0.55, 1.0, 0.82)
          .saturate(0.6)
          .kaleid(function () { return 3 + Math.round(a.treble * 3); })
          .rotate(function () { return a.t * 0.04; })
          .brightness(-0.1).contrast(1.15).out();
      }
    },
    ink: {
      name: 'Ink',
      draw: function (s, a) {
        s.noise(function () { return 2 + a.bass * 6; }, 0.06)
          .thresh(function () { return 0.45 + a.mid * 0.2; }, 0.1)
          .color(1.0, 0.45, 0.17)
          .add(s.osc(8, 0.02, 0).color(0.2, 0.8, 0.6).rotate(function () { return a.t * 0.03; }), 0.4)
          .brightness(-0.15).out();
      }
    },
    cells: {
      name: 'Cells',
      draw: function (s, a) {
        s.voronoi(function () { return 5 + a.bass * 8; }, 0.3, 0.2)
          .color(0.6, 1.0, 0.8)
          .saturate(0.35)
          .modulateScale(s.osc(3, 0, 0), function () { return 0.15 + a.mid * 0.3; })
          .contrast(1.2).brightness(-0.15).out();
      }
    }
  };

  /* ---------- Flash guard ---------- */
  function FlashGuard(source, dimmer, onChange) {
    this.source = source;
    this.dimmer = dimmer;
    this.onChange = onChange || function () {};
    this.probe = document.createElement('canvas');
    this.probe.width = 16;
    this.probe.height = 9;
    this.pctx = this.probe.getContext('2d', { willReadFrequently: true });
    this.every = 50; // ms between samples (20 Hz)
    this.last = 0;
    this.ext = null;
    this.dir = 0;
    this.hits = []; // timestamps of opposing luminance swings
    this.active = false;
    this.calmSince = 0;
    this.engagedAt = [];
    this.opacity = 0;
  }

  FlashGuard.prototype._luma = function () {
    this.pctx.drawImage(this.source, 0, 0, 16, 9);
    var d = this.pctx.getImageData(0, 0, 16, 9).data;
    var sum = 0, n = d.length / 4;
    for (var i = 0; i < d.length; i += 4) {
      // Squares approximate sRGB decoding; good enough for a threshold test.
      var r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
      sum += 0.2126 * r * r + 0.7152 * g * g + 0.0722 * b * b;
    }
    return sum / n;
  };

  FlashGuard.prototype.sample = function (now) {
    if (now - this.last >= this.every) {
      this.last = now;
      var L;
      try { L = this._luma(); } catch (e) { return; }
      if (this.ext === null) this.ext = L;
      if (this.dir === 0) {
        if (Math.abs(L - this.ext) >= 0.1) { this.dir = L > this.ext ? 1 : -1; this.ext = L; }
      } else if (this.dir > 0) {
        if (L > this.ext) this.ext = L;
        else if (this.ext - L >= 0.1) { this.dir = -1; this.ext = L; this.hits.push(now); }
      } else {
        if (L < this.ext) this.ext = L;
        else if (L - this.ext >= 0.1) { this.dir = 1; this.ext = L; this.hits.push(now); }
      }
      while (this.hits.length && now - this.hits[0] > 1000) this.hits.shift();
      var hot = this.hits.length >= 4; // two flashes in a second: stay well clear of three
      if (hot) {
        this.calmSince = now;
        if (!this.active) {
          this.active = true;
          this.engagedAt.push(now);
          this.engagedAt = this.engagedAt.filter(function (t) { return now - t < 10000; });
          this.onChange(true, this.engagedAt.length > 1);
        }
      } else if (this.active && now - this.calmSince > 3000) {
        this.active = false;
        this.onChange(false, false);
      }
    }
    // Ease the dimmer toward its target every frame.
    var target = this.active ? (this.engagedAt.length > 1 ? 0.8 : 0.65) : 0;
    this.opacity += (target - this.opacity) * 0.12;
    this.dimmer.style.opacity = this.opacity < 0.01 ? '0' : this.opacity.toFixed(3);
  };

  /* ---------- Visuals ---------- */
  function Visuals(engine, els) {
    this.engine = engine;
    this.els = els;
    this.bc = null;
    this.bcNames = [];
    this.bcIndex = 0;
    this.hydra = null;
    this.sceneKey = 'corridor';
    this.running = false;
    this.paused = false;
    this.hydraVisible = true;
    this.raf = 0;
    this.lastFrame = 0;
    this.guard = null;
    this.webgl = true;
    this._frame = this._frame.bind(this);
    var self = this;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) self._cancel();
      else if (self.running && !self.paused) self._schedule();
    });
    window.addEventListener('resize', function () {
      clearTimeout(self._rt);
      self._rt = setTimeout(function () { self.resize(); }, 150);
    });
    if ('IntersectionObserver' in window && els.hydraWrap) {
      new IntersectionObserver(function (entries) {
        self.hydraVisible = entries[0].isIntersecting;
      }).observe(els.hydraWrap);
    }
  }

  Visuals.prototype._size = function () {
    var small = window.innerWidth < 700;
    var dpr = Math.min(window.devicePixelRatio || 1, small ? 1 : 1.5);
    var w = Math.min(Math.round(window.innerWidth * dpr), 1600);
    var h = Math.min(Math.round(window.innerHeight * dpr), 1000);
    return { w: Math.max(w, 320), h: Math.max(h, 240), tex: small ? 0.6 : 0.85 };
  };

  Visuals.prototype._create = function () {
    if (this.bc || !this.webgl) return;
    try {
      var ctx = this.engine.prepare();
      var z = this._size();
      var canvas = this.els.bg;
      canvas.width = z.w;
      canvas.height = z.h;
      this.bc = butterchurn.default.createVisualizer(ctx, canvas, {
        width: z.w, height: z.h, pixelRatio: 1, textureRatio: z.tex
      });
      this.bc.connectAudio(this.engine.tap);
      var presets = butterchurnPresetsMinimal.getPresets();
      this.bcPresets = presets;
      this.bcNames = Object.keys(presets).filter(function (n) { return EXCLUDED.indexOf(n) < 0; }).sort();
      if (Object.keys(presets).length - this.bcNames.length !== EXCLUDED.length && window.console) {
        console.warn('EXCLUDED preset names no longer match the preset pack; update the list.');
      }
      this.bcIndex = Math.floor(Math.random() * this.bcNames.length);
      this._loadPreset(0);
      this.guard = new FlashGuard(canvas, this.els.dimmer, this.onGuard || null);
    } catch (err) {
      this.webgl = false;
      this.bc = null;
      document.body.classList.add('no-webgl');
      if (window.console) console.warn('butterchurn unavailable:', err);
    }
  };

  // Load the preset at bcIndex. A preset that throws is skipped, not fatal.
  Visuals.prototype._loadPreset = function (blend) {
    var self = this, tries = this.bcNames.length;
    while (tries-- > 0) {
      var name = this.bcNames[this.bcIndex];
      try {
        withButterchurnGlobals(function () {
          self.bc.loadPreset(self.bcPresets[name], blend == null ? 2.5 : blend);
        });
        if (this.els.presetName) this.els.presetName.textContent = name;
        return true;
      } catch (err) {
        if (window.console) console.warn('preset skipped:', name, err && err.message);
        this.bcIndex = (this.bcIndex + 1) % this.bcNames.length;
      }
    }
    this._giveUpBackground();
    return false;
  };

  // Render one butterchurn frame. A preset that throws while drawing is skipped.
  Visuals.prototype.renderBackground = function () {
    if (!this.bc) return;
    var self = this;
    try {
      withButterchurnGlobals(function () { self.bc.render(); });
      this.badFrames = 0;
    } catch (err) {
      this.badFrames = (this.badFrames || 0) + 1;
      if (window.console) console.warn('preset failed while drawing:', this.bcNames[this.bcIndex], err && err.message);
      if (this.badFrames > 8) { this._giveUpBackground(); return; }
      this.bcIndex = (this.bcIndex + 1) % this.bcNames.length;
      this._loadPreset(0);
    }
  };

  Visuals.prototype._giveUpBackground = function () {
    this.bc = null;
    this.guard = null;
    this.webgl = false;
    this.els.dimmer.style.opacity = '0';
    document.body.classList.add('no-webgl');
  };

  Visuals.prototype.nextPreset = function () {
    if (!this.bc) return;
    this.bcIndex = (this.bcIndex + 1) % this.bcNames.length;
    this._loadPreset(2.5);
  };

  Visuals.prototype._createHydra = function () {
    if (this.hydra || !this.webgl || !this.els.hydra) return;
    try {
      this.hydra = new Hydra({
        canvas: this.els.hydra, detectAudio: false, makeGlobal: false,
        autoLoop: false, width: 960, height: 540, enableStreamCapture: false
      });
      this.setScene(this.sceneKey);
    } catch (err) {
      this.hydra = null;
      document.body.classList.add('no-hydra');
      if (window.console) console.warn('hydra unavailable:', err);
    }
  };

  Visuals.prototype.setScene = function (key) {
    if (!SA.SCENES[key]) return;
    this.sceneKey = key;
    if (!this.hydra) return;
    try { SA.SCENES[key].draw(this.hydra.synth, this.engine.levels); }
    catch (err) { if (window.console) console.warn('scene failed:', err); }
  };

  Visuals.prototype.resize = function () {
    if (!this.bc) return;
    var z = this._size();
    this.els.bg.width = z.w;
    this.els.bg.height = z.h;
    this.bc.setRendererSize(z.w, z.h);
  };

  Visuals.prototype._schedule = function () {
    if (!this.raf) this.raf = requestAnimationFrame(this._frame);
  };
  Visuals.prototype._cancel = function () {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  };

  Visuals.prototype._frame = function (now) {
    this.raf = 0;
    if (!this.running || this.paused || document.hidden) return;
    this._schedule();
    var dt = this.lastFrame ? now - this.lastFrame : 16;
    this.lastFrame = now;
    this.engine.sample(now);
    if (this.bc) {
      this.renderBackground();
      if (this.guard) this.guard.sample(now);
    }
    if (this.hydra && this.hydraVisible) this.hydra.tick(Math.min(dt, 100));
  };

  // Run the animation.
  Visuals.prototype.start = function () {
    this.running = true;
    this.paused = false;
    this.lastFrame = 0;
    document.body.classList.add('visuals-on');
    this._create();
    this._createHydra();
    this._schedule();
  };

  // Draw one frame and stop. Used for "keep it still" and reduced motion.
  Visuals.prototype.still = function () {
    this._cancel();
    this.running = false;
    this._create();
    this._createHydra();
    document.body.classList.add('visuals-on');
    this.renderBackground();
    if (this.hydra) this.hydra.tick(16);
  };

  Visuals.prototype.pause = function () {
    this.paused = true;
    this._cancel();
  };

  Visuals.prototype.resume = function () {
    if (!this.running) { this.start(); return; }
    this.paused = false;
    this.lastFrame = 0;
    this._schedule();
  };

  SA.Visuals = Visuals;
})();

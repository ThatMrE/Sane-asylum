/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* Page controller: gate, dock, Bandcamp slot, and the ward editor. */
(function () {
  'use strict';
  var SA = window.SA;
  var CFG = window.SA_CONFIG || {};
  function $(id) { return document.getElementById(id); }

  /* ---- storage that may be blocked ---- */
  function load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function save(key, val) { try { localStorage.setItem(key, val); } catch (e) { /* ignore */ } }

  /* ---- Bandcamp slot ---- */
  (function bandcamp() {
    var slot = $('bcSlot');
    var id = CFG.bandcampAlbumId;
    if (id && /^\d+$/.test(String(id))) {
      var f = document.createElement('iframe');
      f.title = 'Sane Asylum Presents... on Bandcamp';
      f.loading = 'lazy';
      f.setAttribute('seamless', '');
      f.src = 'https://bandcamp.com/EmbeddedPlayer/album=' + id +
        '/size=large/bgcol=0e1815/linkcol=9fe8c8/tracklist=false/artwork=small/transparent=true/';
      slot.appendChild(f);
      var a = document.createElement('p');
      a.className = 'bc__alt';
      a.innerHTML = '<a rel="noopener" href="' + CFG.bandcampUrl + '">Open on Bandcamp</a>';
      slot.appendChild(a);
    } else {
      slot.classList.add('bc--card');
      slot.innerHTML =
        '<p class="bc__title">Sane Asylum Presents...</p>' +
        '<p>Stream or buy the album on Bandcamp.</p>' +
        '<p><a class="btn" rel="noopener" href="' + CFG.bandcampUrl + '">Listen on Bandcamp</a></p>';
    }
  })();

  /* ---- Source cell ---- */
  if (CFG.sourceUrl) {
    var cell = $('srcCell');
    cell.innerHTML = '';
    var link = document.createElement('a');
    link.href = CFG.sourceUrl;
    link.rel = 'noopener';
    link.textContent = CFG.sourceUrl.replace(/^https?:\/\//, '');
    cell.appendChild(link);
  }

  /* ---- Engine and visuals ---- */
  var engine = new SA.Engine();
  var visuals = new SA.Visuals(engine, {
    bg: $('bg'), dimmer: $('dimmer'), hydra: $('hydra'), hydraWrap: $('hydraWrap'),
    presetName: $('presetName')
  });

  var guardNote = $('guardNote');
  visuals.onGuard = function (active, repeated) {
    guardNote.textContent = active
      ? (repeated ? 'Flash guard: dimmed further.' : 'Flash guard: background dimmed.')
      : '';
  };

  var btnVisuals = $('btnVisuals');
  var btnSound = $('btnSound');
  var btnPreset = $('btnPreset');
  var codeStatus = $('codeStatus');

  function setVisualsButton() {
    var on = visuals.running && !visuals.paused;
    btnVisuals.textContent = on ? 'Pause visuals' : (visuals.running ? 'Resume visuals' : 'Start visuals');
    btnVisuals.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function startVisuals() {
    save('sa:visuals', 'on');
    $('gate').hidden = true;
    if (visuals.running) visuals.resume(); else visuals.start();
    setVisualsButton();
  }
  function stillVisuals() {
    save('sa:visuals', 'still');
    $('gate').hidden = true;
    visuals.still();
    setVisualsButton();
  }

  btnVisuals.addEventListener('click', function () {
    if (visuals.running && !visuals.paused) { visuals.pause(); save('sa:visuals', 'still'); }
    else { startVisuals(); }
    setVisualsButton();
  });
  $('gateOn').addEventListener('click', startVisuals);
  $('gateStill').addEventListener('click', stillVisuals);

  btnSound.addEventListener('click', function () {
    var on = !engine.listening;
    engine.setListening(on);
    btnSound.textContent = on ? 'Sound: on' : 'Sound: off';
    btnSound.setAttribute('aria-pressed', on ? 'true' : 'false');
  });

  btnPreset.addEventListener('click', function () {
    if (!visuals.bc) { startVisuals(); return; }
    visuals.nextPreset();
    if (!visuals.running || visuals.paused) visuals.renderBackground();
  });

  /* ---- Ward editor ---- */
  var codeEl = $('code');
  var patternSel = $('pattern');
  var sceneSel = $('scene');

  SA.PATTERNS.forEach(function (p) {
    var o = document.createElement('option');
    o.value = p.id; o.textContent = p.name; patternSel.appendChild(o);
  });
  Object.keys(SA.SCENES).forEach(function (k) {
    var o = document.createElement('option');
    o.value = k; o.textContent = SA.SCENES[k].name; sceneSel.appendChild(o);
  });
  codeEl.value = SA.PATTERNS[0].code;

  patternSel.addEventListener('change', function () {
    var p = SA.PATTERNS.filter(function (x) { return x.id === patternSel.value; })[0];
    if (p) codeEl.value = p.code;
    codeStatus.textContent = '';
  });
  sceneSel.addEventListener('change', function () { visuals.setScene(sceneSel.value); });

  async function run() {
    codeStatus.className = 'codestatus';
    codeStatus.textContent = 'Starting…';
    var err = await engine.run(codeEl.value);
    if (err) {
      codeStatus.className = 'codestatus codestatus--err';
      codeStatus.textContent = 'Error: ' + (err && err.message ? err.message : String(err));
      return;
    }
    var still = !visuals.running || visuals.paused;
    codeStatus.textContent = 'Running.' +
      (engine.listening ? '' : ' Sound is off; the visuals can still see it.') +
      (still ? ' Visuals are still: use Start visuals to see the room move.' : '');
  }
  $('btnRun').addEventListener('click', run);
  $('btnStop').addEventListener('click', function () {
    engine.stop();
    codeStatus.className = 'codestatus';
    codeStatus.textContent = 'Stopped.';
  });
  codeEl.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
  });

  /* ---- Decide how visuals begin ---- */
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pref = load('sa:visuals');
  if (pref === 'on' && !reduce) startVisuals();
  else if (pref === 'still' || reduce) stillVisuals();
  else { $('gate').hidden = false; document.body.classList.add('visuals-idle'); }
  setVisualsButton();

  // Expose for tests and for poking from the console.
  SA.engine = engine;
  SA.visuals = visuals;
})();

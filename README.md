# Sane Asylum Presents...

A static site for the album *Sane Asylum Presents...*: a Bandcamp player, plus "the ward",
a place to live-code music in the browser and watch the room react.

**Live site:** [https://sane-asylum.netlify.app](https://sane-asylum.netlify.app)

No build step and no dependencies to install. Everything is served as plain files.

## Preview locally

From the repository root:

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000). Netlify publishes the same root (`publish = "."` in `netlify.toml`); there is nothing to compile.

## What is on the page

- **The record.** A Bandcamp player (or a link card until you add the album ID).
- **The ward.** [Strudel](https://strudel.cc/) running in the page. Edit a pattern, press Run.
  A [Hydra](https://hydra.ojack.xyz/) scene beside the editor reacts to it.
- **The background.** [butterchurn](https://github.com/jberg/butterchurn) (Milkdrop in WebGL),
  fed by the same signal.

## Set it up

Edit `assets/js/config.js`:

| Setting | What to put |
| --- | --- |
| `bandcampAlbumId` | The number after `album=` in Bandcamp's **Share / Embed** code. Until set, the page shows a link card. |
| `sourceUrl` | The public repository for this site. **Required by the AGPL** once the site is published. |

The album ID is `2252300793`. The player shows the tracklist: four tracks (Intro - The Band, The Legend;
Brown Suga'; Badlands; Checkmate). The list ends 257px down the player, so the iframe is 272px tall. If tracks
are added on Bandcamp, raise that height in `assets/css/style.css`.

## How the sound and visuals fit together

The Bandcamp player is a cross-origin iframe, so no page script can read its audio.
The visuals therefore do **not** react to the album. They react to Strudel.

Strudel's master output is moved onto one tap node (`assets/js/audio.js`). The tap feeds an
analyser (for Hydra and the page), butterchurn, and a "listen" gain that is **0 by default**.
Visitors watch in silence unless they press Sound, so the ward never competes with the record.

## Things worth knowing

- **Global name clash.** `initStrudel()` overwrites six names that butterchurn's presets use
  (`band`, `bor`, `div`, `mod`, `pow`, `rand`). `visuals.js` swaps butterchurn's versions back in
  around each butterchurn call. Without it, many presets throw.
- **Presets.** 26 of the 29 in the minimal pack are used. Three were left out for being very
  bright (mean 155 to 200 of 255). The list is `EXCLUDED` in `assets/js/visuals.js`.
- **Flash guard.** If the background's luminance swings by 10% or more four times in a second,
  it is dimmed. It approximates the WCAG three-flash rule. It is not a certified test.
- **Motion.** Visuals start only after the visitor chooses. `prefers-reduced-motion` keeps the
  page still until they opt in. Pause is always in the bottom bar.
- **No WebGL.** The page still works: the background and Hydra scene turn off, and the editor and
  sound keep running.

## Not yet verified

- Run on a real GPU and a real phone. All testing so far was in headless Chromium with software
  WebGL (about 13 frames per second there), so real frame rates and the flash guard's behaviour on
  real hardware are untested.
- Audible output. Tests confirm the analyser sees the signal and the Sound switch moves the gain,
  but nobody has listened to it.

## Licences

Copyright (C) 2026 Elliot Roth.

This site is **AGPL-3.0-or-later** because it includes Strudel and Hydra, which are AGPL. See `LICENSE`.

| Part | Version | Licence |
| --- | --- | --- |
| Strudel (`@strudel/web`) | 1.3.0 | AGPL-3.0-or-later |
| Hydra (`hydra-synth`) | 1.4.0 | AGPL-3.0 |
| butterchurn | 2.6.7 | MIT |
| butterchurn-presets (minimal) | 2.4.7 | MIT |

The vendored files in `assets/vendor/` are unmodified builds from jsDelivr, with SHA-256 sums in
`CHECKSUMS.sha256`. Their source is at
[codeberg.org/uzu/strudel](https://codeberg.org/uzu/strudel),
[github.com/hydra-synth/hydra-synth](https://github.com/hydra-synth/hydra-synth),
[github.com/jberg/butterchurn](https://github.com/jberg/butterchurn) and
[github.com/jberg/butterchurn-presets](https://github.com/jberg/butterchurn-presets).

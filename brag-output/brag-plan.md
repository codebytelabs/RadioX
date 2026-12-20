# Brag Plan: RadioX — Internet Radio Player & FM (v2.8.0)

> Produced with `/brag` + `/film-producer` pre-production discipline + `/creative-director` 3-axis critique (Originality · Craft · Product Truth).

## What is this app?
A free, lightweight Chrome extension (`RadioX - Internet Radio Player & FM`, v2.8.0) that streams 40,000+ live online & FM stations directly from your toolbar or Chrome Side Panel with background MV3 playback, Omnibox search (`rx <query>`), 5-band EQ, and 15–120m sleep timer with 15-second fade-out. RadioX adds no ads.

## The angle
Every listener who parks radio streams in browser tabs eventually closes the tab and kills the soundtrack. RadioX turns the entire Chrome browser into a quiet, Signal Dark studio listening console — type `rx jazz` in the address bar, dock it in the Side Panel, close every tab, and the music keeps playing.

## Creative Director 3-Axis Pre-Check
- **Concept (SCAMPER — Eliminate + Combine):** Eliminate the radio tab entirely; combine Chrome's Omnibox, popup, and Side Panel around one persistent MV3 offscreen session.
- **Craft:** Zero stock filler, zero clipped badges, zero fake glowing SaaS fluff. Built directly from `DESIGN.md` tokens (`#0a0a0b` charcoal ground, `#2dd4bf` teal accent, `Outfit` typography) and pixel-clean crops of the real RadioX UI (`popup-01-home.png`, `popup-04-trending.png`, `popup-05-countries.png`) plus real HTML recreations of v2.8.0 interactive flows (Omnibox `rx jazz`, Side Panel dock, 5-band EQ + 7 presets, 15–120m sleep timer with 15s fade-out).
- **Product Truth (grounded copy audit):**
  - Strictly **40,000+ live online & FM stations**, **200+ countries**, **5-band EQ**, **7 presets** (`Flat`, `Bass Boost`, `Treble`, `Vocal`, `Rock`, `Electronic`, `Acoustic`), **15–120m sleep timer with 15s fade-out**, **up to 200 recent tracks + CSV (supporter)**, **`RadioX adds no ads`** (never "10-band EQ", "10 presets", "unlimited", or "zero broadcaster ads").

## Hook (first 2–3 seconds)
A crisp Chrome address bar cuts through the dark canvas: the cursor blinks, **`rx jazz`** types out character by character with subtle key ticks, a literal Omnibox suggestion locks in (`Play: Jazz · United States`), and **Boom** — **"Stop losing music to closed tabs."** lands cleanly and holds.

## User flow worth showing
1. **Entry (`rx jazz` Omnibox):** Type directly into Chrome's address bar and press Enter.
2. **Core Action (Real Signal Dark Popup → Side Panel):** Real `RadioX` Home view appears, cursor hits the teal Play button (`LIVE` lights up), popup expands seamlessly into Chrome's **Side Panel** docked beside a browsing tab while audio stays alive.
3. **Control (5-Band EQ & 15s Sleep Fade):** Switch EQ preset `Flat` → `Bass Boost` → `Rock`, tap `120m` sleep timer, show `15s fade-out` ready badge.

## Outro / punchline
Real `icon256.png` emblem settles dead-center with subtle audio-reactive `#2dd4bf` glow: **`RadioX`** — **`Internet Radio Player & FM`** — **`Add to Chrome — Free`** (`5.0★ Chrome Web Store · Codebyte Labs · v2.8.0`).

## Tone
- **Preset:** `polished` (with `app-store` feature-card clarity)
- **Creative direction:** "Late-night studio listening console: Signal Dark restraint, crisp mechanical precision, confident product demos."
- **Interpretation:** Fast-in, long-hold motion (`power4.out` / `expo.out`). Titles lock dead still once settled. Quiet breathing glow synced subtly to music RMS — never strobing, never bouncy, never frantic.

## Format & Duration
- **Format:** Landscape — `1920×1080` @ `30fps` (dual-purpose hero for website `<video poster="brag.jpg">` and GitHub showcase)
- **Duration:** **`22.0s`**

## Visual identity (verbatim from `DESIGN.md`)
- Background: `#0a0a0b` (`--rx-bg`) · Soft BG: `#0e0e10`
- Surface: `#161618` (`--rx-surface`) · Raised: `#1a1a1e`
- Border: `rgba(255, 255, 255, 0.10)` (scaled slightly for 1080p video clarity)
- Accent: `#2dd4bf` (`--rx-accent`) · Hover: `#5eead4` · Live: `#4ade80`
- Primary Text: `#f4f4f5` · Muted: `#b4b4bc` (high contrast on `#0a0a0b` & `#161618`)
- Display & Body font: `Outfit` (bundled in Hyperframes)
- Strongest visual element: Real Signal Dark popup (`445×646` pure UI crop) + `icons/icon256.png` concentric teal signal emblem

## Audio direction
- **Role:** Warm, steady studio bed with sparse tactile mechanical cues
- **Music:** `happy-beats-business-moves-vol-12-by-ende-dot-app.mp3` (109.96 BPM, 1:58)
- **Music treatment:** Volume `0.28`, clean `0.6s` fade-in, smooth `1.8s` fade-out ending at `22.0s` so the final bell payoff rings cleanly
- **Music cue guidance:** Bundled preset `happy-beats-business-moves-vol-12-by-ende-dot-app.music-cues.md` (109.96 BPM)
  - Strong cue lock #1: **`8.74s`** (`0.99`, `strong_beat`) → Scene 3 Side Panel dock reveal
  - Strong cue lock #2: **`13.11s`** (`0.98`, `strong_beat`) → Scene 4 Studio 5-Band EQ reveal
  - Strong cue lock #3: **`17.47s`** (`0.99`, `strong_beat`) → Scene 5 Final Logo & CTA landing
  - Beat grid windows (every other beat for readable text!): `4.91s, 6.00s, 7.09s` (Scene 2 feature bullets) · `9.83s, 10.93s, 12.02s` (Scene 3 callouts)
- **Audio-reactive treatment:** Subtle. Pre-extracted 30fps RMS curve (`assets/audio-rms.json`) gently breathes the ambient radial teal halo opacity (`0.14–0.24`) and hero emblem glow. No waveform bars, no strobing, no text pulsing.
- **SFX posture:** Sparse, motion-matched, low/medium HF risk only (`keyboard/keypress-*.wav`, `interface/click_003.ogg`, `interface/switch_007.ogg`, `interface/drop_001.ogg`, `impact/impactSoft_medium_001.ogg`, `impact/impactBell_heavy_000.ogg`).

## Storyboard (sum = `22.0s`)

### Scene 1 — Hook: Kill the Radio Tab — `3.8s` (`0.00s – 3.80s`)
Real Chrome Omnibox centered in `#0a0a0b` canvas with subtle teal radial glow. Headline above: **"Stop losing music to closed tabs."** (lands fast by `0.35s`, holds dead still until `3.45s`). Inside Omnibox: `rx jazz` types character-by-character (`0.55s–1.65s`) with randomized keypress ticks. Dropdown suggestion snaps open at `1.80s`: `Play: Test Jazz · United States (jazz, chill)` with `<match>` teal highlight. At `2.85s`, crisp click/Enter accent flashes the row.
- **Sequential/interaction:** Yes — simulated typing (`rx jazz`) + dropdown open + Enter press.
- **Transition:** Clean zoom/morph into Scene 2 (`3.80s`).

### Scene 2 — Reveal: Real Signal Dark Console — `4.94s` (`3.80s – 8.74s`)
Left column: **"Toolbar Radio."** / **`40,000+ Live Stations.`** + 3 concise grounded bullets (`200+ countries & curated shelves`, `Background playback (MV3)`, `RadioX adds no ads`) arriving smoothly and holding long for effortless reading. Right column: pixel-clean real **`popup-01-home.png`** (`445×646`) in a crisp Signal Dark frame (`data-layout-allow-overlap` only where cursor rests). Simulated teal cursor lands on the Play button (`5.55s`), clicks (`5.85s`), flips a small crisp status pill *below* the frame (zero overlap!) to `● LIVE · Close popup, music stays`.
- **Sequential/interaction:** Yes — cursor moves to Play button and clicks; 3 callout lines enter on beat rhythm (`4.91s, 6.00s, 7.09s` — every ~1.09s for comfortable reading).
- **Transition:** **beat-locked: 8.74s** → Scene 3.

### Scene 3 — NEW in 2.8.0: Chrome Side Panel — `4.37s` (`8.74s – 13.11s`)
Full desktop browser frame showing a clean minimal browsing article on the left + **RadioX docked in Chrome's Side Panel** on the right displaying real **`popup-04-trending.png`** smoothly swapping to **`popup-05-countries.png`** (`10.93s`). Top-left header pill **`NEW IN 2.8.0`** + headline **`Open in side panel.`** Bottom feature chips (well separated, zero clipping): `Live sync across views` · `Responsive 320–600px` · `Up to 200 track log (supporter)`.
- **Sequential/interaction:** Yes — Side Panel slides open from right at `8.74s`; view swaps from Trending to Countries at `10.93s`.
- **Transition:** **beat-locked: 13.11s** → Scene 4.

### Scene 4 — Studio Controls: 5-Band EQ & 15s Sleep Fade — `4.36s` (`13.11s – 17.47s`)
Left card: Interactive **5-Band Custom Equalizer** (`60 · 230 · 910 · 3.6k · 14k Hz`) with real **7 presets** (`Flat`, `Bass Boost`, `Treble`, `Vocal`, `Rock`, `Electronic`, `Acoustic`). Sliders animate cleanly from `Flat` → `Bass Boost` (`13.64s`) → `Rock` (`15.29s`). Right card: **Sleep Timer** (`Off · 15m · 30m · 45m · 60m · 90m · 120m`) — cursor clicks `120m` (`14.73s`), arming **`15s fade-out enabled`**. Crisp heading above: **`Shape the sound. Sleep on cue.`**
- **Sequential/interaction:** Yes — preset chips switch with toggle SFX; 5 vertical EQ faders glide smoothly; `120m` chip activates.
- **Transition:** **beat-locked: 17.47s** → Scene 5.

### Scene 5 — Payoff & CTA — `4.53s` (`17.47s – 22.00s`)
Clean symmetrical Signal Dark stage. Real **`icon256.png`** emblem arrives dead-center with soft audio-reactive `#2dd4bf` halo (`impactBell_heavy_000.ogg` at `17.47s`). Wordmark **`RadioX`**, subtitle **`Internet Radio Player & FM`**, single quiet row of facts (`5.0★ Chrome Web Store · 40,000+ Stations · RadioX adds no ads`), and solid teal CTA pill **`Add to Chrome — Free`** (`Codebyte Labs · v2.8.0`). Completely settled from `18.30s` to `22.00s` (**3.7s hold!**) so the final frame reads effortlessly and serves as an iconic poster.

## Share copy (draft)
Stop losing your soundtrack to closed browser tabs. RadioX 2.8.0 streams 40,000+ live stations from your Chrome toolbar or Side Panel — Omnibox search (`rx jazz`), 5-band EQ, 15–120m sleep timer with 15s fade-out, and RadioX adds no ads.

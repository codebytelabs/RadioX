# Hyperframes Composition Brief: RadioX 2.8.0

## Objective
Create a polished, studio-grade 22-second launch hero video for **RadioX - Internet Radio Player & FM (v2.8.0)** to preview locally before embedding on GitHub and the landing website.

## Output
- Composition directory: `brag-output/composition/`
- Rendered video: `brag-output/brag.mp4`
- Poster image: `brag-output/brag.jpg` (baked as frame 0 of `brag.mp4`)
- Format: landscape — `1920×1080` @ `30fps`
- Duration: `22.0s`

## Source Material
- Project root: `/Users/vishnuvardhanmedara/Downloads/RadioX-ChromeExt`
- Primary files referenced: `DESIGN.md`, `manifest.json`, `src/lib/eqPresets.ts`, `src/sections/SettingsSheet.tsx`, `src/App.tsx`, `docs/screenshots/01-home.jpg`, `04-trending.jpg`, `05-countries.jpg`, `icons/icon256.png`
- Assets already copied locally into `brag-output/composition/assets/`:
  - `images/icon256.png`, `images/icon128.png`
  - `images/popup-01-home.png`, `images/popup-04-trending.png`, `images/popup-05-countries.png` (pure `445×646` Signal Dark popup crops, zero outer void!)
  - `music/happy-beats-business-moves-vol-12-by-ende-dot-app.mp3`
  - `sfx/interface/{click_003,switch_007,drop_001}.ogg`
  - `sfx/impact/{impactSoft_medium_001,impactBell_heavy_000}.ogg`
  - `sfx/keyboard/keypress-{001,004,009,014,019,024}.wav`
  - `audio-rms.json` (30fps smoothed RMS envelope for subtle glow modulation)

## Grounded Copy (Must Be Accurate)
- `RadioX` / `Internet Radio Player & FM` / `v2.8.0` / `Codebyte Labs`
- `40,000+ live stations` / `200+ countries`
- `rx jazz` (Chrome Omnibox keyword `rx`)
- `Open in side panel` / `Live sync across views`
- `5-band EQ` · `7 presets` (`Flat`, `Bass Boost`, `Treble`, `Vocal`, `Rock`, `Electronic`, `Acoustic`)
- `15–120m sleep timer` · `15s fade-out`
- `RadioX adds no ads`
- `5.0★ Chrome Web Store`
- `Add to Chrome — Free`
- **BANNED copy:** "10-band EQ", "10 presets", "unlimited track history", "zero broadcaster ads", "HLS", "favorites sync", "Streamline your workflow"

## Visual Identity (LOOK line)
- Ground `#0a0a0b` (`--color-ground`), Soft `#0e0e10`, Surface `#161618`, Raised `#1a1a1e`, Primary Ink `#f4f4f5` (`--color-ink`), Secondary `#b4b4bc`, Accent `#2dd4bf` (`--color-accent`), Hover `#5eead4`, Live `#4ade80`, Display & Body font `Outfit` (`--font-display`, bundled in Hyperframes).
- Dark ground uses solid `#0a0a0b` + soft radial `#2dd4bf` glow at `15–22%` opacity (no full-screen banded linear gradients).
- Root declares `data-composition-variables` for `color-ground`, `color-ink`, `color-accent`, and `font-display`.

## Audio & Beat Locks
- Track `10`: `happy-beats-business-moves-vol-12-by-ende-dot-app.mp3` (`data-volume="0.28"`, `data-fade-in="0.6"`, `data-fade-out="1.8"`)
- SFX on non-overlapping ascending lanes `11+`
- Strong cue locks:
  - `// beat-locked: 8.74s` — Scene 3 Side Panel docks
  - `// beat-locked: 13.11s` — Scene 4 EQ studio rack arrives
  - `// beat-locked: 17.47s` — Scene 5 logo payoff & bell hit
- Audio-reactive: `audio-rms.json` subtly modulates `.ambient-halo` opacity/scale synchronously inside timeline via `renderRms(t)` helper (NO waveform bars, NO strobing, NO text scaling).

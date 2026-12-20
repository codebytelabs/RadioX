# RadioX 2.8.0 — Gold Master RC Report

**Package:** `store-assets/radiox-cws-2.8.0.zip` (**685 KB**, includes 10 native `_locales/` packs, root `manifest.json`)  
**SHA-256:** `05db9ad30ef5cf3519f64bea190211d3a5d5d41859a68ba859436ad80604f0bd`  
**Locales (10):** `en`, `ja`, `es`, `de`, `fr`, `pt_BR`, `ko`, `zh_CN`, `it`, `ru` (auto browser locale + live Settings switcher)  
**Base:** `bf6ccba` + local `2.7.0` working snapshot (nothing committed, pushed, or submitted)  
**Toolchain:** Node `v22.20.0`, npm `10.9.3`, zero new npm dependencies

---

## Manifest & Permissions Diff vs. `2.7.0`

- `version`: `2.7.0` → **`2.8.0`** (synced across `manifest.json`, `package.json`, and both root entries in `package-lock.json`)
- `description`: `... 100% ad-free.` (125 chars) → **`Free internet radio player for Chrome. 40,000+ live online & FM stations. Background play, EQ, sleep timer. RadioX adds no ads.`** (127 / 132 chars)
- `permissions`: added **`"sidePanel"`** (no `"tabs"` permission added; host permissions unchanged)
- `side_panel`: added **`{ "default_path": "sidepanel.html" }`**
- `minimum_chrome_version`: `109` → **`116`** *(requires owner approval before CWS submission; needed for `chrome.sidePanel.open` and `chrome.runtime.getContexts`)*

---

## Automated Verification Summary

| Check | Result |
| :--- | :--- |
| `npm test` (`tests/*.test.mjs`) | **35/35 pass**, 0 fail, 0 skipped |
| `npm run build` (`tsc -b && vite build`) | **Exit 0** (1.99s); emits `popup.html`, `sidepanel.html`, `offscreen.html`, `welcome.html`, `background.js`, `offscreen.js`, `manifest.json`, `icons/*`, `assets/*` |
| `npm run lint` (fixed missing bin path) | **23 → 16 errors** (**-7 errors, 0 new error files**) vs. `tests/fixtures/baseline.json` |
| `git diff --check` | **Exit 0** (no whitespace/EOF errors) |
| `unzip -t store-assets/radiox-cws-2.8.0.zip` | **No errors detected**; all manifest-referenced files verified on extracted archive |

### Key Measured Traces (Loopback Fixture Server)
- `/icy.mp3`: `clientBytesRead=1073`, `activeAfterTitle=0`, zero probes after `PAUSE`
- `/icy-empty.mp3`: bounded at `98400` bytes (`<= 98304` examined), aborted & cancelled cleanly
- `/icy-hung.mp3`: aborted cleanly at timeout (`257–261ms` test config; `3000ms` prod default), `activeConnections=0`

---

## Tickets Shipped in Local RC

- **RX-00** — Baseline recorded (`tests/fixtures/baseline.json`), `npm run lint` fixed, loopback HTTP fixture server + synthetic Chrome mock (`tests/fixtures/`).
- **RX-01** (`background.js`, 14 tests) — Hydration & `playbackId` contract, update-safe `onInstalled` (preserves `volume: 0`, `queueIndex`, recents, custom stations, track log, supporter flags), single in-flight offscreen creation with `clients.matchAll` fallback, canonical command routing (`chrome.commands` + `MEDIA_COMMAND`), XML-escaped race-free Omnibox.
- **RX-02** (`offscreen.js`, 9 tests) — Full session/attempt cancellation & `<audio>` unload on pause/stop/switch/error, Media Session → worker routing, bounded single-flight ICY sampler (6s initial, ≥25s interval, 3s timeout, 96 KiB cap, disables cleanly on missing header / 1-conn 503).
- **RX-03** (Support/Copy, 4 tests) — Unified `isSupporterActive` & `isValidSupporterCode`, honest copy across UI/README/welcome/store-site/store-assets (`up to 200 recent tracks`, `5-band EQ`, `7 presets`, `RadioX adds no ads`), neutral `Review RadioX` prompt matching Signal Dark, removed fake submit from `store-site/feedback.html`.
- **RX-04** (UI/Side Panel, 3 tests) — Responsive `sidepanel.html` sharing the same React bundle & live worker state, header **"Open in side panel"** button with pre-resolved `windowId` user gesture, popup-only engagement counters, `:focus-visible` outlines, safe global shortcut guard, cleared all 7 pre-existing ESLint errors in `useChromeStorage.ts`.
- **RX-05** (Sleep Fade, 5 tests) — 120m option, persisted `{ timerId, stopAt }` deadline surviving worker restart, legacy `sleep-timer` alarm migration without extension, separate `fadeGainNode` 15s linear ramp (never mutates user volume), station switch preserves armed deadline.

---

## Local Manual Browser QA Checklist (Load `dist/` in Chrome)

1. Open `chrome://extensions` → Developer mode → Load unpacked → select **`dist/`** (or test same-ID upgrade by replacing the unpacked `2.7.0` directory contents with the extracted zip contents and clicking **Reload**).
2. **M1 (Install/Update):** Clean install opens `welcome.html` once; update preserves `volume: 0`, favorites, recents, queue/index, custom stations, track log, and supporter flags without opening `welcome.html` or autoplaying.
3. **M2/M4 (Playback & Network):** Play a live station → DevTools offscreen Network tab confirms zero ongoing stream/ICY requests after **Pause** and **Stop**.
4. **M3 (Cold Worker):** Close devtools, let service worker go idle, test keyboard Media Play/Pause & Next/Prev keys.
5. **M5 (Omnibox):** Type `rx jazz` (or any station with `&`) in Chrome address bar → verify clean text and instant playback on Enter.
6. **M6 (Supporter):** Verify `RADIOX-SUPPORTER` unlocks both Settings & Tracks (`up to 200 recent tracks`) and CSV exports all available rows.
7. **M7 (Side Panel):** Click header **"Open in side panel"**, resize narrow (`~320px`) to wide (`600px`), pause/favorite in one view and confirm the other updates live; close both and confirm audio stays playing.
8. **M8 (Sleep Fade):** Test **120m** option visible, and verify fade-out / cancel mid-fade restores original user volume.
9. **M9 (Before CWS Submit):** Owner sign-off on Chrome `116` floor, upload the 5 marketing cards (`real-1-home.jpg`…`real-5-countries.jpg`), `marquee-1400x560.jpg`, and `promo-small-440x280.jpg`, and paste synced copy from `store-assets/LISTING.md`.

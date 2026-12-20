# RadioX Gold Master — Burst Development Master Plan

> **For burst developers:** This file is the proposed spec and implementation plan. Read the release decision, shared contracts, and your ticket before editing. Use test-first implementation, one reviewable change per ticket, and a disposable browser profile for MV3 tests. This document does not authorize implementation, a dependency install, a merge, or a store submission.

- **Goal:** Make RadioX a reliable, free background radio player worth keeping installed, then give it one measured distribution push without taking on a backend or a recurring operating cost.
- **Architecture:** The MV3 service worker owns commands and persisted player state. One offscreen document owns audio, transport, EQ, and metadata. The popup and side panel are views of the same session, not separate players.
- **Stack:** React 19, TypeScript, Vite, Web Audio, Chromium MV3. Node 22.12+ on the Node 22 line for release builds. No new dependencies in the committed burst scope.
- **Inputs:** [Growth & Distribution Playbook](RadioX-Growth-and-Distribution-Playbook.md), [Market Audit & ROI Plan](RadioX-Market-Audit-and-ROI-Plan.md), [RadioX design system](../DESIGN.md).

## 1. Release decision

**Recommended: build a patch that can ship on its own, then earn the `2.8.0` release with Side Panel. Submit only one by default.** A listener updating should keep their data, a paused station should stop downloading, and the supporter offer should describe what a tip actually unlocks. Fix those regardless of whether the feature sprint finishes.

| Cut | What ships | Rule |
| --- | --- | --- |
| `2.7.1` — fallback release candidate | Upgrade safety, worker/media controls, Omnibox, bounded metadata and pause cleanup, supporter/review/listing copy fixes. Popup only. | Keep this cut independently testable. If Side Panel misses the deadline or the browser floor decision isn't approved, submit this cut after the owner approves it. |
| `2.8.0` — Gold Master | All patch work plus Chrome Side Panel. Include the 15-second sleep fade and 120m option **only** if the time and verification gates pass together. | The panel must open from a user click and preserve playback and controls across both views. Do not trade the patch or release QA for a feature. |
| Separately approved follow-ons | HLS, opt-in favorites sync, supporter history without an app cap, accent themes, visualizer, font cleanup. Specs below. | Do not start these on the burst clock or advertise them before they ship. Prioritize supporter history first if feedback confirms the need, otherwise prioritize HLS if a verified station sample shows meaningful coverage. |
| Distribution | Verified store copy/assets, one focused launch wave, Edge only if its actual package passes. | Do not hold Chrome for Edge, Firefox, localization, or a badge. |

**Alternatives considered:** Patch-only is cheapest and is the fallback, but doesn't add a reason to keep RadioX open. The full audit bundle in one cut puts stream lifecycle, data migration, sync conflict handling, and browser compatibility on the same release path. ExtensionPay adds payment/support obligations without evidence of repeat demand. Keep the existing optional tip flow; no ads, account, checkout integration, analytics SDK, new backend, or Firefox port in this burst.

## 2. Facts at kickoff

| Source | What the checkout or audit says | Planning consequence |
| --- | --- | --- |
| `bf6ccba` plus local work in progress | Git `HEAD` is the `2.6.1` release commit; the working tree and checked package report `2.7.0`. The two audit docs, `welcome.html`, review component, and several store assets are local/uncommitted. | Confirm what's published in the dashboard and what local changes belong to `2.7.0`. Capture that exact source as a reviewed base before splitting work. Do not start from bare `HEAD`, flatten someone else's changes, or use generated files as source. |
| [`background.js`](../background.js#L63-L102), [`manifest.json`](../manifest.json#L70-L76) | `onInstalled` overwrites recents, volume, queue and index. The manifest says Chrome 109, but offscreen lookup uses `runtime.getContexts` (Chrome 116). | Preserve data on update and prove the browser floor, rather than assuming the manifest is an accurate compatibility claim. |
| [`offscreen.js`](../offscreen.js#L517-L602), [`usePlayer.ts`](../src/hooks/usePlayer.ts#L50-L146) | ICY keeps a second stream open; pausing the audio doesn't cancel it. Resuming can depend on a document that Chrome has already closed. Player hooks initialize partly from storage and don't listen for all changes. | Fix the shared playback lifecycle before adding another UI surface. |
| [`useTrackLog.ts`](../src/hooks/useTrackLog.ts#L20-L45), [`support.ts`](../src/lib/support.ts#L79-L90), [`background.js`](../background.js#L469-L520) | Free history shows the latest **50**; the stored buffer is **200** for everyone. Supporter CSV already exists. | Correct “unlimited” now. Don't try to achieve it by removing `.slice()` from a growing `storage.local` array. |
| [`radioApi.ts`](../src/lib/radioApi.ts#L57-L74), [`offscreen.js`](../offscreen.js#L234-L341) | HLS is excluded in discovery and in the resolver/playback path. Vite does not bundle the current classic script in `offscreen.html`. | A complete HLS feature needs a packaged engine and a runtime fallback, not a directory filter change. |
| Earlier audit and dashboard notes | 30 → 52 active users, 5.0★/11 ratings, one reported tip; rank and conversion figures are historical snapshots with different sources/windows. | Refresh the actual baseline at kickoff. A tip is a useful qualitative signal, not a conversion estimate, a revenue forecast, or evidence of a market ceiling. |

**Planning baseline:** `npm run build` passed on a scratch copy of the working source with the existing dependencies. It warned about the classic offscreen script and large chunks. `npm run lint` couldn't find `eslint` via the local npm bin path; invoking the installed ESLint directly found 23 errors across 14 files. The pre-existing working diff also has trailing blank lines in `background.js` and `src/lib/support.ts`. No extension runtime or live dashboard was tested for this plan. RX-00 rechecks the commands from a clean install and records the real baseline before feature work.

## 3. Scope, ownership, and cutoff

The proposed **8–10 engineering person-hour** cap covers implementation, integration, and release QA combined, not 8–10 hours per developer. Reserve another 60–90 minutes of publisher time for dashboard work, excluding store review delays. Estimates are budgets, not promises.

| ID | Owner / budget | Delivers | Blocked by |
| --- | --- | --- | --- |
| [RX-00](#rx-00--freeze-the-base-and-release-checks) | Lead · 0.75h | Reviewed 2.7.0 source base and executable test fixtures/checks | — |
| [RX-01](#rx-01--preserve-data-and-restore-worker-commands) | Worker · 1.5h | Safe updates, media/worker controls, literal Omnibox text | RX-00 |
| [RX-02](#rx-02--close-streams-when-paused-and-bound-icy) | Audio · 1.5h | One current session and no stream work while paused | RX-00; integrate with RX-01 |
| [RX-03](#rx-03--honor-the-existing-supporter-offer) | Product/copy · 1h | Existing tip unlock and export work; claims and review prompt are honest | RX-00 |
| [RX-04](#rx-04--dock-the-existing-player) | UI · 2h | Chrome Side Panel using the same app and state | RX-00 for layout; RX-01/RX-02 for end-to-end acceptance |
| [RX-10](#rx-10--cut-and-verify-the-package) | Lead/QA · 2h reserved | Verified RC zip and release evidence | Patch: RX-01–03; Gold: patch + RX-04 |
| [RX-05](#rx-05--fade-at-the-end-of-a-sleep-timer) | Audio · up to 1.25h stretch | 120m option and 15-second fade, without changing stored volume | RX-01/RX-02; must not consume RX-10 budget |
| [RX-11](#rx-11--publish-one-measured-launch-wave) | Publisher · 60–90m | Approved store update, conditional Edge, one launch wave | RX-03 for assets/copy; RX-10 and owner approval for submission |

**Dispatch order:** After RX-00, run worker, audio, product/copy, and panel layout in parallel. Keep a patch checkpoint once RX-01–03 and their integrated smoke pass; keep panel work out of that checkpoint. At **7 engineering person-hours consumed**, freeze scope and select the candidate for final QA: take Gold only if the Side Panel acceptance is already green; otherwise take patch. An unfinished fade goes back to the queue. If the patch has a data-loss or playback blocker at the cap, ship neither and report the blocker instead of widening the sprint.

**Write ownership:** Worker owns `background.js`; audio owns `offscreen.js`; UI owns `App.tsx`, `usePlayer.ts`, `useChromeStorage.ts`, `main.tsx`, and styling for RX-04. Product/copy owns Settings and Recent copy, supporter UI, and store docs during RX-03. Lead owns manifest/package/lockfile and packaging. RX-05 may need both worker and UI files; the audio owner supplies its narrow changes for those owners to integrate after the patch cut. Review overlapping changes in order rather than letting two branches redesign the same file.

**Per-ticket evidence:** Add the failing regression first; run `node --test tests/<ticket-file>.test.mjs` where a deterministic fixture exercises the boundary; implement the minimum fix; rerun the test and the named browser row in §5. Tests under `tests/` are proposed, not existing. Hand back changed files, exact commands/results, a browser/profile/version note, and remaining risks. Commit by ticket if authorized; hand off without merging or publishing.

**Dispatch brief:** “Implement `RX-XX` from `docs/RadioX-Burst-Master-Plan.md` on the approved base. Own only the listed files and keep the shared contract. Stop at your budget or at an unresolved blocking decision. Return the failing/passing regression evidence and anything QA must rerun after integration.”

## 4. Technical spec and build cards

### RX-00 — Freeze the base and release checks

- [ ] Confirm live version/item ID and identify the approved `2.7.0` source snapshot. Record its commit and compare the supplied zip's manifest and file list. Capture existing local changes deliberately; exclude credentials and generated artifacts.
- [ ] In a clean worktree run `npm ci`, `npm run build`, and `npm run lint`; check `git diff --check` against the release base. Pin the Node/npm versions in the evidence. Record any existing lint violations by file/rule; require no new violations and an explicit lead sign-off for unchanged baseline failures. Fix broken npm bin resolution first; a missing lint executable is not a pass.
- [ ] Set up `tests/fixtures/` with synthetic station and upgrade data, and a loopback fixture server for a small playable MP3/AAC sample, direct/redirect/PLS URLs, ICY interval changes and delayed responses. Use owned or redistributable fixtures. Add a small `node:test` seam around the existing extension message handlers with controlled Chrome APIs, clock, and network calls; don't add a browser test package for this sprint.
- [ ] Record a same-ID browser update procedure: run the approved `2.7.0` artifact unpacked from a **fixed path** in a throwaway profile, seed non-default data, replace the files with the RC **at the same path**, then reload and confirm a real `onInstalled` event with `reason: 'update'`. Do not use remove/reinstall as migration evidence.

### Shared playback contract — RX-01/RX-02/RX-04/RX-05

- Keep one player per browser profile. Worker commands (`PLAY`, `PAUSE`, `RESUME`, `STOP`, skip, and media keys) use the same paths, and no UI constructs its own audio element. `GET_STATE` returns committed station, queue/index, volume, now-playing, and playing status; `isPlaying: true` means the active offscreen session reported audible playback, not that a Play command was sent.
- The worker assigns a `playbackId` when starting or resuming a station, sends it in the `PLAY` data, and retains it across worker restarts. Offscreen echoes it with `STATUS` and `NOW_PLAYING`. Offscreen owns a cancellable attempt within that session for candidate resolution, retries, and metadata. Invalidate the active generation on pause/stop or a new Play. Ignore stale callbacks in both contexts, even if they refer to the same station/URL.
- Pause and Stop tear down transport. Both retain station, queue and user volume; Stop clears now-playing, Pause may retain the last known title. Resume reconnects at the live edge using the selected station and current EQ/volume; it does not add a second recent/listen/notification for the same play. Browser restart does not autoplay from a stale stored `isPlaying`. On a missing receiver, timeout, or exhausted candidates, report failure instead of leaving a false playing badge or a permanent spinner.

### RX-01 — Preserve data and restore worker commands

**Files:** `background.js`, `tests/worker.test.mjs`. **Consumes:** shared playback contract. **Produces:** idempotent initialization, canonical worker commands and state, safe Omnibox descriptions.

- [ ] Initialize only absent keys on fresh install; open `welcome.html` on `install` only. Update never resets volume (including `0`), settings, favorites, custom stations, recents, queue/index, track log, or either legacy supporter flag. Close stale offscreen if needed, reconcile *transient* state/badge to stopped if no matching player survives, and retain the resume selection. Do not run an install migration for Chrome update or other reasons.
- [ ] Hydrate before processing commands/messages that need player state. Use one in-flight offscreen creation; use `getContexts` when available, and a `clients.matchAll` check against the offscreen document URL on the legacy 109–115 path. Route `toggle-play`, `stop-playback`, and next/previous through the same commands as the popup. A stopped worker or absent offscreen context is an expected case, not a keepalive problem.
- [ ] Omnibox: XML-escape every station-supplied text segment before interpolating only the extension's `<match>` and `<dim>` tags. Cancel or ignore older queries; invalid directory rows or unavailable networks return no suggestions. Keep selecting a station suggestion working.
- [ ] **RED → GREEN:** `update_preserves_volume_zero_and_queue_index`, `install_welcomes_once`, `cold_worker_toggles_existing_session`, `resume_without_offscreen_reconnects_once`, `concurrent_play_creates_one_document`, `omnibox_renders_literal_ampersand_and_tags`. Browser rows M1, M3 and M5.

### RX-02 — Close streams when paused and bound ICY

**Files:** `offscreen.js`, `tests/audio-lifecycle.test.mjs`, fixture server from RX-00. **Consumes:** shared playback contract; coordinate command wiring with RX-01. **Produces:** one active transport, cancellable metadata and retry lifecycle.

- [ ] On pause/stop/switch/error, cancel the previous attempt, metadata timer/read, and retry/stall timers; unload the media source (`pause` alone is not sufficient for live network I/O). Route Media Session play/pause through the same worker commands. Preserve direct MP3/AAC/redirect/playlist failover and 5-band EQ. Assert the current attempt after each awaited probe before assigning candidates or updating state.
- [ ] Replace continuous ICY reads with a bounded sampler: one in-flight metadata fetch per session, first probe about **6s** after audible playback, then at least **25s** between completed attempts. Stop after the first usable title, **3s**, or **96 KiB** of body data examined, whichever comes first. Abort and cancel the body on every exit, including missing/invalid `icy-metaint`. Do not retry immediately on a missing header; if the station rejects the additional connection, stop probing for that session. No title is better than interrupted audio. Do not start ICY for HLS later.
- [ ] **RED → GREEN:** `pause_leaves_zero_stream_or_metadata_requests`, `empty_or_hung_icy_is_bounded`, `switch_rejects_late_metadata_and_retries`, `resume_live_edge_keeps_eq_and_volume`, `single_connection_station_keeps_playing`. Browser rows M2–M4. Save a five-minute request/byte trace on one local ICY fixture before and after; assert no continuing second stream and no stale title from a previous station. Don't publish a universal bandwidth-savings percentage.

### RX-03 — Honor the existing supporter offer

**Files:** `src/lib/support.ts`, `src/sections/SettingsSheet.tsx`, `src/sections/RecentList.tsx`, `src/components/ReviewPromptBanner.tsx`, `README.md`, `store-site/`, `store-assets/`. **Produces:** one entitlement outcome and copy that matches the release.

- [ ] Recognize either existing local supporter flag and the current shared, case-insensitive honor-system code. Verify Settings and Tracks agree on unlock and the existing CSV export opens with all available rows. Ordinary listening, favorites, EQ, and sleep remain free. Do not add billing code or surface payment data in test evidence.
- [ ] Patch copy: **“Supporters can view and export up to 200 recent tracks.”** Free remains latest 50 displayed. Do not claim unlimited, 10-band EQ, 10 presets, 120m/fade (unless RX-05 ships), guaranteed station availability, or no commercials inside broadcaster streams. Release copy should be “RadioX adds no ads” and set expectations that titles appear when the station supplies usable metadata.
- [ ] Keep any review ask neutral and dismissible (`Review RadioX`, not `Rate 5★`); no reward, tip linkage, or rating gate. Keep existing thresholds/frequency or omit the nudge if policy or Edge compatibility isn't clear. Preserve first-install pin help and verify feedback is optional and correctly described.
- [ ] **RED → GREEN:** `legacy_entitlement_flags_unlock_the_same_ui`, `free_sees_50_supporter_exports_200`, `review_dismissal_persists`. Use the packaged browser for the UI check if no existing component test seam covers it; browser rows M1, M6, M9. Publisher privately confirms both tip pages deliver the existing code and thanks the first supporter; no dashboard changes by developers.

### RX-04 — Dock the existing player

**Files:** `src/App.tsx`, `src/main.tsx`, `src/index.css`, `src/hooks/usePlayer.ts`, `src/hooks/useChromeStorage.ts`, proposed `sidepanel.html`; lead integrates `manifest.json` and `vite.config.ts`. **Consumes:** canonical worker state. **Produces:** `App` surfaces `popup` and `sidepanel` using the same sections.

- [ ] Keep toolbar popup as the default. The header offers **“Open in side panel”** only on a supported build; call `chrome.sidePanel.open({ windowId })` directly from its click using a window ID resolved before the gesture. Don't auto-dock, change toolbar action behavior, or request `tabs` for this. Use `side_panel.default_path` with the shared Vite React entry and the `sidePanel` permission. Allow only after the owner approves the proposed floor change from 109 to **116** for the Gold build. Patch keeps 109 only with a passing legacy runtime check; no silently raising it.
- [ ] Preserve the 400×580 popup and `DESIGN.md` identity. Panel fills available height; test at **320, 400 and 600px** width, no app-level horizontal scrolling, one vertically scrolling content region, player controls always reachable. Allow existing shelves their intended horizontal scroll. Keyboard, focus-visible, dialog Escape, contrast, and reduced-motion behavior must work; global media shortcuts must not steal keyboard input from search, buttons, sliders, or dialogs.
- [ ] Initialize and refresh both views from worker state plus change notifications. Pause, station/title, queue, and volume updates from one view or media keys reach the other without reopening; saved changes converge via worker-backed refresh. Closing either or both views must not affect audio. Keep current popup-only engagement counters/prompt behavior; mounting a second or long-lived view must not multiply counters.
- [ ] **RED → GREEN:** `second_surface_reflects_worker_state_and_saved_edits`; browser-verify direct user gesture, unsupported API fallback and keyboard behavior (M7). Capture popup and narrow panel evidence. If any open or shared-state gate fails at freeze, cut RX-04 entirely, including manifest and listing claims.

### RX-05 — Fade at the end of a sleep timer

**Files:** `background.js`, `offscreen.js`, `src/hooks/useCustomStations.ts`, `src/hooks/usePlayer.ts`, `src/sections/SettingsSheet.tsx`, `tests/sleep.test.mjs`. **Consumes:** worker command/attempt IDs. **Produces:** one deadline per profile and one cancellable ramp.

- [ ] Keep current presets and add **120m**. Define the timer label as the stop deadline. Persist `{ timerId, stopAt }` in local storage; `GET_SLEEP_TIMER` returns that deadline as `scheduledTime`. Schedule a wake-up at deadline minus **15s** plus a deadline alarm as a hard-stop fallback. Reconcile on worker start, migrate an existing `sleep-timer` alarm without extending its deadline, and ignore obsolete alarm IDs. Issuing Off or replacing the timer cancels its old fade and restores effective gain.
- [ ] Ramp a separate offscreen gain multiplier to zero over the time remaining to `stopAt`; do not persist the ramp as volume or EQ. Volume changes during fade still obey the multiplier. At deadline, stop the active playback and clear timer state, even if the fade alarm ran late. If there is no active player, clear without starting it. A station switch or pause/resume does not reset the armed deadline; only the current playback can ramp. Enforce at next wake if the browser/device was asleep; no exact wall-clock guarantee while suspended.
- [ ] **RED → GREEN:** `sleep_deadline_survives_worker_restart`, `late_alarm_never_extends_deadline`, `cancel_during_fade_restores_volume`, `station_switch_does_not_reset_deadline`. Browser row M8. If any case fails, keep the patch timer unchanged and omit the copy claims.

### RX-06 — Play HLS stations (follow-on; requires package approval)

**Owner / seams:** Audio with build lead; `offscreen.js`, `offscreen.html`, `vite.config.ts`, `package*.json`, `src/lib/radioApi.ts`, `src/sections/AddStationDialog.tsx`. Blocks on RX-01/02, and a signed-off dependency spike. The spike ends with measured deltas and a go/no-go, not a half-enabled discovery filter.

- [ ] Prove audio-only HLS in the **packaged MV3 extension** with a locally bundled, pinned `hls.js` version (MSE path; use native only where capability and audible output are verified). Compare audio graph/EQ and compressed package size to the direct-stream baseline; target ≤200 KiB extra compressed in the offscreen entry and no HLS dependency in the popup entry. A limit miss requires a separate decision. No CDN script, MV3 policy workaround, or new permission. Confirm existing browser CSP with the chosen local build/worker configuration.
- [ ] Classify via URL path (`.m3u8`, case-insensitive), applicable station hint, or recognized HLS playlist MIME after redirect; treat `.m3u`/`.pls` wrappers and HLS manifests differently. Carry format with candidate URL internally, keep known direct streams preferred, and bound manifest/start/candidate failure within the existing player timeout or report a clear failure. Open only HTTP(S) station resources. Support unencrypted public streams; no credentials, DRM work, or geo-restriction workarounds.
- [ ] Destroy HLS on pause/stop/switch/failed candidate, including manifest and segment requests. Do not add ICY reads or promise titles for HLS in this cut. Only remove the runtime HLS exclusion once resolver, player, and custom URL type are tested; no bulk catalog rebuild is required.
- [ ] **Acceptance:** public-style loopback HLS master/variant with relative segments, MIME redirect, malformed manifest → direct fallback, two rapid station switches, no requests after pause, and audible EQ/volume in Chrome Stable. Check a small lawful station sample before listing named stations. Edge gets its own compatibility result.

### RX-07 — Sync public favorites by opt-in (follow-on)

**Owner / seams:** Storage + UI; worker favorite handlers, `src/hooks/useChromeStorage.ts`, Settings and privacy copy. Blocks on RX-01 and publisher privacy approval; use at least two browser profiles with sync enabled for release evidence.

- [ ] Local `favorites` remains the immediate read model and writable offline. Default Off; Settings explicitly says **“Sync Radio Browser favorites with this browser profile.”** Sync only verified public Radio Browser IDs, one versioned `rx:fav:v1:<uuid>` item with `present: boolean` per ID, never complete station objects, station/custom URLs, settings, supporter flags, recents, or listening history. Hydrate through the existing batch ID lookup and retain locally known metadata/placeholder if the lookup is down.
- [ ] On enabling, read the remote snapshot and merge by ID; seed existing eligible local favorites only when there is no remote record for the ID. A remote `{ present: false }` takes precedence over an old local row at bootstrap. Track dirty local changes separately; don't echo storage-change events back to sync. Last accepted browser-sync write wins **for the same ID**; edits to distinct IDs must survive. Retry rejected writes with bounded backoff and show “saved on this device; sync pending” rather than losing data. Disabling sync stops writes and remote application; retains the local copy and doesn't erase already synced records.
- [ ] Keep tombstones in this version; don't auto-expire removals on an offline device. Budget ≤**300** v1 sync records including removals and ≤**70 KiB** to stay below `storage.sync` item/total limits; batch import/write operations. On cap/quota, new changes remain local and UI reports partial sync; keep existing IDs editable. Never silently drop saved local rows to meet a sync or rendered-list cap. Update the privacy page, README, and dashboard disclosures before release.
- [ ] **Acceptance:** Off sends no sync writes; enabling merges without resurrecting a deleted ID; concurrent distinct edits converge; same-ID conflict converges to the sync store value; quota/restart/offline failures don't delete local favorites; custom URL and history never appear in sync. Confirm favorites export is unchanged.

### RX-08 — Remove the supporter history cap (follow-on)

**Owner / seams:** Storage + UI; worker track log handlers, `src/lib/trackLog.ts`, `src/hooks/useTrackLog.ts`, `TrackLogList`, Settings. Blocks on RX-03 (one entitlement rule), not on sync.

- [ ] Use a worker-owned IndexedDB store keyed by existing track ID with a newest-first `(ts, id)` index. Import the legacy `trackLog` array by ID, preserving `saved` and timestamps; write the import-complete marker in the same transaction. Only remove the legacy key after commit; retries must not duplicate records or reimport history after a deliberate clear. On migration/quota failure, keep existing data readable and report that new history couldn't be saved; don't turn a write failure into silence or automatic eviction.
- [ ] Keep free behavior (50 visible, 200 retained before unlock). Once unlocked, don't prune supporter rows or impose an application-level cap. Keep data entirely on-device, subject to browser storage limits. Keep a single writer for append/save/clear; return newest-first pages of no more than 50 rows with a stable continuation key. CSV export reads the full supporter history in batches, keeping header/columns stable and making station/title cells safe to open in a spreadsheet. Update copy to **“Supporter track history has no app-imposed limit; browser storage limits apply.”**
- [ ] **Acceptance:** import an existing 200-entry log twice and verify 200 rows, stable order and saved flags; add 5,001 unique rows and find/export the oldest; interleave append/save/clear safely; simulate quota failure and interrupted migration without losing existing rows. A forward recovery build must still read migrated history; don't downgrade users to a build that drops access to it.

### RX-09 — Optional supporter and privacy polish (follow-on)

**Owners:** UI for accents and visualizer; audio for the existing graph; publisher for disclosures. Accent and visualizer depend on the RX-03 entitlement rule; visualizer also needs RX-02 cleanup semantics. Font cleanup is independent.

- [ ] **Accents:** Preserve Signal Dark and default teal. Offer two local, contrast-checked token-level alternatives (Ice Blue and neutral White) under Support, not a second theme system or a palette rewrite. Proposed IDs: `teal`, `ice`, `mono`. Invalid/missing persisted ID falls back to teal; keyboard and active-state affordances don't depend on color.
- [ ] **Visualizer:** Add a single optional spectrum in the active player view, off by default. Reuse an offscreen `AnalyserNode` on the existing graph; publish at most **10 frames/s** across all views, only while a visible supporter view has opted in and audio is playing. Stop subscriptions and sampling on pause, hidden/closed views, reduced motion, or disable. No raw audio export or retention; playback is equivalent when disabled.
- [ ] **Font/privacy:** Verify the Outfit font license and bundle a local WOFF2 with notice, or use a system fallback. Verify no Google Fonts requests with the popup offline. Inventory third-party directory, broadcaster, artwork, and user-initiated outbound requests and describe them accurately; don't confuse “no first-party tracking” with “no third-party requests.” Review host-permission narrowing separately against real stream/CDN/custom URL behavior; do not expand host access.

## 5. Integrated acceptance matrix

Run the applicable rows against the **extracted release zip** in Chrome Stable; verify the declared minimum on a safe test setup. Record real playback (audible test or signal plus advancing playback), extension/worker console errors, and the exact version/profile. Local fixtures gate deterministic behavior; live stations are a separate availability smoke. ChromeOS is a high-value smoke if a device is available; record `not run` if not and don't claim direct ChromeOS verification. Any failed upgrade, core audio, or permission check blocks submission.

| Row | Proof required |
| --- | --- |
| M1 — Install/update | Clean install opens onboarding once. Same-ID update leaves non-default settings, volume `0`, custom stations, favorites, recents, queue/index, saved tracks and supporter flags intact; no onboarding or unsolicited audio on update. |
| M2 — Direct playback | Direct MP3 and AAC, redirect, and legacy playlist fixture play; close popup/tab and keep listening; reopen to correct state. Confirm mute/volume/EQ and complete stop. Confirm clear error and no stuck badge on exhausted candidates. |
| M3 — Cold worker | Stop the service worker with devtools closed for the actual key test; media Play/Pause, Stop and skip work after wake. Resume when the offscreen document is gone works once. Test rapid two-surface commands if Gold. |
| M4 — Network and stale events | Network trace: pause, stop, end, terminal error and station switch cancel old requests, stall/retry work and metadata; no title or log entry lands from the previous attempt; one session only. |
| M5 — Omnibox | A station like `R&B <Live>` displays literally, selecting it plays the correct station, and an older async result can't replace a later query. |
| M6 — Support | Valid code and legacy entitlement both unlock, invalid code doesn't; free list shows 50, supporter CSV contains all available rows. Save/clear flow remains intact, with no disclosure of supporter details. |
| M7 — Panel (Gold only) | Button opens from a direct click, toolbar still opens popup, both views agree after station/pause/volume/favorite changes, narrow panel is keyboard usable; closing both does not stop audio. |
| M8 — Fade (if included) | Partially elapsed timer after worker restart, timer cancellation mid-fade, late alarm, station switch and 120m UI. Stop at deadline when awake; subsequent play starts at original user volume. |
| M9 — Store/permissions | Zip-root manifest, icons and every referenced HTML/script resolve; install/update shows no unexpected permission messages or disabled extension. Copy, privacy and screenshots match the exact build. Verify no review request to Chrome Web Store from an Edge-specific build. |

## 6. Release and distribution

### RX-10 — Cut and verify the package

1. Select one approved source candidate. Make `manifest.json`, `package.json`, and both root version fields in `package-lock.json` agree with the candidate's release number. Keep the existing Chrome Web Store item; don't make a second listing from this upgrade.
2. From the clean candidate worktree, run `npm ci`, `npm run build`, `npm run lint`, the applicable `node --test tests/*.test.mjs`, and `git diff --check`. No hidden baseline errors: attach the RX-00 lint comparison and any approved exception. Review source and `dist/` for no remote executable code, test fixtures, private files, or stale package artifacts. Required built entries include the current popup, background, offscreen HTML/script, welcome page and icons; if Gold, include the panel and its bundled assets too.
3. Set `VERSION=2.7.1` or `VERSION=2.8.0` and package from the **contents** of `dist/` with `(cd dist && zip -X -qr "../store-assets/radiox-cws-${VERSION}.zip" .)`. Use a fresh output path; `zip` can update an existing archive and retain stale entries. Run `unzip -t` on the output; list its contents, confirm root `manifest.json` and version, and do the matrix on the extracted artifact. Save the SHA-256 fingerprint, source commit, permissions diff, browser results, known limitations and reviewer steps with the RC report. Keep build output out of Git.
4. **Edge gate:** Try the exact candidate zip in current Edge on Windows; verify offscreen playback, controls, panel open/fallback, onboarding/uninstall links, and review destinations. If a Chrome-specific URL/prompt, manifest, or API needs adapting, produce `radiox-edge-<version>.zip` via a narrow build-time variant, not a fork; retest it. Defer Edge if budget, account, or runtime smoke is missing.
5. **Recovery:** Save the approved patch source and prior known-good zip. Before publication, drop a failing optional change and rebuild. After publication, hold further rollout where available, provide support notes, and prepare a *higher-version* recovery build carrying the data-preserving fixes. Do not ask users to uninstall/reinstall or submit an older zip as rollback. Preserve access to any already-migrated data.

### RX-11 — Publish one measured launch wave

| When | Publisher checklist |
| --- | --- |
| Before code is ready | Verify the tip acknowledgment privately. Check the actual CWS item, version, screenshots and privacy disclosures. Start from [`LISTING.md`](../store-assets/LISTING.md); inspect the five `real-*.jpg` cards (1280×800), small promo tile (440×280), and marquee (1400×560). Use the order in `LISTING.md` only after confirming captions and images against the actual release. The dimensions are verified in the checkout; no dashboard upload is implied. |
| Approved RC | Align listing, landing, privacy page, campaign copy and reviewer notes with the selected package. Disclose stream host permissions and optional features plainly. Publish corrected visuals and copy for the currently live build first if convenient. Stage one package submission on the existing item; the owner controls authenticated actions. |
| After live verification | Install the actual store release and smoke onboarding, playback, and the flagship feature. Reuse [`posts.md`](../store-assets/posts.md) after fixing unsupported claims. Choose **one** primary audience (e.g. ChromeOS if verified) and at most one secondary directory/community where rules allow it; use distinct UTM tags, share a short demo, and reply to support. No duplicate blasts, rating incentives, or paid acquisition. |
| When eligible, not a dependency | Verify the publisher website using the current dashboard flow; apply for Featured only after verifying current eligibility and the live listing. Add reviewed Japanese and Spanish store listing translations if the dashboard supports the intended localization and the English UI is clearly disclosed. Do not claim localization or a badge that isn't live. |

**Measure without extension telemetry:** Before launch, save the previous 28 days of store page views, installs, active-user metric (with the dashboard's definition), uninstalls, ratings, and support issues. At **D+7** check for regressions, channel traffic and support reports; at **D+28** compare equal-length windows, annotate launch/campaign dates, and count tips separately. Report raw counts first; calculate view→install only when source/window match, and don't label lifetime installs versus active users as cohort retention. Proposed directional win: **≥25% more page views with ≥20 extra views**, no confirmed release-caused data loss or stuck playback, and installs/active users not down. Small samples are directional, not causal. Review repeated stream complaints by format/browser before choosing a follow-on.

**Stop rule:** After the release, one launch wave, and D+28 review, switch to maintenance. Follow-ons compete for a separately approved budget. Revisit paid Pro only if active users sustain **at least 1,500 across two consecutive 28-day reads** *and* multiple users independently ask for a paid benefit. That is a review trigger, not a revenue forecast.

**Owner decisions before execution:** Confirm the `2.7.0` source base and release owner; approve or reject the Chrome 116 floor for Gold; approve the selected RC and any authenticated publication separately. HLS package approval and sync disclosure approval are only needed if those follow-ons are scheduled.

**Reference checks for implementers:** [Chrome Offscreen API](https://developer.chrome.com/docs/extensions/reference/api/offscreen), [Chrome Side Panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel), [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage), [Chrome Web Store program policies](https://developer.chrome.com/docs/webstore/program-policies/policies), [Microsoft Edge extension porting guide](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/developer-guide/port-chrome-extension). Confirm current store requirements in the dashboard before submission.

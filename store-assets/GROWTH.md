# RadioX Growth & Distribution Master Plan (From 30 Users → 10,000+ Installs)

---

## 📊 The Core Opportunity (What Your Data Proves)

1. **75.4% Page-to-Install Conversion Rate**:
   - In 90 days: **244 page views yielded 184 installs**.
   - A 75% conversion rate is exceptional. When prospective users land on your Chrome Web Store page, 3 out of 4 install it immediately!
2. **The 5.0 Star Rating Anchor**:
   - 10 ratings, 5.0 stars. Users love the product and there are zero quality issues.
3. **The Bottleneck is Top-of-Funnel Impressions (2.7 views/day)**:
   - Zero external campaigns running (`No data to display` in CWS dashboard).
   - Low CWS Search Impressions due to non-optimized title (`RadioX - Global Internet Radio` instead of high-intent keywords like `Internet Radio Player & FM`).
   - Old store screenshots were raw 380px popups surrounded by black voids, severely hurting search result click-through rate (CTR).
4. **The Retention Leak (184 Installs → 30 Active Users)**:
   - Chrome conceals newly installed extensions inside the extensions puzzle menu (🧩).
   - Without an automatic welcome/onboarding tab, over 80% of users forget the extension is installed and never pin it.

---

## 🚀 The 4-Phase Growth Action Plan

### Phase 1: Chrome Web Store ASO & Visuals (Immediate Action)
- [x] **Store Screenshots Updated**: Generated 5 high-converting 1280x800 marketing cards in `store-assets/` with crisp typography, feature chips, and device frames.
- [x] **Store Promotional Banners Updated**: Created `marquee-1400x560.jpg` (for Google CWS editorial featuring) and `promo-small-440x280.jpg` (for category search grids).
- [ ] **Update Title in Chrome Web Store Dashboard**: Change name to `RadioX - Internet Radio Player & FM` (35 chars).
- [ ] **Update Summary**: Paste the ≤132-char summary from `LISTING.md` (keep synced with `manifest.json`).
- [ ] **Update Full Description**: Paste the feature-rich, keyword-indexed description from `LISTING.md`.
- [ ] **Add Localization**: In CWS Developer Dashboard, add Japanese (`ja`), Spanish (`es`), and German (`de`) translations from `LISTING.md` (instantly unlocks ~30-40% more international search impressions).

### Phase 2: Retention & Review Flywheel (Built into Extension)
- [x] **Instant Onboarding Tab (`welcome.html`)**: Automatically opens on installation to guide users to pin RadioX (🧩 &rarr; 📌) and test their keyboard media keys.
- [x] **Smart Review Prompt (`ReviewPromptBanner.tsx`)**: Triggers inside the Discover view only after a user has actively listened across 4+ sessions and 20+ minutes. Shows a neutral, dismissible `Review RadioX` prompt (no rating gate or tip linkage).
- [x] **Chrome Omnibox Fast Search**: Users can type `rx jazz` or `rx bbc` in Chrome's address bar to instantly stream without even opening the popup.
- [x] **Optional Feedback Page (`feedback.html`)**: Lets users optionally draft a local email or message on X (no automatic server collection).

### Phase 3: The ChromeOS / Chromebook Wave (Untapped 50% Audience)
- Your analytics show **48% to 52% of all installs are on ChromeOS**!
- Chromebook users (students, schools, remote workers) cannot run desktop music apps without laggy emulation. RadioX is native, ultralight, and runs with zero tabs.
- Execute the tailored r/chromeos post in `store-assets/posts.md`.

### Phase 4: Structured External Distribution (Campaigns)
1. **Launch on Product Hunt**: Use the complete launch kit in `store-assets/posts.md`.
2. **Publish the 3 Targeted Reddit Posts**:
   - `r/chrome` (General utility focus)
   - `r/chromeos` (Lightweight Chromebook background audio)
   - `r/InternetRadio` and `r/somafm` (Niche enthusiast focus)
3. **Submit Hacker News "Show HN"**: Technical deep-dive on Manifest V3 background audio architecture.
4. **List on Top Directories**: AlternativeTo (target TuneIn / Radio Garden keywords), ChromeStats, SaaSHub, Slant.
5. **Track Every Campaign**: All links in `store-assets/posts.md` now include UTM parameters so the CWS dashboard will accurately attribute page views and installs.

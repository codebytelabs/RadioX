# RadioX

Free **internet radio player** for Chrome — 40,000+ live online & FM stations, background playback, Side Panel, 5-band EQ, 15–120 min sleep timer. RadioX adds no ads (broadcaster streams may include their own ads).

**Publisher:** [Codebyte Labs](https://github.com/codebytelabs)<br />
**Chrome Web Store:** [RadioX - Internet Radio Player & FM](https://chromewebstore.google.com/detail/radiox-internet-radio-pla/hjdegkfegpcmoaneeoccncofofjegmpn)<br />
**Landing:** [radiox-chrome.vercel.app](https://radiox-chrome.vercel.app)

<p align="center">
  <a href="https://radiox-chrome.vercel.app/#hero-video">
    <img src="docs/radiox-demo.gif" alt="RadioX 2.8.0 launch demo — Omnibox, Side Panel, 5-band EQ, and 15s sleep fade" width="760" />
  </a>
</p>

<p align="center">
  <sub>22s launch video: <a href="brag-output/brag.mp4">Watch full HD MP4 (with audio)</a> · <a href="https://radiox-chrome.vercel.app">Live preview</a></sub>
</p>

## Features

- **40,000+ stations** via [Radio Browser](https://www.radio-browser.info/), plus curated packs (CC0)
- **Discover shelves** — Deep Cuts, World Top, Popular, Trending, public radio, news, jazz, electronic, regions
- **Browse** by genre, country, and language (200+ countries)
- **Background playback** — Manifest V3 offscreen audio while you browse; stops active stream & metadata downloads on pause
- **10 built-in languages** — English, 日本語, Español, Deutsch, Français, Português (BR), 한국어, 简体中文, Italiano, Русский (auto browser locale + Settings switcher)
- **Chrome Side Panel mode** — dock RadioX beside your tabs with live cross-view state sync
- **Omnibox fast search** — type `rx jazz` in Chrome's address bar for instant playback
- **Favorites & recents** — plus a now-playing **track log** (when stations send usable metadata) with Find Song (YouTube, Spotify, Apple Music, SoundCloud)
- **5-band EQ (7 presets) + 15–120 min sleep timer (15s fade-out)** + media keys
- **Tips optional** — Buy Me a Coffee / Ko-fi unlock up to 200 recent tracks + CSV export (free shows the latest 50)

## Screenshots

| Home | Side Panel & Trending | Equalizer & Sleep Fade |
|------|----------------------|------------------------|
| ![Home](docs/screenshots/01-home.jpg) | ![Side Panel & Trending](docs/screenshots/04-trending.jpg) | ![Equalizer & Sleep Fade](docs/screenshots/03-equalizer.jpg) |

| 10 Built-In Languages | Track Log & Song Finder |
|-----------------------|-------------------------|
| ![10 Languages](docs/screenshots/02-languages.jpg) | ![Countries & Track Log](docs/screenshots/05-countries.jpg) |

Store listing copy and promo tiles: [`store-assets/`](store-assets/).

## Install (developer)

```bash
npm install
npm run build
npm test
```

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select the `dist/` folder

## Chrome Web Store

- Item ID: `hjdegkfegpcmoaneeoccncofofjegmpn`
- Listing notes: [`store-assets/LISTING.md`](store-assets/LISTING.md)
- Release candidate report: [`store-assets/RELEASE-2.8.0.md`](store-assets/RELEASE-2.8.0.md)

## Stack

- React 19 + TypeScript + Vite
- Tailwind CSS + shadcn/ui
- Chrome Extensions **Manifest V3** (service worker + offscreen document + Side Panel)

## Project layout

```
├── manifest.json
├── background.js          # Service worker (state, commands, sleep fade, Omnibox)
├── offscreen.js           # Audio, 5-band EQ, fade gain, bounded ICY metadata
├── sidepanel.html         # Chrome Side Panel entry
├── welcome.html           # First-install onboarding
├── src/                   # Shared popup & Side Panel React UI
├── tests/                 # Node test suite + loopback audio/ICY fixtures
├── scripts/               # Catalog importers
├── store-assets/          # CWS screenshots, marquee & listing copy
├── store-site/            # Landing (with hero video), feedback & privacy pages
├── brag-output/           # 22s launch video (MP4 + poster + Hyperframes source)
└── docs/screenshots/      # README screenshots & animated demo GIF
```

## Privacy

- RadioX adds no ads or analytics trackers, and collects no personal data
- Favorites, settings, and track log stay in `chrome.storage.local`
- Streams come directly from broadcasters you choose to play (broadcaster streams may include their own ads)

See [store-site/privacy.html](store-site/privacy.html).

## Support

- [Buy Me a Coffee](https://buymeacoffee.com/codebytelabs)
- [Ko-fi](https://ko-fi.com/codebytelabs)

Supporter unlock code (honor system): `RADIOX-SUPPORTER` → Settings → Support → Unlock.

## Credits

- [Radio Browser](https://www.radio-browser.info/)
- [recommended-radio-streams](https://github.com/deroverda/recommended-radio-streams) (CC0)
- [shadcn/ui](https://ui.shadcn.com/) · [Lucide](https://lucide.dev/)

## License

[MIT](LICENSE) © Codebyte Labs

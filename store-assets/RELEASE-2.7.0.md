# RadioX 2.7.0 — Chrome Web Store Release Package

**Package:** `store-assets/radiox-cws-2.7.0.zip` (also copied to `./radiox-cws-2.7.0.zip`)  
**Version:** `2.7.0`  
**New Store Name:** `RadioX - Internet Radio Player & FM`

---

## Why the Name Couldn't Be Changed in the "Store Listing" Tab

In the Chrome Web Store Developer Dashboard:
- The **Extension Name is read-only** in the "Store Listing" tab. Google extracts the extension name directly from `"name"` inside the uploaded package's `manifest.json`.
- To update your published extension's name on the Chrome Web Store, you **must upload a new `.zip` package with a bumped version number (`2.7.0`)**.
- Once you upload this package, Google's dashboard **automatically updates the store name** to `RadioX - Internet Radio Player & FM`.
- **Your Extension ID (`hjdegkfegpcmoaneeoccncofofjegmpn`), all 10 reviews, and 5.0 rating remain completely intact.**

---

## What's New in v2.7.0 (Paste into Store "Notes for Reviewers" / Changelog)

- **Optimized Extension Name**: Updated to "RadioX - Internet Radio Player & FM" for clearer search discovery.
- **Store Description**: Formatted to strictly 125 characters (within Chrome's 132-char hard limit).
- **Onboarding Experience**: Added `welcome.html` onboarding tab on initial installation to guide users to pin the extension to their toolbar and use media keys.
- **Chrome Address Bar (Omnibox) Search**: Users can now type `rx <station>` directly in Chrome's URL bar to search and stream stations instantly.
- **Store Review Catalyst**: Added non-intrusive in-app review prompt for active listeners to help more users discover ad-free radio.
- **Uninstallation Feedback Loop**: Configured uninstallation diagnostic page (`feedback.html`) to identify stream stability issues.

---

## 3-Step Upload Instructions

1. Go to your **[Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)** &rarr; Click **RadioX**.
2. In the left navigation, click **Package**:
   - Click the blue button **"Upload new package"**.
   - Select: `radiox-cws-2.7.0.zip` (located in your project root or `store-assets/radiox-cws-2.7.0.zip`).
   - The dashboard will process the upload and immediately display `Version: 2.7.0` and the new name `RadioX - Internet Radio Player & FM`.
3. In the left navigation, click **Store Listing**:
   - Paste the updated Summary and Description from [`store-assets/LISTING.md`](./LISTING.md).
   - Replace the screenshots with the new 1280x800 marketing cards (`real-1-home.jpg` through `real-5-countries.jpg`).
   - Upload the Marquee graphic (`marquee-1400x560.jpg`) and Promo tile (`promo-small-440x280.jpg`).
4. Click **"Save draft"** &rarr; **"Submit for review"**.

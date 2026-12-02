# Surf Journal

A mobile-friendly, local-first surf journal. Each person's sessions stay in that person's browser storage on their own device. The app does not require an account or send journal entries to GitHub.

## Features

- Session log with date/time, spot, duration, waves, board, rating, and notes
- Primary and secondary swell direction, period, and optional height
- Manual wind direction and speed, with automatic values used only when the selected buoy reports them
- Live NOAA NDBC buoy observations for significant wave height, swell height, swell period, swell direction, average wave period, and water temperature where available
- Buoy source, station ID, and observation timestamp saved with each session
- Last successful buoy observation cached locally for offline reference, with freshness clearly identified
- NOAA CO-OPS tide predictions with station, timestamp, height, trend, and next tide event where returned
- Tide data is identified as a nearby-station prediction, not an observation at the break
- IndexedDB storage on the current browser/device
- JSON export and import for manual backups
- PWA manifest and service worker for Home Screen installation and app-shell caching
- No sample sessions or invented surf-condition readings

## Important data notes

- NOAA tide predictions are modeled predictions referenced to MLLW and come from the nearest configured reference station; they are not measurements at the surf break.
- Spot-to-tide-station choices are regional references, not exact beach gauges. San Diego spots use San Diego (9410170); La Jolla and nearby North County spots use La Jolla (9410230); Trestles, San Onofre, and Doheny use the NOAA subordinate San Clemente prediction station (TWC0419). Confirm local suitability before relying on tide data for navigation or safety.
- Live buoy data is retrieved from NDBC real-time `.spec` (spectral wave summary) and `.txt` (standard meteorological) station files. NDBC reports times in UTC and measurements may be missing or delayed.
- Pilot station assignments: Trestles, San Onofre, and Doheny use Oceanside Offshore (46224); Black's Beach, La Jolla Shores, Cardiff, and Terramar use Del Mar Nearshore (46266); Torrey Pines uses Torrey Pines Outer (46225); Ocean Beach and central San Diego spots use Mission Bay West (46258). These are regional reference stations, not measurements at the beach. Reassess assignments against actual local surf exposure before treating them as spot-specific.
- The selected wave buoys do not consistently report wind. Wind fields remain blank when the source does not provide them; the app does not substitute a distant wind station.
- Offshore buoy significant wave height is regional/offshore context and must not be presented as the exact breaking-wave height at a beach. Swell height, period, and direction are stored separately from manually corrected session values.
- Journal entries remain local to the browser profile. They are not synced between devices. Export backups regularly; clearing browser/site data can erase local entries.

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

## Deploy to GitHub Pages

This repository is configured for `https://matt44surf.github.io/surf-journal/`.

1. Upload the contents of this project folder to the root of the `surf-journal` repository.
2. In GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.
3. Commit/push to the `main` branch. The included workflow builds and deploys the site.
4. Open the **Actions** tab and wait for **Deploy Surf Journal to GitHub Pages** to finish.
5. Visit `https://matt44surf.github.io/surf-journal/`.

## Install on iPhone

1. Open the published URL in Safari.
2. Load the app while online. Refresh once while online so the service worker can cache the built app assets.
3. Tap **Share → Add to Home Screen**.
4. Open the Home Screen app once online, then test airplane mode/offline use.

The first load and NOAA tide refresh require an internet connection. Session entry and viewing previously loaded journal data work offline after the app shell has been cached.


## Automatic NOAA buoy refresh

GitHub Actions retrieves the four configured NDBC station `.spec` and `.txt` feeds every 30 minutes and publishes a same-origin `buoy-data.json` snapshot with the site. The app reads that snapshot, avoiding browser cross-origin restrictions on direct NDBC requests. The service worker uses network-first caching for the snapshot and falls back to the last cached copy offline. Observation timestamps remain the NOAA observation time; the snapshot generation time is separate.

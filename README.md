# Tab Refresher

A minimal Chrome (Manifest V3) extension that auto-refreshes a single tab on a
schedule. No popup — click the toolbar button on the tab you want and a small
draggable tag appears in the top-right corner of the page.

## What it does

- Click the toolbar button **on a tab** → that tab refreshes **within 5 seconds**,
  then **every 8 minutes** after that.
- A draggable overlay near the top-right of the page shows:
  - `Refresh every [ 1 / 5 / 8 / 10 / 15 / 20 ] minutes` — change the cadence anytime.
  - `Refreshing in XmYYs` — a live countdown to the next refresh.
- Click the **×** on the overlay, or click the toolbar button again, to stop.

Only the [`activeTab`](https://developer.chrome.com/docs/extensions/reference/permissions-list#activeTab)
permission is used for page access (plus `scripting` to inject the overlay and
`storage` to keep the countdown across reloads). The extension has access only to
tabs you explicitly click it on.

## Install (unpacked)

1. Open `chrome://extensions`.
2. Enable **Developer mode** (top-right).
3. Click **Load unpacked** and select this folder.
4. Pin the extension, open any page, and click the toolbar button.

## How it works

- `background.js` (service worker) toggles the schedule on/off when the toolbar
  button is clicked and re-injects `content.js` every time the tab finishes
  loading (the reload wipes the previous content script).
- `content.js` draws the overlay (in a Shadow DOM so the host page's CSS can't
  touch it), counts down, and calls `location.reload()` when the timer expires.
  The schedule lives in `chrome.storage.session` so the countdown survives each
  reload.

## Notes & limitations

- The overlay uses `position: fixed` so it stays put while you scroll, rather
  than scrolling off with the page.
- `activeTab` access is granted for the page you clicked on and persists across
  same-URL reloads. If a refresh lands on a **different URL** (a redirect or a
  manual navigation), Chrome revokes access, the overlay can't be re-injected,
  and the loop stops. Re-click the button to resume.
- Refreshing won't work on restricted pages (`chrome://`, the Web Store, etc.)
  where extensions can't run.

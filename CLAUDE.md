@AGENTS.md

# TCFD MDT (branch `tcfd`)

Terra Cotta Fire Department's fork of Resgrid Unit 8.34 for the Getac ZX70 G2 tablet in Rescue 31 (Android 10, app id
`com.mjsff4.tcfdmdt`). Status as of 2026-12-23. Work only on `tcfd`, never `master`. The older ZX70 (G1) and its app are a
separate backup: leave them alone.

## Installed

Build 21 (`tcfd-b21`, version code 100021). The official Resgrid Unit 8.34 stays installed as a fallback.

## Build and install

- Every push to `tcfd` runs `.github/workflows/tcfd-mdt-android.yml` (about 25 minutes): it applies `patches/tcfd/*.patch`,
  type-checks, builds the APK and publishes it as release `tcfd-bN`. Sentry upload stays disabled. No secrets in the repo.
- By hand: `gh workflow run tcfd-mdt-android.yml -R Mjsff4/Omni --ref tcfd`.
- Install over the old build: check `adb shell getprop ro.product.model` says `ZX70G2`, then
  `adb -s <serial> install -r <Windows path to the APK>`. On a signature mismatch stop; never uninstall (it wipes the sign-in).
- Don't install while a call is open. Rig mode comes back by itself after an install.

## Where things are

- Rig mode: `packages/features/src/unit-status/rig/` (board, map, map layers, dispatch alert, call watching).
- Android side (start on boot, reopening, idle return): `apps/omni/modules/tcfd-rig/`.
- Changes to shared Resgrid code are patches in `patches/tcfd/`, applied only in the build, so upstream merges stay small.

## Works, tested on the tablet

- Sign-in, Rescue 31, status changes reaching Resgrid, live calls, GPS outdoors, road route.
- Dispatch alert: wakes the screen, flashes, repeats a tone until ACKNOWLEDGE; tested with the screen off, over Wi-Fi and LTE.
- Closing a call sets the unit back to Available (Resgrid does this; deleting a call does not).
- Rig mode reopens after a crash or a restart, and turns itself back on after 10 minutes without a touch.
- 17-hour run without a crash (build 18). Rig map with all department layers and a LAYERS button (build 21).

## Limits and open items

- Calls reach this app only over its live connection while rig mode is on. It has no push notifications (no Firebase, no
  Resgrid app key), so rig mode off or no signal means no alert. Keep the department's usual dispatch as well.
- The map uses OpenFreeMap because the server gives this app a map key Mapbox refuses. OpenFreeMap has no uptime guarantee.
- A false GPS jump can jam Google's location service; turning the tablet's location off and on clears it. The filter for
  false jumps (`packages/location/src/tcfd-fix-check.ts`) has not met a real one yet.
- Not confirmed: position reaching Resgrid with the screen off, the microphone, push-to-talk, map layers without signal.
- Texting does not work: the modem is not registered for IMS on the carrier. Needs the carrier.
- Peru hydrants and Landing Zones are not in Resgrid yet.
- The tablet's speaker is faulty hardware.
- Upstream: nothing newer than unit-v8.34 is released. Reviewed `master` to 2026-12-22: not worth merging yet.

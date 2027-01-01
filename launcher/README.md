# Bifrost desktop app

The setup app for hosts who should not need a terminal. One installer, one window: it checks Docker, finds the Ragnarok Online folder, starts Bifrost with progress bars, and shows the **Play** and **Friends** links. It runs Bifrost's own code (`server/host-session.mjs`, the same five steps `npm start` prints), so the app and the terminal start Bifrost the same way.

What the player sees, in order:

1. **Docker.** A checklist from `server/docker-doctor.mjs`: Docker Desktop installed and running, WSL 2 recent enough and virtualization turned on (Windows), Linux containers, Compose, and no other Bifrost using the game server (when one is, the row offers to play it, stop it or open its admin page). Each problem is said in plain words with the button that fixes it (download Docker Desktop, open it, install or update WSL as administrator, switch to Linux containers, how to turn virtualization on). The app checks again every few seconds and moves on by itself.
2. **Game folder.** The installs Bifrost finds by itself, a folder picker, and why a folder does not work (no readable `data.grf`). Beside it, a server style (`serverPresets` in `server/admin.mjs`), the number of bot players, battleground bots, player `@` commands and open registration. **Start Bifrost** stays at the window's lower edge while these scroll.
3. **Start.** The five steps, with bars for the downloads (the game server image, the bridge) and the wait for the game server.
4. **Play.** Play in an app window or the browser, the links with copy buttons, **Share with friends** (a Cloudflare link through the bundled `cloudflared`, or the same Wi-Fi with a QR code), the admin page, Restart and Stop. Closing the window keeps Bifrost in the tray; quitting stops the host and then the game server, which saves every character.

These four stages are the sidebar's **Overview**. The other pages are **Server & Rates**, **NPCs & Bots**, **Accounts**, **Characters**, **Guilds & Parties**, **Admin & Backup** and **Logs**. Rates and NPCs can be set before a start; the player pages and the backup use the running host's admin API.

## How it is built

| Part | Where | What it does |
|---|---|---|
| Main process | `src/main/` | The window, tray, settings (`%APPDATA%\Bifrost\settings.json`), log file, updates and the state the window draws. `root.ts` copies Bifrost's files to the data folder; `events.ts` turns the host's events into that state. |
| Worker | `worker/worker.mjs` | A Node process (Electron's own, run as Node) that imports Bifrost's modules from the data folder and runs the checks and the host, so a slow Docker command never freezes the window. Its output is the app's log. On Windows it hides the console of every program it starts (`hide-consoles.mjs`). |
| Window | `src/renderer/` | React with shadcn/ui's stock components, light or dark as the system is, with Bifrost's navy and gold in dark mode (`index.css`). It only draws the state and sends actions. |
| Shared | `src/shared/` | The state and action types, and the start options' rules. |
| Bundle | `scripts/bundle.mjs` | Gathers what the app ships into `bundle/`: Bifrost's `client/`, `server/`, `scripts/`, `rathena/`, `compose.yml`, the `yaml` package, the bridge for the target and `cloudflared`. |

The app copies the bundle to a data folder it owns and runs Bifrost there: `%LOCALAPPDATA%\Bifrost\host` on Windows, `~/Library/Application Support/Bifrost/host` on macOS, `$XDG_DATA_HOME/bifrost/host` on Linux. An update replaces everything but `.bifrost/`, which keeps the player's settings, world and English text tables.

## Work on it

```sh
npm ci                     # in the repository, for Bifrost's own modules
npm ci --prefix launcher
cd launcher
npm run bundle             # once, and after changing Bifrost's files: the app runs the bundle's copy
npm run dev                # the app with a live-reloading window
npm test                   # vitest: the worker's console hiding, the data folder, events, options, Docker patience
npm run typecheck
npm run check-node         # Electron's Node must be 22.12 or newer, as Bifrost needs
```

These variables change where and how the app runs:

| Variable | Effect |
|---|---|
| `BIFROST_APP_ROOT` | The data folder, instead of the system's. A fresh folder is a fresh install. |
| `BIFROST_HIDDEN_TEST=1` | Every window renders offscreen and nothing opens: no tray, notification, browser, file manager or Docker Desktop, and the clipboard is left alone (the log says what would have happened). Drive it with `--remote-debugging-port=<port>` and `window.bifrost` (`state()`, `act()`, `logs()`). Use it whenever someone is using the computer. |
| `BIFROST_NO_UPDATES=1` | No update check. |
| `COMPOSE_PROJECT_NAME`, `BIFROST_LOGIN_PORT`, `BIFROST_CHAR_PORT`, `BIFROST_MAP_PORT` | A second game server beside another one, as AGENTS.md describes. |
| `BIFROST_PORT`, `BIFROST_ADMIN_PORT` | The game and admin pages' ports (the app's choice of `--port` and `--admin-port`). |
| `BIFROST_CLOUDFLARED` | Another `cloudflared` than the bundled one. |

## Package it

```sh
cd launcher
npm run package        # build, bundle and package for this computer, into dist/
npm run package:dir    # the unpacked app only, to try quickly
```

On Windows this makes `dist/Bifrost-Setup-<version>.exe`, a one-click installer for the current user (no administrator rights), with `latest.yml` and a `.blockmap` for updates. The version is Bifrost's, from the repository's `package.json`. macOS makes a dmg and Linux an AppImage, each on its own system. The architecture is the bundle's: `node scripts/bundle.mjs --target darwin-amd64` bundles for another one, and `--bridge <file>` takes a bridge already built for it. Otherwise the bridge comes from the release made from this `host/`, or a Go build.

`cloudflared` is pinned in `scripts/cloudflared.json`, with each file's SHA-256 from Cloudflare's GitHub release; the bundle refuses a download that does not match. It is Cloudflare's, unmodified, under the Apache License 2.0, and ships beside its license. To update it, change the version and the hashes together.

Try an installer without disturbing anyone: `Bifrost-Setup-<version>.exe /S /D=<scratch folder>` installs silently (and starts nothing), then run `<scratch folder>\Bifrost.exe` with `BIFROST_HIDDEN_TEST=1` and `BIFROST_APP_ROOT`. `"<scratch folder>\Uninstall Bifrost.exe" /S` removes it.

## Release it

Pushing a version tag runs `.github/workflows/release.yml`. It builds the bridge and publishes the release, then builds the app on Windows, Linux and macOS (arm64 and x64) with that release's bridge, and adds the installers, `latest.yml` and `latest-linux.yml` to the release. `scripts/release-files.mjs` says which files those are on each system; CI packages the app on every push and runs it too, so a broken list shows before a tag. Installed apps on Windows and Linux find the update there, download it in the background, and offer **Update to** and the new version in the sidebar; an app that quits with an update ready installs it silently. macOS updates itself only once the app is signed, so macOS players download the new dmg: the app looks for a newer release at launch and every six hours (Bifrost's own `server/releases.mjs`) and shows a button with the new version in the sidebar that opens it.

## Code signing

The installers are not signed yet. Until they are:

- **Windows** shows "Windows protected your PC" (SmartScreen) on the first run: **More info**, then **Run anyway**.
- **macOS** refuses to open an app from an unidentified developer: right-click it and choose **Open**, or allow it in **System Settings → Privacy & Security**.
- **Linux** needs the AppImage made executable (`chmod +x`). It brings its own copy of the FUSE library (`toolsets` in `electron-builder.yml`), so nothing else has to be installed; where FUSE is missing altogether, as in some containers, start it with `APPIMAGE_EXTRACT_AND_RUN=1`.

What signing takes:

- **Windows (SmartScreen).** An Authenticode code-signing certificate. Since 2023 its key must live in hardware (a token or a cloud HSM), so CI signs through a service, for example Microsoft's Trusted Signing in Azure, which electron-builder supports with `win.azureSignOptions` and the `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` secrets, or a certificate vendor's cloud signing tool. SmartScreen trusts a signed app once enough people have downloaded it; neither an OV nor an EV certificate skips that any more. electron-builder signs every executable it packages, Bifrost's bridge included; `cloudflared.exe` already carries Cloudflare's own signature, which should stay as it is.
- **macOS (Gatekeeper and notarization).** The Apple Developer Program (99 USD a year), a Developer ID Application certificate, the hardened runtime, and notarization. In electron-builder: `mac.identity`, `mac.hardenedRuntime: true` and `mac.notarize: true`, with the certificate in `CSC_LINK` and `CSC_KEY_PASSWORD` and an App Store Connect API key (`APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`) or an Apple ID (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`) as secrets. The bridge and `cloudflared` must be signed too (`mac.binaries`). Add a `zip` target beside the dmg and publish `latest-mac.yml`, and the macOS app can update itself.

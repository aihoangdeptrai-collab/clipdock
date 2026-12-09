# ClipDock 6.1 — Windows x64 preview

ClipDock is a desktop app for finding and saving video and music, with source-quality checks and optional Spotify library integration. See [Source and rebuild](#source-and-rebuild) for build instructions.

This targets Intel/AMD 64-bit PCs running Windows 10 22H2 or Windows 11. It is a Windows application package, not the previous Mac `.app`. It is **unsigned and has not been executed on a Windows machine**. The shared interface and engine were tested on macOS with the existing Mac media tools; the actual Windows executables were checked statically. Treat this as a preview until the Windows checks are run. Keep SmartScreen and antivirus protections enabled.

## Installing and updating

This is a **portable ZIP**, not an MSI or setup wizard. Use Explorer’s **Extract All**, choose a folder you can write to (for example `%LOCALAPPDATA%\Programs\ClipDock`), then double-click `ClipDock.exe`. Keep the entire extracted folder together. No administrator permission or extra media-tool installation is needed. You may create a desktop shortcut to the executable.

To update, close ClipDock, extract the new ZIP into a **new folder**, and replace your shortcut. Settings, queue and Spotify connections are stored separately under `%APPDATA%\ClipDock Windows`; your downloaded media stays in its chosen location. Keep your old folder until the new app opens. Do not copy another person’s AppData or share your Spotify token/session files.

Internet access is required for YouTube search/downloads and Spotify. Windows may ask about network access during Spotify’s local browser callback; the listener binds only to `127.0.0.1:43827`. If that port is busy, close another ClipDock sign-in and retry. Do not disable antivirus, SmartScreen, firewall or PowerShell protections.

## Spotify and Canvas setup

1. Open **Music** in ClipDock. The public Client ID from this project is prefilled; you may use your own 32-character Spotify developer Client ID. Never enter a client secret or password into ClipDock’s Client ID field.
2. In that Spotify developer app, register this redirect URI exactly: `http://127.0.0.1:43827/callback`. Spotify development-mode account access and eligibility restrictions still apply. For sharing with other people, the app owner must grant appropriate developer-app access or each person can configure their own developer app. Bundling a public Client ID does not grant everyone Spotify access.
3. Click **Connect Spotify**, sign in and approve read-only library access in your regular browser, then return to ClipDock. Load playlists or Liked Songs. Some playlist contents require ownership/collaboration; local/unavailable tracks and episodes are skipped and counted.
4. Open a playlist in **Music** and choose **Download playlist** to select all available songs. ClipDock searches for sources and queues the playlist once every song has an approved match. If anything needs review, open that song to check a source, use **Find this recording**, or paste a known YouTube link. After approving the outstanding songs, choose **Queue playlist**. Files are saved in a folder named after the playlist inside your audio save folder. Spotify supplies the metadata and the download uses the approved YouTube recording.
5. Optionally click **Connect Canvas** and sign in on Spotify’s own page in the separate connection window. It hides automatically once the page’s web session is ready. The session persists when switching columns and restarting ClipDock. It is separate from the library OAuth connection. No password or session cookie needs to be pasted into chat or a settings field.
6. Canvas MP4 loops appear **only while hovering over a song thumbnail/row**, and the upper sleeve follows that song. Leaving the row, switching columns or leaving the app stops the preview. Songs without a Canvas, unavailable sessions and failed clips retain the album thumbnail. Reduced motion keeps covers still. Pinning artwork changes the static sleeve, not the download selection.

Library tokens use Electron’s OS-protected async `safeStorage` (Windows DPAPI); no plaintext fallback is used. Optional Canvas browser data stays in a separate persistent Electron session. Disconnect buttons clear the corresponding connection. Canvas uses Spotify’s private web endpoint and may stop working if Spotify changes it; normal library browsing and source downloads remain independent. Spotify’s desktop app and Premium streaming playback are not required by ClipDock itself; Spotify’s developer/API eligibility rules can still require Premium.

## What carries over

- Search YouTube by title, artist, channel, video URL or playlist URL; select batches and load up to 100 results.
- Video/music presets, filename tokens, custom names, independent save folders, playlist subfolders and saved presets.
- Original video/audio defaults, exact resolutions, explicit source-format IDs, MP4/MKV/WebM and audio export formats.
- Queue with one to three concurrent jobs, pause/resume/cancel/retry, persistent history, file reveal/open and logs.
- Artwork, metadata overrides, subtitles and automatic captions, trims, speed limits, SponsorBlock and optional browser cookies.
- Original illustrated Search/Queue/Library scenes, finite motion with replay, and system/in-app reduced motion. Dark appearance by default, with light and system options.

The UI is a React/Electron port with Windows-safe paths, filenames and child-process handling. It retains the original media-workshop design; it does not launch a hosted website or require a browser install. The native Mac app remains separate and unchanged.

## Quality

**Best source** selects original streams without a resolution cap, merges/remuxes into MKV and never requests video re-encoding. **Original audio** extracts/remuxes the source codec. Exact 2160p means that resolution, including portrait orientation; it cannot silently choose a lower fallback.

Before downloading, the app checks selected source resolution, frame rate, codecs and HDR. Afterward, FFprobe checks the saved file. A mismatch is failed and its file retained. H.264 compatibility restrictions cannot silently lower uncapped source resolution/FPS/HDR. Explicit source IDs override automatic selection and can contain only video or only audio.

MP3 and other lossy conversions are intentional exports. Higher bitrate and lossless conversion cannot restore detail removed by YouTube. Original source means the streams available to the downloader, not the camera master. MKV/modern codecs may need a compatible player.

In the earlier 3.0 Mac-hosted port test, the real search → select → download → verify → Library flow completed. Encoded video and audio packet hashes match the earlier preservation baseline for the same public test source. Four local cover-art tests also preserved encoded audio hashes. These are useful shared-engine checks, not a claim that the Windows binaries were run. See VALIDATION.md for current checks and the earlier 3.0 baseline.

## State and controls

Settings and queue live under `%APPDATA%\ClipDock Windows\state.json`. They are not stored in the shared ZIP. Interrupted queued/running work reopens paused. Clearing completed/cancelled history keeps media files and failed jobs. A corrupt state file is preserved; failed persistence stops new downloads rather than overwriting original data silently.

Ctrl+F opens Search; Ctrl+D queues selected media; Ctrl+, opens Settings. Each queued job snapshots its settings. Later inspector edits do not change it. Presets retain reusable settings, not per-item source IDs, names or tag overrides.

Cookie reading happens only after choosing a browser. Browser encryption/site restrictions may prevent it. No cookies or accounts are required for public searches. Destination selection and file reveal use Windows dialogs/Explorer when running on Windows. Trims may follow nearby keyframes.

## Test on Windows

`Verify-Windows.ps1` is included beside the executable. It checks the included tools, with optional real search and GUI startup. From an already permitted PowerShell environment:

```powershell
.\Verify-Windows.ps1 -AppFolder . -Online -Launch
```

No security-policy changes are required or recommended by this project. The script preserves errors; it does not certify all app interactions. Also verify normal keyword search, destination selection, a high-quality video download, music with cover art, pause/resume, relaunch recovery and file opening on your Windows PC.

## Troubleshooting

ClipDock classifies every failure into a stable code, shows a plain message with a next step, and keeps `errorCode` on the job.

**yt-dlp updates.** YouTube changes often, so the bundled yt-dlp goes stale. Settings can check for, install or roll back yt-dlp. It downloads only from `github.com` and GitHub release hosts, verifies the SHA-256 from the release `SHA2-256SUMS`, tests the file with `--version`, then swaps it into `%APPDATA%\ClipDock Windows\tools\yt-dlp` and keeps `yt-dlp.prev`. The newer of the user copy and the bundled copy is used. ClipDock checks at most once every 24 hours at startup and never during downloads; nothing about you is sent (User-Agent `ClipDock-Updater`). An optional nightly channel (`yt-dlp-nightly-builds`) is off by default. A failed job with a player or 403 error triggers one automatic update and a retry labelled "yt-dlp updated, retrying".

**Automatic retries.** Network, rate-limit, HTTP 403 (once, with an alternate YouTube client), locked-file and unavailable-quality errors retry up to 3 times with 5 s, 20 s and 60 s backoff (rate limits wait 60 s and run one download at a time). Pause or Cancel stops the wait.

| Code | Meaning | What to do |
|---|---|---|
| `JS_RUNTIME` | YouTube player challenge could not be solved | Check Deno in Settings, then update yt-dlp |
| `HTTP_403` | YouTube refused the request | Update yt-dlp; one automatic retry uses another client |
| `BOT_CHECK` | "Sign in to confirm you're not a bot" | Use Firefox cookies or a cookies.txt file, or change network |
| `AGE_LOGIN` | Age-restricted, members-only or private | Cookies required, otherwise unavailable |
| `COOKIE_DPAPI` | Chrome/Edge/Brave/Opera cookies are locked or encrypted (App-Bound Encryption) | Use Firefox or cookies.txt, or fully close the browser |
| `RATE_LIMIT` | HTTP 429 | Automatic wait and retry, one download at a time |
| `GEO` | Not available in your country | Cannot be downloaded from here |
| `UNAVAILABLE` | Removed, private or blocked | No retry; check the link |
| `DRM` | DRM-protected | Not supported |
| `NETWORK` | DNS, timeout, reset, certificate failure | Check internet, proxy, or antivirus HTTPS scanning; retried automatically |
| `FILE_LOCK` | Windows/antivirus/OneDrive holds the file | Close Explorer on the folder or add an exclusion; ClipDock retries and recovers the finished file |
| `DISK_FULL` | No space left (blocked below 300 MB, warned below 2 GB) | Free space |
| `PATH` | Path or name too long | Shorter folder or name template |
| `FFMPEG` | FFmpeg/post-processing failed | Check tools; re-extract ClipDock |
| `FORMAT` | Requested quality unavailable | Retried once with best available (quality verification is relaxed and a warning is shown) |
| `TOOLS_MISSING` | A bundled tool is missing | Re-extract the whole ZIP; keep `resources` beside `ClipDock.exe` |
| `VC_RUNTIME` | `python.exe` exited with 0xC0000135 | Install the Microsoft Visual C++ Redistributable (x64) |

**Health check.** At startup and before the first download ClipDock checks every tool (with versions), that both download folders are writable (a hint about Controlled Folder Access if not), free disk space, a HTTPS reach to YouTube (offline is reported, not blocking), clock skew over 5 minutes, and the system proxy (passed to yt-dlp as `--proxy`). The result is shown in Settings.

**Cookies.** Firefox is recommended. Chrome, Edge, Brave and Opera lock and encrypt their cookies on Windows (App-Bound Encryption, Chrome 127+) and ClipDock warns about this. As an alternative, choose an exported `cookies.txt` (under 5 MB); it takes priority over the browser setting. Cookie contents are never logged.

**Logs and diagnostics.** A rolling log (5 MB x 3 files) is at `%APPDATA%\ClipDock Windows\logs\clipdock.log`. Export diagnostics writes a text bundle with versions, the health check, the last 200 log lines and redacted failures; your user folder is replaced by `%USERPROFILE%`.

**SmartScreen and Defender.** The executable is unsigned, so SmartScreen may warn on first run (More info, Run anyway if you trust the source). To stop Defender or another antivirus scanning partial files, add exclusions yourself in Windows Security > Virus & threat protection > Manage settings > Exclusions for the ClipDock folder and your download folders. ClipDock never changes Defender or any security setting.

**Other behaviour.** A second ClipDock window reuses the first, so two instances never share `state.json`. If `state.json` is unreadable it is moved to `state.corrupt-<time>.json` and ClipDock starts fresh. Partial `.part`, `.ytdl` and `.temp.*` files older than 7 days in the hidden staging folders are removed at startup. Very long paths (240+ characters) use the `\\?\` prefix for file checks. Reserved Windows names such as CON or NUL get a leading underscore.

## Source and rebuild

The source folder contains application code, tests, pinned package-lock, icon and packaging/check scripts. The build and tests can run with npm dependencies alone. To package the Windows app, restore `resources/tools` and `resources/ThirdParty` from an existing ClipDock 6.1 portable build into this folder as `vendor/tools` and `vendor/ThirdParty`.

```sh
npm ci
npm test
npm run build
```

With the vendor resources installed, run `npm run package:windows`.

The packager uses the pinned Electron runtime to create a Windows x64 GUI executable and supporting folder. On macOS it uses `ditto` to ZIP the result; on Windows it uses PowerShell Compress-Archive. The application asks for ordinary user privileges, not administrator elevation. The packager refuses to run unless `vendor/tools/python/vcruntime140.dll` is present beside `python.exe`. At run time only the yt-dlp engine can update itself (see Troubleshooting); the packaged app is never modified.

Developer-only Mac QA can set `CLIPDOCK_TEST_MAC_RESOURCES` to a valid ClipDock Mac Resources directory and use `--data-directory` with an isolated test folder. The packaged Windows app ignores that override. Playwright test scripts are in `scripts/`.

## Components

Electron 45.2.3; React/React DOM 19.3.1; yt-dlp 2026.10.26; official Python 3.14.10 embeddable x64 runtime; Deno 2.9.8; BtbN FFmpeg/FFprobe n9.0.2-47-gb204e94e90-20261105 LGPL build; Mutagen 1.48.1 for artwork/tag support. Notices and matching FFmpeg source/build references and Mutagen source are under resources/ThirdParty. The Python distribution's own files/notices are retained. Electron/Chromium notices remain beside the executable. Mutagen is GPL-2.0-or-later; FFmpeg uses the supplied LGPL-v3 notices. These separate tool components are not relabelled as the app's original code.

Implementation references: [Spotify PKCE](https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow), [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage), and [Electron context isolation bridge](https://www.electronjs.org/docs/latest/api/context-bridge). The Spotify logo is Spotify’s official artwork, carried over from the Mac source asset.

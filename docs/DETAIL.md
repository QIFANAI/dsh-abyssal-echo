# Abyssal Echo · Agent Command Deck

Turns invisible DSH agent activity into an orbitable, diveable, replayable deep-sea sonar theatre. The whale is the root agent; five smaller whales are subagents. Tool calls fire sonar pulses, results return as echoes, approvals become an amber gate ring, compaction is "ballast blow", and deliverables crystallise into memory pearls.

## Highlights

- **You choose whether live session data is connected**: switch between **Live** and **Replay** in the settings page or from the top-right pill of the deck.
  - **Live (default)**: read-only subscription to DSH 0.4 session events (including subagent sessions). Every visual is driven by real events; no event means honest idle.
  - **Replay**: the untouched 150-second demo script (intro, scrubbable timeline, beats, 4× speed, sound) without reading any session.
- **Three entry points**: floating launcher pill in the DSH window, `Ctrl/⌘ + Shift + B` fullscreen overlay, and a button in the settings page.
- **Second screen**: one-time 5-minute ticket link for a system browser / TV / projector (read-only telemetry, 12-hour screen token).
- **Three views**: sonar array, task chart, pod formation. Real WebGL2 whale, HDR bloom, free camera, object lock, detail cards, echo stream, black box and field manual.
- **Privacy-first**: never stores or forwards message bodies; tool arguments become a tool name + ≤28-char summary (paths reduced to basename); usage is read from numbers only; ghost mode replaces every summary with a type name; the optional black box stores redacted metadata only (8 MB ring).
- **Zero runtime dependencies**: Node built-ins + standard browser APIs only; no install/build scripts, no native binaries, no network requests. Requires DSH `^0.4.0-rc.1` (verified on 0.4.0-rc.2, Windows 11; portable to macOS/Linux).

## Install

Drop `dsh-abyssal-echo-1.0.0.tgz` into a DSH chat and ask DSH to install the local plugin package; DSH follows `INSTALL_FOR_DSH.md` and installs the bundle with `plugin_manager install_bundle`.

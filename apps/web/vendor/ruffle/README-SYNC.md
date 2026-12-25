# Vendored Ruffle 0.8.0 — deterministic Flash frame-sync build

This folder carries the web player used by the app (`apps/web/scripts/stage-flash-assets.mjs` prefers it over the
stock `@ruffle-rs/ruffle` npm package). It is built from upstream Ruffle `v0.8.0` with `ruffle-sync.patch`:

- deterministic clock and RNG seed for frame-sync rooms (`xiaochaoSync` load option; fixed epoch + step-driven time),
- `step_sync(frames)` to advance exactly N SWF frames without wall-clock/audio-skew drift,
- `sync_key(code, key, down)` and `sync_pointer(action, x, y, button)` to feed shared-control input directly into the
  core (bypassing DOM focus/shadow-root listeners), while regular DOM input remains disabled in sync mode,
- `getTimer` (AVM1/AVM2), Date/locale, double-click timing, script execution budgets and caret blinking read the
  deterministic frame clock when sync mode is active,
- sound positions/completions (AVM1/AVM2 `Sound`/`SoundChannel`, timeline streams) are computed from the fixed frame
  clock instead of wall-clock/audio-device playback, and `flash.crypto.generateRandomBytes` uses a deterministic stream,
- `xiaochaoHash()` returns a digest of the frame clock, RNG, audio state and display tree for periodic frame-sync checks,
- ActionScript networking is disabled in sync mode (`NetworkingAccessMode::None` plus an immediate fetch rejection for
  every non-root request), so external `loadMovie`/URL/XML/sound requests fail deterministically on both peers while
  the root SWF still loads from `data` or `/flash/*.swf`; non-sync single-player keeps full networking,
- sync mode re-checks the canvas viewport on each step and pointer input (the animation-frame `tick` never runs in sync
  mode), keeping both peers' canvas backing size and pointer coordinate mapping identical after layout changes.

Build (from a checkout of `ruffle-rs/ruffle` at tag `v0.8.0`, after applying `ruffle-sync.patch`):

```sh
source "$HOME/.cargo/env"
rustup target add wasm32-unknown-unknown
rustup component add rust-src
cargo install --locked wasm-bindgen-cli --version 0.2.127
brew install binaryen
(cd web && npm ci)
(cd web && BUILD_WASM_MVP=true npm_package_version=0.8.0 npm run build --workspace=ruffle-core)
(cd web && npm_package_version=0.8.0 npm run build --workspace=ruffle-selfhosted)
```

Copy `web/packages/selfhosted/dist/{ruffle.js,ruffle_web*.wasm,LICENSE_*}` here and write `SYNC_BUILD` with the build id
matching `FLASH_SYNC_BUILD` in `apps/web/src/flash-content.js`.

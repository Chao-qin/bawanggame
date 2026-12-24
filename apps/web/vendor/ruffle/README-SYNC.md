# Vendored Ruffle 0.8.0 — deterministic Flash frame-sync build

This folder carries the web player used by the app (`apps/web/scripts/stage-flash-assets.mjs` prefers it over the
stock `@ruffle-rs/ruffle` npm package). It is built from upstream Ruffle `v0.8.0` with `ruffle-sync.patch`:

- deterministic clock and RNG seed for frame-sync rooms (`xiaochaoSync` load option; fixed epoch + step-driven time),
- `step_sync(frames)` to advance exactly N SWF frames without wall-clock/audio-skew drift,
- `sync_key(code, key, down)` and `sync_pointer(action, x, y, button)` to feed shared-control input directly into the
  core (bypassing DOM focus/shadow-root listeners), while regular DOM input remains disabled in sync mode,
- `getTimer` (AVM1/AVM2) and Date/locale read the deterministic frame clock when sync mode is active.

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

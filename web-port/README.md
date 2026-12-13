# RSDKv3 WebAssembly build spike

This folder contains an experimental patch and build configuration for compiling
[RSDKv3-Decompilation](https://github.com/RSDKModding/RSDKv3-Decompilation)
to WebAssembly. It is intentionally separate from the production game runtime.

## What it does

- Adds an Emscripten platform identifier to the upstream engine.
- Splits the native blocking Run loop into a single-frame RunFrame callback so
  the browser event loop is not blocked.
- Uses Emscripten SDL2 and its virtual filesystem for the first compile attempt.
- Builds an artifact only. It does not publish to GitHub Pages or replace the
  production index, runtime, touch controls, saves, or PWA assets.

## Current limitations

This is a compile spike, not a playable release. Browser persistence (IDBFS),
user-supplied game data, ZIP-to-mod-folder extraction, browser audio, and actual
mod activation still need implementation and testing. The user must supply
compatible game data from a legally obtained Sonic CD release. No game data is
included or uploaded by this workflow.

The workflow is manual/push-triggered only for files in this experimental folder
and uploads the build as a GitHub Actions artifact.

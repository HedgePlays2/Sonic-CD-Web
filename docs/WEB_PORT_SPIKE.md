# RSDKv3 WebAssembly Port Spike

## Safety boundary

All port work is isolated on \`rsdkv3-web-port-spike\`. Do not merge this branch into \`main\` or replace the production runtime until the WebAssembly build has compiled, launched in a browser, and passed tests with a legally supplied Sonic CD data pack.

The existing GitHub Pages site on \`main\` remains the fallback. Its HTML, external runtime, touch controls, save hooks, PWA files, and mod-library UI are not changed by this experiment.

## Candidate engine

Upstream: https://github.com/RSDKModding/RSDKv3-Decompilation

The upstream CMake configuration includes \`RSDKv3/ModAPI.cpp\` and enables \`RETRO_MOD_LOADER\` by default. The native mod loader scans a filesystem \`mods/\` directory, reads \`mods/modconfig.ini\`, and indexes replacements under each mod's \`Data/\`, \`Scripts/\`, and \`Videos/\` directories.

The upstream engine requires assets from an officially obtained Sonic CD release. This project must not commit, host, or redistribute game assets. A future browser build must let the player provide compatible game data and keep it in their own browser storage.

## Implemented in the isolated branch

- Added \`web-port/patch_upstream.py\`, which patches upstream platform detection for Emscripten and splits the native blocking run loop into one-frame callbacks driven by Emscripten's browser main loop.
- Added \`web-port/platforms/Emscripten.cmake\` to build with Emscripten SDL2 and the engine's bundled Ogg, Vorbis, and Theora sources.
- Added \`.github/workflows/rsdkv3-web.yml\`. It checks out upstream source with submodules, applies the patch, attempts a WebAssembly build, and uploads an artifact only. It does not deploy to GitHub Pages.
- The workflow is a compile experiment, not a playable release. Persistent storage, data upload, mod extraction/activation, audio/video compatibility, and controls still require implementation and testing.

## Known technical risks

1. The upstream engine's SDL software-renderer path must be verified in browsers; this first build deliberately disables the desktop GLEW/OpenGL path.
2. The native mod loader uses C++17 \`std::filesystem\`; its directory iteration and file access must be verified against Emscripten's virtual filesystem.
3. The engine's game and mod folders are not yet mounted to persistent IDBFS storage.
4. Video decoding and audio playback may need browser-specific changes.
5. The patch is intentionally minimal and may expose additional compiler errors. A failed compile is a diagnostic result, not a reason to touch the live runtime.

## Build and release gates

- [ ] Produce a compiling WebAssembly build in GitHub Actions.
- [ ] Launch the artifact in a browser with a user-provided compatible data pack.
- [ ] Verify keyboard and touchscreen input, focus changes, and audio.
- [ ] Verify save persistence after reload.
- [ ] Verify native mod activation with a small known mod.
- [ ] Test reload/offline PWA behavior only after the engine is stable.
- [ ] Consider a production switch only after all gates pass and the existing version remains recoverable.

## Current status

The isolated Emscripten build configuration and frame-loop patch have been committed. The first GitHub Actions run has not yet been confirmed. No playable WebAssembly build is claimed at this stage.

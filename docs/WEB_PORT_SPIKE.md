# RSDKv3 WebAssembly Port Spike

## Safety boundary

This work is isolated on the `rsdkv3-web-port-spike` branch. Do not merge this branch into `main` or replace the production runtime until the WebAssembly build has been compiled, launched in a browser, and tested with a legally supplied Sonic CD data pack.

The existing GitHub Pages site on `main` remains the fallback. Keep its current HTML, external runtime, touch controls, IndexedDB save hooks, PWA files, and mod-library UI unchanged during the spike.

## Current website

The production page currently loads the game runtime from the external `UGBONTOP/ugs-soniccd` package. The repository does not contain that engine's source. The page already has:
- Browser touch controls that synthesize keyboard input.
- An IndexedDB save bridge around the current Emscripten filesystem.
- A PWA manifest and service worker.
- A mod library that stores uploaded packages in browser IndexedDB, but cannot activate them in the current external runtime.

## Candidate engine

Upstream: https://github.com/RSDKModding/RSDKv3-Decompilation

The upstream CMake configuration includes `RSDKv3/ModAPI.cpp` and enables `RETRO_MOD_LOADER` by default. The mod loader scans a filesystem `mods/` directory, reads `mods/modconfig.ini`, and indexes replacements under each mod's `Data/`, `Scripts/`, and `Videos/` directories.

The upstream README states that the decompilation requires assets from an officially obtained Sonic CD release. This project must not commit, host, or redistribute those game assets. The browser build should ask the player to provide a compatible local data pack and keep it in their own browser storage.

## Confirmed WebAssembly porting work

This is not a ready-made browser build. The upstream source currently identifies Windows, macOS, iOS, Android, Vita, UWP, and Linux platforms; there is no Emscripten platform file.

The first technical blockers to solve are:

1. **Platform selection and paths:** Add an explicit Emscripten platform define instead of relying on the current Linux fallback. Establish separate persistent user-data and game-data directories in the Emscripten virtual filesystem.
2. **Main loop:** `RetroEngine::Run()` contains a continuous native `while (running)` loop and a performance-counter busy wait. The browser build must yield to the browser event loop, likely by splitting the engine loop into per-frame work and using Emscripten's main-loop API. A naive blocking loop would freeze the page.
3. **SDL2 and graphics:** Build against Emscripten's SDL2 port and validate the OpenGL/WebGL rendering path. Do not assume the native Linux CMake file will work unchanged.
4. **Filesystem and persistence:** The native mod loader uses `std::filesystem` directory iteration and file access. Confirm those operations work against the chosen Emscripten filesystem backend. Persist user files with IDBFS (or an equivalent browser-backed layer) and sync writes safely.
5. **Mod import bridge:** Convert stored ZIP packages into safe directory trees under the engine's `mods/` directory, preserve `mod.ini` and folder layout, and update `modconfig.ini` when the user activates a mod. Do not mark a mod active until the engine actually loads it.
6. **Audio/video:** Validate SDL audio in browsers. Upstream video playback uses Theora and a worker-backed decoder; test it separately and handle missing/unsupported FMV files gracefully.
7. **Controls and saves:** Adapt the existing touch-control intent to SDL/browser input and map save files into persistent browser storage. Keep the current site implementation untouched until this replacement is proven.

## Build and release gates

- Build the engine with the mod loader enabled in GitHub Actions using a pinned Emscripten SDK version.
- Publish test output only to a separate test path or preview artifact, never over the current root game.
- Test startup with a user-provided compatible data pack.
- Test keyboard, touchscreen, focus changes, audio, save/load persistence, and mod activation with a small known mod.
- Test reload/offline PWA behavior only after the engine build is stable.
- Promote to the live site only after all gates pass and the existing version remains recoverable.

## Current status

- [x] Inspect current website runtime and existing browser features.
- [x] Inspect upstream RSDKv3 CMake/platform definitions and native mod-loader path.
- [x] Create isolated `rsdkv3-web-port-spike` branch.
- [ ] Add Emscripten platform support and a non-production build workflow.
- [ ] Produce a compiling WebAssembly build.
- [ ] Launch the build in a browser with user-supplied game data.
- [ ] Verify native mod activation and browser persistence.
- [ ] Consider a production switch only after successful testing.
